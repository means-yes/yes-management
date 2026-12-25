<?php

namespace App\Support\Attendance;

use App\Exceptions\ApiException;
use App\Models\ApprovalLog;
use App\Models\EarlyLeaveRequest;
use App\Models\Employee;
use App\Models\User;
use App\Support\AttachmentFiles;
use App\Support\Notifications\RequestAlerts;
use App\Support\RoleCatalog;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * คำขอออกก่อนเวลา (Feature 4 · ผู้ดูแลโครงการตัดสิน 16 ธ.ค. 2569)
 * - ยื่นล่วงหน้าหรือย้อนหลังได้ · เวลาที่ขอออกต้องก่อนเวลาเลิกงานของบริษัท (SYSTEM_SETTING.work_end อ่านทุกครั้ง)
 * - วันละ 1 คำขอที่รออนุมัติหรืออนุมัติแล้ว · วันหยุดตามปฏิทินของพนักงานยื่นไม่ได้ (วันหยุดปิดการลงเวลา)
 * - HR, Admin, Super admin อนุมัติ (route) · เห็นเฉพาะบริษัทตน (visibleTo) · HR และ Admin ตัดสินได้เฉพาะ Employee และ Lead
 *   ห้ามตัดสินคำขอของตนเอง · ทุกการตัดสินบันทึกลง APPROVAL_LOG
 * - ไม่มีผลต่อสถานะสายหรือขาด และไม่ตัดวันลา · ใช้ติดป้าย "ออกก่อนเวลา (อนุมัติแล้ว)" เท่านั้น
 */
class EarlyLeaveService
{
    public static function request(User $user, string $workDate, string $leaveTime, string $reason, ?UploadedFile $evidence = null): EarlyLeaveRequest
    {
        // อ่านข้อมูลพนักงานใหม่ทุกครั้ง เพื่อใช้ปฏิทินวันหยุดและสังกัดล่าสุด
        $employee = $user->employee_id !== null ? Employee::with(['org', 'employment'])->find($user->employee_id) : null;
        if ($employee === null) {
            throw new ApiException(409, 'NO_EMPLOYEE_RECORD', 'บัญชีนี้ยังไม่ผูกกับข้อมูลพนักงาน กรุณาติดต่อฝ่ายบุคคล');
        }

        $date = Carbon::createFromFormat('Y-m-d', $workDate)->startOfDay();

        $holiday = AttendanceRecorder::holidayOn($employee, $date);
        if ($holiday !== null) {
            throw new ApiException(422, 'HOLIDAY_NO_ATTENDANCE', "วันที่เลือกเป็นวันหยุด ({$holiday->name}) จึงไม่ต้องขอออกก่อนเวลา", [
                'work_date' => ['วันที่เลือกเป็นวันหยุด'],
            ]);
        }

        self::ensureBeforeWorkEnd($employee, $leaveTime);

        return AttachmentFiles::save(function () use ($employee, $workDate, $leaveTime, $reason) {
            $exists = EarlyLeaveRequest::query()
                ->where('employee_id', $employee->id)
                ->whereDate('work_date', $workDate)
                ->whereIn('status', EarlyLeaveRequest::ACTIVE)
                ->lockForUpdate()
                ->exists();
            if ($exists) {
                throw new ApiException(409, 'EARLY_LEAVE_REQUEST_EXISTS', 'วันที่เลือกมีคำขอออกก่อนเวลาที่รออนุมัติหรืออนุมัติแล้ว');
            }

            $request = EarlyLeaveRequest::create([
                'employee_id' => $employee->id,
                'work_date' => $workDate,
                'leave_time' => $leaveTime.':00',
                'reason' => trim($reason),
                'status' => EarlyLeaveRequest::PENDING,
            ]);
            RequestAlerts::submitted(ApprovalLog::TYPE_EARLY_LEAVE, $request->id);

            return $request;
        }, self::putter($evidence));
    }

    /** ผู้ยื่นแก้เวลา เหตุผล และรูปของคำขอที่ยังรออนุมัติ (25 ธ.ค. 2569 · test-plan RE10–RE14) · วันที่แก้ไม่ได้ และไม่แจ้งเตือนผู้อนุมัติ */
    public static function edit(User $user, int $id, string $leaveTime, string $reason, ?UploadedFile $evidence): EarlyLeaveRequest
    {
        return AttachmentFiles::save(function () use ($user, $id, $leaveTime, $reason) {
            // ล็อกแถวเดียวกับ decide เพื่อไม่ให้แก้ชนกับการอนุมัติ
            $request = self::lockOwn($user, $id);
            if (! $request->canBeEdited()) {
                throw new ApiException(409, 'REQUEST_NOT_EDITABLE', 'แก้ไขได้เฉพาะคำขอที่ยังรออนุมัติ');
            }
            self::ensureBeforeWorkEnd($request->employee, $leaveTime);

            $request->update(['leave_time' => $leaveTime.':00', 'reason' => trim($reason), 'edited_at' => now()]);

            // ผู้ยื่นได้ข้อมูลรูปแบบเดียวกับตอนยื่น ซึ่งไม่มีข้อมูลพนักงาน
            return $request->unsetRelation('employee');
        }, self::putter($evidence));
    }

    private static function putter(?UploadedFile $evidence): ?\Closure
    {
        return $evidence !== null ? fn (EarlyLeaveRequest $request) => CorrectionEvidence::put($request, $evidence) : null;
    }

    /** คำขอของตนเองพร้อมล็อกแถว · ต้องเรียกใน transaction */
    private static function lockOwn(User $user, int $id): EarlyLeaveRequest
    {
        return EarlyLeaveRequest::query()->where('employee_id', $user->employee_id ?? 0)->lockForUpdate()->find($id)
            ?? throw new ApiException(404, 'NOT_FOUND', 'ไม่พบคำขอออกก่อนเวลาที่ต้องการ');
    }

    /** เทียบระดับนาทีกับเวลาเลิกงานของบริษัท: ขอออก 18:30 เมื่อเลิกงาน 18:30 ไม่ใช่การออกก่อนเวลา */
    private static function ensureBeforeWorkEnd(Employee $employee, string $leaveTime): void
    {
        $workEnd = substr(AttendanceRecorder::rulesFor($employee)['setting']->work_end, 0, 5);
        if ($leaveTime >= $workEnd) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', [
                'leave_time' => ["เวลาที่ขอออกต้องก่อนเวลาเลิกงาน ({$workEnd} น.)"],
            ]);
        }
    }

    /** ยกเลิกคำขอของตนเองที่ยังรออนุมัติ · ลบแถวเหมือนคำขอแก้เวลา เพราะยังไม่มีประวัติการพิจารณาที่ต้องเก็บ */
    public static function cancel(User $user, int $id): void
    {
        DB::transaction(function () use ($user, $id) {
            $target = self::lockOwn($user, $id);
            if ($target->status !== EarlyLeaveRequest::PENDING) {
                throw new ApiException(409, 'REQUEST_ALREADY_DECIDED', 'ยกเลิกได้เฉพาะคำขอที่ยังรออนุมัติ');
            }

            $target->delete();
        });
        CorrectionEvidence::deleteFiles([$id], EarlyLeaveRequest::class);
    }

    public static function decide(EarlyLeaveRequest $request, string $action, ?string $comment, User $actor): EarlyLeaveRequest
    {
        return DB::transaction(function () use ($request, $action, $comment, $actor) {
            /** @var EarlyLeaveRequest $locked */
            $locked = EarlyLeaveRequest::with('employee.user')->lockForUpdate()->findOrFail($request->id);

            self::ensureCanDecide($locked->employee, $actor);
            if ($locked->status !== EarlyLeaveRequest::PENDING) {
                throw new ApiException(409, 'REQUEST_ALREADY_DECIDED', 'คำขอนี้ได้รับการพิจารณาแล้ว');
            }

            $locked->update([
                'status' => $action === ApprovalLog::APPROVE ? EarlyLeaveRequest::APPROVED : EarlyLeaveRequest::REJECTED,
                'approver_id' => $actor->id,
            ]);

            ApprovalLog::create([
                'actor_id' => $actor->id,
                'request_type' => ApprovalLog::TYPE_EARLY_LEAVE,
                'request_id' => $locked->id,
                'action' => $action,
                'comment' => $comment !== null && trim($comment) !== '' ? trim($comment) : null,
                'acted_at' => now(),
            ]);
            RequestAlerts::decided(ApprovalLog::TYPE_EARLY_LEAVE, $locked->id, $action);

            return $locked;
        });
    }

    /** ห้ามตัดสินคำขอของตนเอง · HR และ Admin ตัดสินได้เฉพาะ Employee และ Lead (ADR-0006 ชั้นที่ 3) */
    private static function ensureCanDecide(Employee $employee, User $actor): void
    {
        if ($employee->id === $actor->employee_id) {
            throw new ApiException(403, 'CANNOT_DECIDE_SELF', 'ไม่สามารถอนุมัติหรือปฏิเสธคำขอของตนเองได้');
        }
        $targetRole = $employee->user?->roleCode();
        if (! $actor->isSuperAdmin() && $targetRole !== null && ! in_array($targetRole, RoleCatalog::GENERAL_ROLES, true)) {
            throw new ApiException(403, 'FORBIDDEN', 'ท่านพิจารณาคำขอได้เฉพาะพนักงานที่มีบทบาท Employee หรือ Lead');
        }
    }
}
