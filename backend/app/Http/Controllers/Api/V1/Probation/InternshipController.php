<?php

namespace App\Http\Controllers\Api\V1\Probation;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Models\Employment;
use App\Models\SystemSetting;
use App\Support\AuditTrail;
use App\Support\Employees\EmployeeOptions;
use App\Support\Employees\EmployeeWriter;
use App\Support\Employees\InternshipPeriod;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * รายชื่อนักศึกษาฝึกงานในหน้าทดลองงาน แยกจากพนักงานทดลองงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN19)
 * ADR-0006: ชั้นที่ 1 ตรวจ role ที่ route (SA, ADMIN, HR) · ชั้นที่ 2 Admin และ HR เห็นเฉพาะบริษัทตน (Employee::visibleTo)
 * ไม่ใช้ตาราง PROBATION: ข้อมูลอยู่ที่ EMPLOYMENT.internship_start_date / internship_end_date คำนวณด้วยสูตรเดียวกับทดลองงาน
 * สถานะคำนวณตอนเรียกจากวันนี้ (Asia/Bangkok) และ SYSTEM_SETTING.internship_alert_days ของบริษัท ไม่เก็บไว้ในแถว
 *  - in_progress = กำลังฝึกงาน · due_soon = ถึงวันแจ้งเตือนแล้ว แต่ยังไม่ถึงวันสิ้นสุด · overdue = เลยวันสิ้นสุดแต่ยังเป็นพนักงานอยู่
 */
class InternshipController extends Controller
{
    private const STATES = ['in_progress', 'due_soon', 'overdue'];

    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'company_id' => ['nullable', 'integer'],
            'status' => ['nullable', Rule::in([...self::STATES, 'all'])],
        ], ['status.in' => 'สถานะต้องเป็น in_progress, due_soon, overdue หรือ all']);

        $actor = $request->user();
        $today = Carbon::now('Asia/Bangkok')->startOfDay();
        $settings = SystemSetting::query()->get(['company_id', 'internship_days', 'internship_alert_days'])->keyBy('company_id');

        $employees = Employee::query()
            ->visibleTo($actor)
            ->with(['profile', 'user', 'employment', 'org.company', 'org.team', 'org.position'])
            ->where('status', Employee::STATUS_ACTIVE)
            ->whereHas('employment', fn (Builder $e) => $e->where('employee_type', Employment::INTERN))
            ->when($request->filled('company_id'), fn (Builder $q) => $q->whereHas('org', fn (Builder $o) => $o->where('company_id', $request->integer('company_id'))))
            ->get();

        $rows = $employees->map(fn (Employee $e) => $this->row($e, $today, $settings->get($e->org?->company_id)))
            ->sortBy([['end_date', 'asc'], ['employee_code', 'asc']])
            ->values();

        $counts = ['all' => $rows->count()] + array_combine(self::STATES, array_map(fn ($s) => $rows->where('state', $s)->count(), self::STATES));
        $status = (string) $request->input('status', 'all');
        if ($status !== 'all') {
            $rows = $rows->where('state', $status)->values();
        }

        // กติกาของบริษัทที่ดูอยู่ · Super admin ที่ดูทุกบริษัทได้ null (เหมือนหน้าทดลองงาน)
        $companyId = $actor->isSuperAdmin()
            ? ($request->filled('company_id') ? $request->integer('company_id') : null)
            : $actor->employee?->org?->company_id;
        $setting = $companyId !== null ? SystemSetting::forCompany($companyId) : null;

        return response()->json([
            'data' => $rows->all(),
            'meta' => [
                'counts' => $counts,
                'rules' => $setting?->only(['internship_days', 'internship_alert_days']),
                'server_date' => $today->toDateString(),
            ],
        ]);
    }

    /** @return array<string, mixed> */
    private function row(Employee $employee, Carbon $today, ?SystemSetting $setting): array
    {
        $employment = $employee->employment;
        // จำนวนวันแจ้งเตือนรายคนก่อน ไม่มีใช้ค่าบริษัท (22 ธ.ค. 2569 · IN33)
        $alertDays = $employment->internshipAlertDays($setting);
        $start = $employment->internship_start_date ?? $employee->org?->start_date;
        // วันสิ้นสุดที่เก็บไว้ ถ้าไม่มี (ข้อมูลเก่า) ระบบคำนวณเองจากวันเริ่ม + จำนวนวันฝึกงานของบริษัท เหมือนทดลองงาน
        // กำหนดวันสิ้นสุดเองแต่ยังไม่ทราบ (22 ธ.ค. 2569) = ไม่มีวันสิ้นสุด สถานะ in_progress และไม่มีวันแจ้งเตือน
        $end = InternshipPeriod::effectiveEnd($employment->internship_end_date, $start, $setting?->internship_days, $employment->hasCustomInternshipEnd());
        $alertDate = $end !== null && $alertDays !== null ? $end->copy()->subDays($alertDays) : null;
        $total = $start !== null && $end !== null ? (int) $start->copy()->startOfDay()->diffInDays($end) + 1 : null;
        // ผ่านไปกี่วัน นับวันเริ่มเป็นวันที่ 1 และไม่เกินจำนวนวันทั้งหมด (เหมือนแถบความคืบหน้าของทดลองงาน)
        $elapsed = $total !== null ? min($total, max(0, (int) $start->copy()->startOfDay()->diffInDays($today) + 1)) : null;

        $state = match (true) {
            $end !== null && $end->lt($today) => 'overdue',
            $alertDate !== null && $alertDate->lte($today) => 'due_soon',
            default => 'in_progress',
        };

        return [
            'id' => $employee->id,
            'employee_code' => $employee->employee_code,
            'full_name_th' => $employee->profile?->fullNameTh() ?: $employee->user?->email,
            'full_name_en' => $employee->profile ? trim("{$employee->profile->first_name_en} {$employee->profile->last_name_en}") : null,
            'nickname_th' => $employee->profile?->nickname_th,
            'nickname_en' => $employee->profile?->nickname_en,
            // ชาวต่างชาติแสดงชื่อเล่นอังกฤษท้ายชื่อ (test-plan NK1)
            'nationality_type' => $employee->profile?->nationality_type,
            'email' => $employee->user?->email,
            'company_id' => $employee->org?->company_id,
            'company_label' => $employee->org?->company?->label(),
            'team_name' => $employee->org?->team?->name,
            'position_name' => $employee->org?->position?->name,
            'employment_type' => $employment->employment_type,
            'employment_type_label' => EmployeeOptions::employmentTypeLabel($employment->employment_type),
            'start_date' => $start?->format('Y-m-d'),
            'end_date' => $end?->format('Y-m-d'),
            'alert_date' => $alertDate?->format('Y-m-d'),
            'alert_days' => $alertDays,
            // true = ระบบคำนวณวันสิ้นสุดให้ตอนเรียก เพราะแถวนี้ยังไม่มีค่าที่เก็บไว้
            'end_date_calculated' => $employment->internship_end_date === null && $end !== null,
            'end_date_unknown' => $end === null && $employment->hasCustomInternshipEnd(),
            'total_days' => $total,
            'days_elapsed' => $elapsed,
            // เหลือกี่วันนับถึงวันสิ้นสุด (วันสิ้นสุดเป็นวันสุดท้ายที่ยังฝึกงาน) · เลยกำหนดแล้ว = 0 และดู days_overdue
            'days_left' => $end !== null ? max(0, (int) $today->diffInDays($end->copy()->startOfDay(), false)) : null,
            'days_overdue' => $end !== null && $end->lt($today) ? (int) $end->copy()->startOfDay()->diffInDays($today) : 0,
            'state' => $state,
            'alerted_at' => $employment->internship_alerted_at?->toIso8601String(),
            // ค่าตั้งต้นของหน้าต่างแก้ไขรายคน (22 ธ.ค. 2569 · IN32): วันเริ่มงาน (วันเริ่มฝึกงานต้องไม่ก่อน) · วิธีกำหนดวันสิ้นสุด
            // วันสิ้นสุดที่ HR เลือก (custom) · จำนวนวันแจ้งเตือนรายคน (null = ใช้ค่าบริษัท company_alert_days)
            'employment_start_date' => $employee->org?->start_date?->format('Y-m-d'),
            'end_mode' => $employment->internship_end_mode ?: Employment::END_AUTO,
            'custom_end_date' => $employment->hasCustomInternshipEnd() ? $employment->internship_end_date?->format('Y-m-d') : null,
            'custom_alert_days' => $employment->internship_alert_days,
            'company_alert_days' => $setting?->internship_alert_days,
            'company_internship_days' => $setting?->internship_days,
        ];
    }

    /**
     * แก้ช่วงฝึกงานรายคนจากหน้าทดลองงาน แท็บนักศึกษาฝึกงาน (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan IN32)
     * แก้วันเริ่มฝึกงาน วิธีกำหนดวันสิ้นสุด วันสิ้นสุด (custom) และจำนวนวันแจ้งเตือนรายคน · ข้อมูลเดียวกับหน้ารายละเอียดพนักงาน
     * วันเริ่มงานเปลี่ยนตามวันเริ่มฝึกงานด้วย (24 ธ.ค. 2569 · IN39)
     * auto คำนวณวันสิ้นสุดจากวันเริ่มฝึกงาน + internship_days ของบริษัท · เปลี่ยนช่วงหรือวันแจ้งเตือนแล้วล้าง internship_alerted_at ให้แจ้งเตือนใหม่
     * แก้ประเภทการรับค่าจ้าง (employment_type: paid / unpaid) ได้ด้วย (25 ธ.ค. 2569 · IN40)
     */
    public function update(Request $request, int $employee): JsonResponse
    {
        $actor = $request->user();
        $target = Employee::query()->visibleTo($actor)
            ->with(['profile', 'user', 'employment', 'org.company', 'org.team', 'org.position'])
            ->where('status', Employee::STATUS_ACTIVE)
            ->find($employee);
        if ($target === null) {
            throw new ApiException(404, 'EMPLOYEE_NOT_FOUND', 'ไม่พบข้อมูลพนักงานที่ต้องการ');
        }
        $employment = $target->employment;
        if ($employment === null || $employment->employee_type !== Employment::INTERN) {
            throw new ApiException(422, 'NOT_INTERN', 'แก้ช่วงฝึกงานได้เฉพาะนักศึกษาฝึกงาน');
        }

        // วันเริ่มฝึกงานก่อนวันเริ่มงานในองค์กรได้ (ผู้ใช้ยกเลิกเงื่อนไข 22 ธ.ค. 2569 · test-plan IN36)
        $data = $request->validate([
            'internship_start_date' => ['required', 'date_format:Y-m-d'],
            'internship_end_mode' => ['required', Rule::in([Employment::END_AUTO, Employment::END_CUSTOM])],
            'internship_end_date' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:internship_start_date'],
            'internship_alert_days' => ['nullable', 'integer', 'between:0,365'],
            'employment_type' => ['nullable', Rule::in(array_keys(EmployeeOptions::INTERN_EMPLOYMENT_TYPES))],
            'reason' => ['nullable', 'string', 'max:500'],
        ], [
            'internship_start_date.required' => 'กรุณาระบุวันเริ่มฝึกงาน',
            'internship_start_date.date_format' => 'วันเริ่มฝึกงานต้องเป็นรูปแบบ YYYY-MM-DD',
            'internship_end_mode.*' => 'กรุณาเลือกวิธีกำหนดวันสิ้นสุดการฝึกงาน (ตามค่าบริษัท หรือกำหนดเอง)',
            'internship_end_date.date_format' => 'วันสิ้นสุดการฝึกงานต้องเป็นรูปแบบ YYYY-MM-DD',
            'internship_end_date.after_or_equal' => 'วันสิ้นสุดการฝึกงานต้องไม่ก่อนวันเริ่มฝึกงาน',
            'internship_alert_days.*' => 'จำนวนวันแจ้งเตือนต้องเป็นจำนวนเต็มระหว่าง 0 ถึง 365 (เว้นว่าง = ใช้ค่าของบริษัท)',
            'employment_type.in' => 'ประเภทการจ้างงานของนักศึกษาฝึกงานเลือกได้เฉพาะ ได้รับค่าจ้าง หรือ ไม่ได้รับค่าจ้าง',
            'reason.max' => 'เหตุผลยาวได้ไม่เกิน 500 ตัวอักษร',
        ]);

        $companyId = (int) $target->org->company_id;
        $setting = SystemSetting::forCompany($companyId);
        if ($data['internship_end_mode'] === Employment::END_AUTO) {
            if ($setting?->internship_days === null) {
                throw new ApiException(409, 'INTERNSHIP_RULES_MISSING', 'บริษัทนี้ยังไม่ได้ตั้งจำนวนวันฝึกงาน กรุณาเลือกกำหนดวันสิ้นสุดเอง หรือให้ Super admin ตั้งค่าที่หน้าตั้งค่าระบบก่อน');
            }
            $end = InternshipPeriod::window($data['internship_start_date'], (int) $setting->internship_days, 0)['end_date'];
        } else {
            $end = $data['internship_end_date'] ?? null;
        }

        $periodFields = ['internship_start_date', 'internship_end_date', 'internship_end_mode', 'internship_alert_days'];
        $fields = [...$periodFields, 'employment_type'];
        $old = ['employee_code' => $target->employee_code, 'start_date' => $target->org->start_date?->format('Y-m-d')] + collect($fields)
            ->mapWithKeys(fn ($f) => [$f => $employment->{$f} instanceof Carbon ? $employment->{$f}->format('Y-m-d') : $employment->{$f}])->all();

        DB::transaction(function () use ($employment, $data, $end, $actor, $target, $old, $companyId, $periodFields) {
            $employment->fill([
                // ไม่ส่งประเภทการรับค่าจ้าง = คงค่าเดิม (25 ธ.ค. 2569 · IN40)
                'employment_type' => $data['employment_type'] ?? $employment->employment_type,
                'internship_start_date' => $data['internship_start_date'],
                'internship_end_date' => $end,
                'internship_end_mode' => $data['internship_end_mode'],
                'internship_alert_days' => $data['internship_alert_days'] ?? null,
            ]);
            // วันเริ่มงานเป็นวันเดียวกับวันเริ่มฝึกงานเสมอ (ผู้ใช้สั่ง 24 ธ.ค. 2569 · IN39)
            $aligned = EmployeeWriter::alignStartDate($target, $data['internship_start_date']);
            if (! $employment->isDirty() && ! $aligned) {
                return;
            }
            // วันหรือจำนวนวันแจ้งเตือนเปลี่ยน ให้แจ้ง HR ได้อีกครั้งตามค่าใหม่ แบบเดียวกับ ProbationManager::reschedule
            // แก้เฉพาะประเภทการรับค่าจ้างไม่แจ้งซ้ำ เพราะวันครบกำหนดเท่าเดิม
            if ($aligned || $employment->isDirty($periodFields)) {
                $employment->internship_alerted_at = null;
            }
            $employment->save();
            AuditTrail::record($actor, AuditTrail::UPDATE, 'EMPLOYEE', $target->id, $old, [
                'employee_code' => $target->employee_code,
                'start_date' => $target->org->start_date?->format('Y-m-d'),
                'internship_start_date' => $employment->internship_start_date?->format('Y-m-d'),
                'internship_end_date' => $employment->internship_end_date?->format('Y-m-d'),
                'internship_end_mode' => $employment->internship_end_mode,
                'internship_alert_days' => $employment->internship_alert_days,
                'employment_type' => $employment->employment_type,
            ], $companyId, trim('แก้ช่วงฝึกงานจากหน้าทดลองงาน '.($data['reason'] ?? '')));
        });

        $today = Carbon::now('Asia/Bangkok')->startOfDay();

        return response()->json([
            'data' => $this->row($target->fresh(['profile', 'user', 'employment', 'org.company', 'org.team', 'org.position']), $today, $setting),
            'message' => "บันทึกช่วงฝึกงานของ {$target->employee_code} เรียบร้อยแล้ว",
        ]);
    }
}
