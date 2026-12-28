<?php

namespace App\Http\Controllers\Api\V1\Dashboard;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\ApprovalLog;
use App\Models\AssetRequest;
use App\Models\Company;
use App\Models\EarlyLeaveRequest;
use App\Models\Employee;
use App\Models\LeaveRequest;
use App\Models\Role;
use App\Models\SystemSetting;
use App\Models\Team;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Support\Approvals\AwaitingApprovals;
use App\Support\Approvals\RecentlyApproved;
use App\Support\Attendance\LateRule;
use App\Support\Dashboard\DashboardData;
use App\Support\Dashboard\ThaiDate;
use App\Support\Leave\LeaveService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

/**
 * Dashboard (Feature 12) · รูปแบบ response ตรงกับ frontend/src/api/dashboard.js
 * ADR-0006 ชั้นที่ 1 ตรวจ role ที่ route · ชั้นที่ 2 Employee::visibleTo (บริษัทอื่นและทีมอื่นของ Lead ได้ 404)
 * หน้าส่วนตัวส่งเฉพาะตัวเลขรวมของบริษัทหรือทีม ไม่ส่งรายชื่อ เพราะ Employee เห็นได้เพียงภาพรวมบริษัท
 * ยกเว้นชื่อคนในทีมที่ใกล้ถึงวันเกิด (ส่งเฉพาะวันและเดือนของปีนี้ ไม่ส่งปีเกิด)
 */
class DashboardController extends Controller
{
    private const CHART_SCOPES = ['all', 'team', 'person'];

    /** 1 = รายวันของเดือนของวันที่ดู · ค่าอื่น = รายเดือนย้อนหลัง (DashboardData::history) */
    private const PERIODS = [1, 3, 6, 9, 12];

    /** all = ทุกคน · permanent = ไม่ใช่นักศึกษาฝึกงาน · intern = นักศึกษาฝึกงาน (Employee::scopeInEmployeeGroup) */
    private const EMPLOYEE_GROUPS = ['all', 'permanent', 'intern'];

    /** หน้าแรกของทุก role: แจ้งเตือนส่วนตัว ภาพรวมบริษัท (Lead: ภาพรวมทีม) และวันหยุดถัดไป */
    public function personal(Request $request): array
    {
        /** @var User $user */
        $user = $request->user();
        $employee = $user->employee?->loadMissing(['org.company', 'org.team', 'employment']);
        if ($employee?->org?->company_id === null) {
            throw new ApiException(409, 'NO_EMPLOYEE_RECORD', 'บัญชีนี้ยังไม่ผูกกับข้อมูลพนักงาน กรุณาติดต่อฝ่ายบุคคล');
        }
        $now = now();
        $company = $employee->org->company;

        // Lead เห็นภาพรวมทีมที่ตนเป็นหัวหน้าก่อน ถ้าไม่มีใช้ทีมที่ตนสังกัด · ไม่มีทีมเลยใช้ภาพรวมบริษัท
        $team = $user->hasRole(Role::LEAD)
            ? (Team::with('lead.profile', 'lead.user')->where('lead_employee_id', $employee->id)->orderBy('id')->first() ?? $employee->org->team?->loadMissing('lead.profile', 'lead.user'))
            : null;

        $scope = Employee::query()
            ->whereHas('org', fn (Builder $o) => $team !== null
                ? $o->where('team_id', $team->id)
                : $o->where('company_id', $company->id));
        $kpi = DashboardData::summarize(DashboardData::todayRows(DashboardData::workingOn($scope, $now), $now));

        $overview = $team !== null
            ? ['scope_type' => 'team', 'scope_label' => "ภาพรวม{$team->name}วันนี้", 'team_id' => $team->id, 'team_name' => $team->name, 'lead_name' => $team->lead?->labelName(), 'lead_employee_id' => $team->lead_employee_id, ...$kpi]
            : ['scope_type' => 'company', 'scope_label' => "ภาพรวม{$company->name}วันนี้", ...$kpi];

        $calendarId = $employee->employment?->calendar_id;
        $nextHoliday = $calendarId === null ? null
            : DashboardData::nextHoliday(fn (Builder $q) => $q->where('calendar_id', $calendarId), $now);

        // วันเกิดเฉพาะคนในทีมที่สังกัดและทีมที่เป็นหัวหน้า ทุก role (ผู้ใช้สั่ง 28 ธ.ค. 2569 · test-plan UE2)
        $teamIds = LeaveService::teamIdsOf($employee);
        $teammates = $teamIds === [] ? collect() : DashboardData::workingOn(
            Employee::query()->whereKeyNot($employee->id)->whereHas('org', fn (Builder $o) => $o->whereIn('team_id', $teamIds)),
            $now,
        );

        return ['data' => [
            'server_time' => $now->toIso8601String(),
            'server_date' => $now->toDateString(),
            'server_date_label' => ThaiDate::full($now),
            'company_id' => $company->id,
            'company_name' => $company->name,
            'team_name' => $team?->name ?? $employee->org->team?->name,
            'pending_actions' => $this->pendingActions($employee),
            // คำขอของผู้อื่นที่ค้างในหน้ารออนุมัติของผู้ใช้คนนี้ (HR, Admin, Super admin)
            'awaiting_approvals' => AwaitingApprovals::for($user),
            'overview' => $overview,
            'upcoming_holiday' => $nextHoliday,
            // วันลาไม่อยู่ในรายการนี้ หน้าจอใช้ข้อมูลเดียวกับปฏิทินใบลา (GET /team/leaves) ซึ่งกรองตามสิทธิ์แล้ว
            'upcoming_items' => DashboardData::upcomingFrom($nextHoliday, $teammates, $now),
        ]];
    }

    /** Dashboard มุมมองผู้ดูแล: SA ทั้ง 2 บริษัท (หรือเลือกบริษัท) · Admin, HR บริษัทตน · Lead ทีมตน */
    public function admin(Request $request): array
    {
        $data = $request->validate([
            'company_id' => ['nullable', 'integer'],
            'company_ids' => ['nullable', 'array', 'max:50'],
            'company_ids.*' => ['integer', 'distinct'],
            'date' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:'.now()->toDateString()],
            'team_id' => ['nullable', 'integer'],
            // กรองเฉพาะกราฟอัตราการมาทำงาน ส่วนอื่นของหน้าไม่เปลี่ยน (23 ธ.ค. 2569 · test-plan HD4)
            'chart_team_id' => ['nullable', 'integer'],
            'employee_id' => ['nullable', 'integer'],
            'period_months' => ['nullable', 'integer', Rule::in(self::PERIODS)],
            'chart_scope' => ['nullable', Rule::in(self::CHART_SCOPES)],
            'include_resigned' => ['nullable', 'boolean'],
            'status_filter' => ['nullable', Rule::in(['ALL', ...DashboardData::TODAY_STATUSES])],
            // กลุ่มพนักงาน (22 ธ.ค. 2569 · test-plan EG1, EG2) กรอง KPI กราฟ ตารางรายชื่อ อันดับ เฝ้าระวังสาย โควตา และภาพรวมบุคลากร
            'employee_group' => ['nullable', Rule::in(self::EMPLOYEE_GROUPS)],
        ], [
            'employee_group.in' => 'กลุ่มพนักงานต้องเป็น all, permanent หรือ intern',
            'period_months.in' => 'ช่วงย้อนหลังต้องเป็น 1, 3, 6, 9 หรือ 12 เดือน',
            'chart_scope.in' => 'รูปแบบกราฟต้องเป็น all, team หรือ person',
            'status_filter.in' => 'สถานะต้องเป็น on_time, late, absent_half_morning, on_leave, not_checked_in หรือ not_required',
            '*.integer' => 'รหัสที่ระบุต้องเป็นตัวเลข',
            'include_resigned.boolean' => 'ค่ารวมผู้ลาออกต้องเป็น true หรือ false',
            'company_ids.*' => 'รายการบริษัทต้องเป็นรหัสบริษัทที่ไม่ซ้ำกัน',
            'date.date_format' => 'วันที่ต้องเป็นรูปแบบ YYYY-MM-DD',
            'date.before_or_equal' => 'ดูข้อมูลได้ถึงวันนี้เท่านั้น',
        ]);

        /** @var User $actor */
        $actor = $request->user();
        $now = now();
        $isLead = $actor->hasRole(Role::LEAD);
        $requested = array_map('intval', [...($data['company_ids'] ?? []), ...(isset($data['company_id']) ? [$data['company_id']] : [])]);
        // null = SA ดูทุกบริษัท
        $selected = $this->resolveCompanies($actor, array_values(array_unique($requested)));
        $teamId = $this->resolveTeam($actor, $selected, isset($data['team_id']) ? (int) $data['team_id'] : null);
        $chartTeamId = $this->resolveTeam($actor, $selected, isset($data['chart_team_id']) ? (int) $data['chart_team_id'] : null);

        $group = $data['employee_group'] ?? 'all';
        $scope = fn () => Employee::query()->visibleTo($actor)
            ->when($selected !== null, fn (Builder $q) => $q->whereHas('org', fn (Builder $o) => $o->whereIn('company_id', $selected)))
            ->when($teamId !== null, fn (Builder $q) => $q->whereHas('org', fn (Builder $o) => $o->where('team_id', $teamId)))
            ->inEmployeeGroup($group);

        // สถานะของวันที่เลือก (ค่าเริ่มต้นวันนี้) · ดูย้อนหลังได้ไม่เกินวันนี้
        $asOf = isset($data['date']) ? Carbon::parse($data['date'])->setTimeFrom($now) : $now;
        $isToday = $asOf->isSameDay($now);
        $employeesOnDate = DashboardData::workingOn($scope(), $asOf);
        $rows = DashboardData::todayRows($employeesOnDate, $asOf);
        $statusFilter = $data['status_filter'] ?? 'ALL';
        // ตารางโควตาและเหตุการณ์ใกล้ถึงเป็นข้อมูลปัจจุบันเสมอ
        $employees = $isToday ? $employeesOnDate : DashboardData::workingOn($scope(), $now);

        // กติกาอ่านจาก SYSTEM_SETTING ทุกครั้ง · ดูหลายบริษัทแสดงกติกาของบริษัทผู้ดูถ้าอยู่ในรายการ มิฉะนั้นใช้บริษัทแรก
        $companyIds = $selected ?? Company::orderBy('id')->pluck('id')->all();
        $settings = SystemSetting::whereIn('company_id', $companyIds)->get()->keyBy('company_id');
        $ruleCompany = in_array($actor->companyId(), $companyIds, true) ? $actor->companyId() : ($companyIds[0] ?? null);
        $ruleSetting = $settings->get($ruleCompany);
        $companyId = $selected !== null && count($selected) === 1 ? $selected[0] : null;

        $months = (int) ($data['period_months'] ?? 1);
        $chartScope = $data['chart_scope'] ?? ($isLead ? 'team' : 'all');

        return ['data' => [
            'server_time' => $now->toIso8601String(),
            'server_date' => $now->toDateString(),
            'server_date_label' => ThaiDate::full($now),
            'calendar_year' => $now->year,
            'calendar_year_be' => $now->year + 543,
            // วันที่ของข้อมูลสถานะ และเวลาที่เซิร์ฟเวอร์สร้างข้อมูลชุดนี้ (ใช้แสดง "อัปเดตล่าสุด")
            'as_of_date' => $asOf->toDateString(),
            'as_of_date_label' => ThaiDate::full($asOf),
            'is_today' => $isToday,
            'generated_at' => $now->toIso8601String(),
            'scope' => [
                'company_id' => $companyId,
                'company_ids' => $selected ?? [],
                'all_companies' => $selected === null,
                'team_id' => $teamId,
                'chart_scope' => $chartScope,
                'period_months' => $months,
                'employee_group' => $group,
            ],
            'rules' => [
                'work_in_time' => $ruleSetting ? substr($ruleSetting->work_start, 0, 5) : null,
                // เวลาแรกที่นับขาดครึ่งเช้าจริงหลังรวมช่วงผ่อนผัน (22 ธ.ค. 2569 · เช่น ผ่อนผัน 59 วินาที → 09:41)
                'late_cutoff_time' => $ruleSetting ? LateRule::halfDayFrom($ruleSetting->late_threshold, $ruleSetting->late_grace_seconds) : null,
                'late_threshold_count' => $ruleSetting?->late_count_limit,
            ],
            'companies' => $actor->isSuperAdmin()
                ? Company::orderBy('id')->get()->map(fn (Company $c) => ['id' => $c->id, 'name' => $c->name, 'branch' => $c->branch, 'label' => $c->label()])->all()
                : [],
            'action_center' => $isLead ? [] : DashboardData::actionCenter($actor, $scope()->pluck('id')->all(), $now),
            'today_status' => [
                'kpi' => DashboardData::summarize($rows),
                'teams' => DashboardData::teams($rows, $employees),
                'employees' => ($statusFilter === 'ALL' ? $rows : $rows->where('status', $statusFilter))->values()->all(),
            ],
            'history' => DashboardData::history(
                $this->historyEmployeeIds($actor, $scope, $chartScope, $teamId, $chartTeamId, isset($data['employee_id']) ? (int) $data['employee_id'] : null, $request->boolean('include_resigned')),
                $asOf,
                $months,
            ),
            // สรุปอันดับการเข้างานรายวัน รายสัปดาห์ รายเดือน ที่สิ้นสุดวันที่เลือก (18 ธ.ค. 2569)
            'attendance_ranking' => DashboardData::attendanceRanking($employeesOnDate, $asOf),
            // เฝ้าระวังการสายนับสายตั้งแต่ต้นปีปฏิทินถึงวันที่เลือก (23 ธ.ค. 2569 · test-plan HD3)
            'watchlist' => DashboardData::watchlist($employeesOnDate, $asOf, $settings),
            'upcoming_items' => DashboardData::upcomingItems($companyIds, $employees, $now),
            'leave_quotas' => DashboardData::leaveQuotas($employees, $now->year),
            // ภาพรวมบุคลากรเฉพาะ HR, Admin, Super admin และไม่กรองตามทีม
            'workforce' => $isLead ? null : DashboardData::workforce(Employee::query()->visibleTo($actor)
                ->when($selected !== null, fn (Builder $q) => $q->whereHas('org', fn (Builder $o) => $o->whereIn('company_id', $selected)))
                ->inEmployeeGroup($group), $actor, $selected),
        ]];
    }

    /**
     * SA เลือกได้หลายบริษัท (ไม่เลือก = ทุกบริษัท คืน null) · คนอื่นใช้บริษัทตนเสมอ และขอบริษัทอื่นได้ 404 (test-plan R2)
     *
     * @param  list<int>  $requested
     * @return list<int>|null
     */
    private function resolveCompanies(User $actor, array $requested): ?array
    {
        if ($requested !== [] && Company::query()->visibleTo($actor)->whereKey($requested)->count() !== count($requested)) {
            throw new ApiException(404, 'COMPANY_NOT_FOUND', 'ไม่พบบริษัทที่ต้องการ');
        }
        if (! $actor->isSuperAdmin()) {
            return [$actor->companyId() ?? 0];
        }
        sort($requested);

        return $requested === [] ? null : $requested;
    }

    /**
     * ทีมต้องอยู่ในบริษัทที่เลือก และ Lead ขอได้เฉพาะทีมของตน (test-plan R6)
     *
     * @param  list<int>|null  $companyIds
     */
    private function resolveTeam(User $actor, ?array $companyIds, ?int $requested): ?int
    {
        if ($requested === null) {
            return null;
        }
        $team = Team::query()->visibleTo($actor)->find($requested);
        $allowed = $team !== null
            && ($companyIds === null || in_array((int) $team->company_id, $companyIds, true))
            && (! $actor->hasRole(Role::LEAD) || ($actor->employee !== null && in_array($team->id, LeaveService::teamIdsOf($actor->employee), true)));
        if (! $allowed) {
            throw new ApiException(404, 'TEAM_NOT_FOUND', 'ไม่พบทีมที่ต้องการ');
        }

        return $team->id;
    }

    /**
     * พนักงานที่ใช้คำนวณกราฟย้อนหลัง · all = ทั้งขอบเขต · team = ทีมที่เลือก หรือทีมของผู้ดู · person = พนักงานที่เลือก หรือตนเอง
     * ค่าเริ่มต้นไม่นับผู้ที่ลาออกแล้ว (feature-summary.md Feature 12)
     *
     * @return list<int>
     */
    private function historyEmployeeIds(User $actor, \Closure $scope, string $chartScope, ?int $teamId, ?int $chartTeamId, ?int $employeeId, bool $includeResigned): array
    {
        if ($chartScope === 'person') {
            if ($employeeId === null || $employeeId === (int) $actor->employee_id) {
                return array_filter([$actor->employee_id]);
            }
            if (! $scope()->whereKey($employeeId)->exists()) {
                throw new ApiException(404, 'EMPLOYEE_NOT_FOUND', 'ไม่พบข้อมูลพนักงานในระบบ');
            }

            return [$employeeId];
        }

        $query = $scope()->when(! $includeResigned, fn (Builder $q) => $q->where('status', Employee::STATUS_ACTIVE))
            ->when($chartTeamId !== null, fn (Builder $q) => $q->whereHas('org', fn (Builder $o) => $o->where('team_id', $chartTeamId)));
        if ($chartScope === 'team' && $teamId === null && $chartTeamId === null) {
            $teamIds = $actor->employee !== null ? LeaveService::teamIdsOf($actor->employee) : [];
            $query->whereHas('org', fn (Builder $o) => $o->whereIn('team_id', $teamIds ?: [0]));
        }

        return $query->pluck('id')->all();
    }

    /**
     * แจ้งเตือนส่วนตัว (คำขอที่ตนยื่น): ใบลาที่ถูกขอเหตุผล ใบลา แก้เวลา ออกก่อนเวลา และทรัพย์สินที่รออนุมัติ
     * ตามด้วยคำขอที่เพิ่งได้รับอนุมัติ · ทุกรายการพาไปส่วนประวัติของคำขอนั้นในหน้าของผู้ยื่นเอง ทุก role (ผู้ใช้สั่ง 23 ธ.ค. 2569)
     */
    private function pendingActions(Employee $employee): array
    {
        $actions = LeaveRequest::with('leaveType')->where('employee_id', $employee->id)
            ->where('status', LeaveRequest::NEED_REASON)->orderBy('start_date')->get()
            ->map(function (LeaveRequest $leave) {
                $left = max(0, LeaveRequest::REASON_EDIT_LIMIT - $leave->reason_edit_count);
                $dates = $leave->start_date->equalTo($leave->end_date)
                    ? ThaiDate::short($leave->start_date)
                    : ThaiDate::short($leave->start_date).' – '.ThaiDate::short($leave->end_date);

                return [
                    'id' => "leave-need-reason-{$leave->id}",
                    // type + params ให้หน้าจอสร้างข้อความตามภาษาที่เลือก · title / subtitle เป็นภาษาไทยสำรอง
                    'type' => 'leave_need_reason',
                    'params' => ['leave_type' => $leave->leaveType?->name, 'start_date' => $leave->start_date->toDateString(),
                        'end_date' => $leave->end_date->toDateString(), 'edits_left' => $left],
                    'title' => 'ใบลาถูกขอเหตุผลเพิ่มเติม',
                    'subtitle' => trim(($leave->leaveType?->name ?? 'ใบลา')." {$dates}").' · '.($left > 0 ? "แก้ไขเหตุผลได้อีก {$left} ครั้ง" : 'แก้ไขเหตุผลครบจำนวนครั้งแล้ว'),
                    'badge_label' => 'ต้องดำเนินการ',
                    'badge_variant' => 'warning',
                    'to' => RecentlyApproved::HISTORY_PAGES[ApprovalLog::TYPE_LEAVE],
                ];
            })->all();

        $pendingLeaves = LeaveRequest::where('employee_id', $employee->id)->where('status', LeaveRequest::PENDING)->count();
        if ($pendingLeaves > 0) {
            $actions[] = [
                'id' => 'leave-pending',
                'type' => 'leave_pending',
                'params' => ['count' => $pendingLeaves],
                'title' => 'ใบลารออนุมัติ',
                'subtitle' => 'อยู่ระหว่างรอประธานเจ้าหน้าที่บริหารพิจารณา',
                'badge_label' => "{$pendingLeaves} ใบ",
                'badge_variant' => 'info',
                'to' => RecentlyApproved::HISTORY_PAGES[ApprovalLog::TYPE_LEAVE],
            ];
        }

        $corrections = TimeCorrection::with('attendance')->whereIn('status', TimeCorrection::OPEN_STATUSES)
            ->whereHas('attendance', fn (Builder $a) => $a->where('employee_id', $employee->id))->orderBy('id')->get();
        foreach ($corrections->where('status', TimeCorrection::NEED_REASON) as $correction) {
            $workDate = $correction->attendance->work_date;
            $actions[] = [
                'id' => "time-correction-need-reason-{$correction->id}",
                'type' => 'time_correction_need_reason',
                'params' => ['work_date' => $workDate->toDateString()],
                'title' => 'คำขอแก้เวลาถูกขอเหตุผลเพิ่มเติม',
                'subtitle' => ThaiDate::short($workDate),
                'badge_label' => 'ต้องดำเนินการ',
                'badge_variant' => 'warning',
                'to' => RecentlyApproved::HISTORY_PAGES[ApprovalLog::TYPE_TIME_CORRECTION],
            ];
        }
        $pendingCorrections = $corrections->where('status', TimeCorrection::PENDING)->count();
        if ($pendingCorrections > 0) {
            $actions[] = [
                'id' => 'time-correction-pending',
                'type' => 'time_correction_pending',
                'params' => ['count' => $pendingCorrections],
                'title' => 'คำขอแก้เวลารออนุมัติ',
                'subtitle' => 'อยู่ระหว่างรอผู้อนุมัติพิจารณา',
                'badge_label' => "{$pendingCorrections} รายการ",
                'badge_variant' => 'info',
                'to' => RecentlyApproved::HISTORY_PAGES[ApprovalLog::TYPE_TIME_CORRECTION],
            ];
        }

        $pendingEarly = EarlyLeaveRequest::where('employee_id', $employee->id)->where('status', EarlyLeaveRequest::PENDING)->count();
        if ($pendingEarly > 0) {
            $actions[] = [
                'id' => 'early-leave-pending',
                'type' => 'early_leave_pending',
                'params' => ['count' => $pendingEarly],
                'title' => 'คำขอออกก่อนเวลารออนุมัติ',
                'subtitle' => 'อยู่ระหว่างรอผู้อนุมัติพิจารณา',
                'badge_label' => "{$pendingEarly} รายการ",
                'badge_variant' => 'info',
                'to' => RecentlyApproved::HISTORY_PAGES[ApprovalLog::TYPE_EARLY_LEAVE],
            ];
        }

        $pendingAssets = AssetRequest::where('employee_id', $employee->id)->where('status', AssetRequest::PENDING)->count();
        if ($pendingAssets > 0) {
            $actions[] = [
                'id' => 'asset-pending',
                'type' => 'asset_pending',
                'params' => ['count' => $pendingAssets],
                'title' => 'คำขอทรัพย์สินรออนุมัติ',
                'subtitle' => 'อยู่ระหว่างรอผู้อนุมัติพิจารณา',
                'badge_label' => "{$pendingAssets} รายการ",
                'badge_variant' => 'info',
                'to' => RecentlyApproved::HISTORY_PAGES[ApprovalLog::TYPE_ASSET],
            ];
        }

        return [...$actions, ...RecentlyApproved::for($employee)];
    }
}
