<?php

namespace App\Support\Employees;

use App\Exceptions\ApiException;
use App\Models\ApprovalLog;
use App\Models\Employee;
use App\Models\ResignationRequest;
use App\Models\User;
use App\Support\Approvals\ApprovalSteps;
use App\Support\AuditTrail;
use App\Support\Notifications\RequestAlerts;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;

/**
 * คำขอลาออกที่ต้องอนุมัติก่อนมีผล (Feature 3 · ผู้ใช้ยืนยันกติกา 18 ธ.ค. 2569 · test-plan RS1–RS6)
 * - HR, Admin, Super admin ยื่น (สิทธิ์ตามหน้าจัดการพนักงาน) · ระหว่างรออนุมัติพนักงานยังทำงานและใช้บัญชีได้ตามปกติ
 * - พนักงาน 1 คนมีคำขอที่ยังเปิดอยู่ได้ 1 รายการ (รออนุมัติ หรืออนุมัติแล้วแต่ยังไม่ถึงวันที่มีผล)
 * - ผู้อนุมัติและลำดับขั้นตาม APPROVAL_FLOW (ค่าเริ่มต้น Super admin) · ผู้ยื่นอนุมัติคำขอที่ตนยื่นไม่ได้ ยกเว้น Super admin · ปฏิเสธต้องมีเหตุผล และข้อมูลพนักงานไม่เปลี่ยน
 * - อนุมัติแล้ว บัญชีใช้ได้ถึงวันที่มีผล 23:59:59 แล้วระบบบันทึกลาออกจริง (resignations:complete ทุกนาที)
 *   ถ้าวันที่มีผลผ่านไปแล้วตอนอนุมัติ บันทึกลาออกทันที
 */
class ResignationService
{
    /** @param  array{end_date: string, end_reason: string, note?: string|null}  $data */
    public static function request(Employee $employee, array $data, User $actor): ResignationRequest
    {
        $period = $employee->currentPeriod;
        if ($employee->status === Employee::STATUS_RESIGNED || $period === null) {
            throw new ApiException(409, 'EMPLOYEE_ALREADY_RESIGNED', 'พนักงานคนนี้บันทึกลาออกไปแล้ว');
        }
        if ($data['end_date'] < $period->start_date->format('Y-m-d')) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
                ['end_date' => ['วันที่มีผลลาออกต้องไม่ก่อนวันเริ่มงานของรอบปัจจุบัน']]);
        }

        $row = DB::transaction(function () use ($employee, $data, $actor) {
            $exists = ResignationRequest::query()->where('employee_id', $employee->id)->open()->lockForUpdate()->exists();
            if ($exists) {
                throw new ApiException(409, 'RESIGNATION_REQUEST_EXISTS', 'พนักงานคนนี้มีคำขอลาออกที่รออนุมัติหรือรอวันที่มีผลอยู่แล้ว');
            }

            $row = ResignationRequest::create([
                'employee_id' => $employee->id,
                'end_date' => $data['end_date'],
                'end_reason' => $data['end_reason'],
                'note' => isset($data['note']) && trim((string) $data['note']) !== '' ? trim((string) $data['note']) : null,
                'status' => ResignationRequest::PENDING,
                'requested_by' => $actor->id,
            ]);
            ApprovalSteps::start($row);

            AuditTrail::record($actor, AuditTrail::CREATE, 'RESIGNATION_REQUEST', $row->id, null,
                ['employee_code' => $employee->employee_code, 'end_date' => $data['end_date'], 'end_reason' => $data['end_reason'], 'status' => ResignationRequest::PENDING],
                $employee->org?->company_id, $row->note);

            return $row;
        });

        // แจ้งผู้อนุมัติขั้นแรกทุกคนทางอีเมล (ผ่าน queue หลัง commit) ยกเว้นผู้ยื่นเอง
        RequestAlerts::submitted(ApprovalLog::TYPE_RESIGNATION, $row->id);

        return $row;
    }

    public static function decide(ResignationRequest $request, string $action, ?string $comment, User $actor): ResignationRequest
    {
        $decided = DB::transaction(function () use ($request, $action, $comment, $actor) {
            /** @var ResignationRequest $locked */
            $locked = ResignationRequest::with('employee')->lockForUpdate()->findOrFail($request->id);

            ApprovalSteps::ensureNotOwn($locked, $actor);
            if ($locked->status !== ResignationRequest::PENDING) {
                throw new ApiException(409, 'REQUEST_ALREADY_DECIDED', 'คำขอนี้ได้รับการพิจารณาแล้ว');
            }
            ApprovalSteps::ensureCurrentApprover($locked, $actor);

            // อนุมัติขั้นที่ยังไม่ใช่ขั้นสุดท้าย คำขอยังรออนุมัติขั้นถัดไป
            if ($action !== ApprovalLog::APPROVE || ApprovalSteps::pass($locked, $actor)) {
                $locked->fill([
                    'status' => $action === ApprovalLog::APPROVE ? ResignationRequest::APPROVED : ResignationRequest::REJECTED,
                    'approver_id' => $actor->id,
                ]);
            }
            $locked->save();

            ApprovalLog::create([
                'actor_id' => $actor->id,
                'request_type' => ApprovalLog::TYPE_RESIGNATION,
                'request_id' => $locked->id,
                'action' => $action,
                'comment' => $comment !== null && trim($comment) !== '' ? trim($comment) : null,
                'acted_at' => now(),
            ]);
            RequestAlerts::decided(ApprovalLog::TYPE_RESIGNATION, $locked->id, $action);

            return $locked;
        });

        // วันที่มีผลผ่านไปแล้ว (เช่น อนุมัติหลังวันที่ลาออก) บันทึกลาออกทันที ไม่ต้องรอรอบถัดไป
        if ($decided->status === ResignationRequest::APPROVED && $decided->end_date->lt(now()->startOfDay())) {
            self::complete($decided);
        }

        return $decided->refresh();
    }

    /** บันทึกลาออกจริงตามคำขอที่อนุมัติแล้ว: ปิดรอบการจ้าง เปลี่ยนสถานะ ปิดบัญชีและออกจากระบบทุกอุปกรณ์ (EmployeeWriter::resign) */
    public static function complete(ResignationRequest $request): void
    {
        $request->loadMissing(['employee', 'approver', 'requester']);
        $employee = $request->employee;
        $actor = $request->approver ?? $request->requester;

        if ($employee !== null && $actor !== null && $employee->status !== Employee::STATUS_RESIGNED) {
            EmployeeWriter::resign($employee, [
                'end_date' => $request->end_date->format('Y-m-d'),
                'end_reason' => $request->end_reason,
                'note' => $request->note,
            ], $actor);
        }

        $request->update(['completed_at' => now()]);
    }

    /**
     * บันทึกลาออกของคำขอที่อนุมัติแล้วและพ้นวันที่มีผล (end_date 23:59:59) แล้ว
     *
     * @return list<string>
     */
    public static function completeDue(CarbonInterface $now): array
    {
        $lines = [];
        $due = ResignationRequest::query()->where('status', ResignationRequest::APPROVED)->whereNull('completed_at')
            ->whereDate('end_date', '<', $now->toDateString())->with('employee')->get();

        foreach ($due as $request) {
            self::complete($request);
            $lines[] = "บันทึกลาออก {$request->employee?->employee_code} (วันที่มีผล {$request->end_date->format('Y-m-d')})";
        }

        return $lines;
    }
}
