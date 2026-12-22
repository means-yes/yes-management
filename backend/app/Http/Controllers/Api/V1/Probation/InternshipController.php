<?php

namespace App\Http\Controllers\Api\V1\Probation;

use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Models\Employment;
use App\Models\SystemSetting;
use App\Support\Employees\EmployeeOptions;
use App\Support\Employees\InternshipPeriod;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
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
        $alertDays = $setting?->internship_alert_days;
        $start = $employment->internship_start_date ?? $employee->org?->start_date;
        // วันสิ้นสุดที่เก็บไว้ ถ้าไม่มี (ข้อมูลเก่า) ระบบคำนวณเองจากวันเริ่ม + จำนวนวันฝึกงานของบริษัท เหมือนทดลองงาน
        $end = InternshipPeriod::effectiveEnd($employment->internship_end_date, $start, $setting?->internship_days);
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
            'total_days' => $total,
            'days_elapsed' => $elapsed,
            // เหลือกี่วันนับถึงวันสิ้นสุด (วันสิ้นสุดเป็นวันสุดท้ายที่ยังฝึกงาน) · เลยกำหนดแล้ว = 0 และดู days_overdue
            'days_left' => $end !== null ? max(0, (int) $today->diffInDays($end->copy()->startOfDay(), false)) : null,
            'days_overdue' => $end !== null && $end->lt($today) ? (int) $end->copy()->startOfDay()->diffInDays($today) : 0,
            'state' => $state,
            'alerted_at' => $employment->internship_alerted_at?->toIso8601String(),
        ];
    }
}
