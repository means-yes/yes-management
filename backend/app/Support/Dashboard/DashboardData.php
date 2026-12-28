<?php

namespace App\Support\Dashboard;

use App\Models\Asset;
use App\Models\AssetRequest;
use App\Models\Attendance;
use App\Models\Employee;
use App\Models\EmployeeProfile;
use App\Models\Employment;
use App\Models\Holiday;
use App\Models\HolidayCalendar;
use App\Models\LeaveQuota;
use App\Models\LeaveRequest;
use App\Models\Probation;
use App\Models\ResignationRequest;
use App\Models\Role;
use App\Models\SystemSetting;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Support\Attendance\LateRule;
use App\Support\Employees\InternshipAlerts;
use App\Support\LeaveQuota\QuotaManager;
use App\Support\LeaveQuota\QuotaRule;
use App\Support\LeaveQuota\QuotaView;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * ข้อมูลของหน้า Dashboard (Feature 12) · ไม่มีตารางของตนเอง อ่านจาก ATTENDANCE, LEAVE_REQUEST, EMPLOYEE, LEAVE_QUOTA
 * ผู้เรียกต้องจำกัดขอบเขตพนักงานด้วย Employee::visibleTo ก่อนส่งเข้ามา (ADR-0006 ชั้นที่ 2)
 * กติกา (เวลาเข้างาน เวลาตัดสาย จำนวนครั้งสาย) อ่านจาก SYSTEM_SETTING ทุกครั้ง ไม่มี cache
 */
class DashboardData
{
    public const ON_LEAVE = 'on_leave';

    public const NOT_CHECKED_IN = 'not_checked_in';

    /** ไม่ต้องลงเวลา (Work From Home หรือยกเว้นการลงเวลา) แสดงแยกจากยังไม่ลงเวลา (ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan RA3, RA5) */
    public const NOT_REQUIRED = 'not_required';

    /** ลำดับสถานะวันนี้ ใช้ทั้งเรียงรายชื่อและเป็นตัวกรอง status_filter */
    public const TODAY_STATUSES = [Attendance::ON_TIME, Attendance::LATE, Attendance::ABSENT_HALF_MORNING, self::ON_LEAVE, self::NOT_CHECKED_IN, self::NOT_REQUIRED];

    /**
     * คอลัมน์ของตารางโควตาใน Dashboard ระบุประเภทลาด้วยชื่อ แบบเดียวกับ QuotaRule::MATERNITY_NAME
     * (LEAVE_TYPE ยังไม่มีรหัสประเภท) ประเภทอื่นหรือที่เปลี่ยนชื่อยังอยู่ครบใน quotas ของแต่ละแถว
     */
    public const QUOTA_COLUMNS = ['พักร้อน' => 'annual', 'ลากิจ' => 'personal', 'ลาป่วย' => 'sick', 'ลาคลอด' => 'maternity'];

    /** ลำดับสิทธิ์ของ role (Super admin ⊇ Admin ⊇ HR) ใช้เรียงตารางโควตา */
    public const ROLE_RANK = [Role::SUPER_ADMIN => 5, Role::ADMIN => 4, Role::HR => 3, Role::LEAD => 2, Role::EMPLOYEE => 1, Role::INTERN => 0];

    /** จำนวนอันดับที่แสดงต่อรายการในสรุปอันดับการเข้างาน (ขนาดการแสดงผล ไม่ใช่กติกาธุรกิจ · ผู้ใช้กำหนด 10 อันดับ 23 ธ.ค. 2569 เดิม 5) */
    public const RANKING_LIMIT = 10;

    private const RELATIONS = ['profile', 'user.role', 'employment', 'currentPeriod', 'org.company', 'org.position', 'org.team.lead.profile', 'org.team.lead.user'];

    /**
     * พนักงานที่อยู่ในรอบการจ้าง ณ วันที่ดู (EMPLOYMENT_PERIOD เริ่มแล้วและยังไม่สิ้นสุดก่อนวันนั้น)
     * ดูวันย้อนหลังจึงนับผู้ที่ลาออกภายหลังด้วย · พนักงานที่ยังไม่มีรอบการจ้างนับเมื่อสถานะยังทำงานอยู่
     *
     * @return Collection<int, Employee>
     */
    public static function workingOn(Builder $employees, CarbonInterface $date): Collection
    {
        $day = $date->toDateString();

        return $employees
            ->where(fn (Builder $q) => $q
                ->whereHas('periods', fn (Builder $p) => $p->whereDate('start_date', '<=', $day)
                    ->where(fn (Builder $end) => $end->whereNull('end_date')->orWhereDate('end_date', '>=', $day)))
                ->orWhere(fn (Builder $none) => $none->doesntHave('periods')->where('status', Employee::STATUS_ACTIVE)))
            ->with(self::RELATIONS)
            ->orderBy('employee_code')
            ->get();
    }

    /**
     * สถานะวันนี้รายคน: ลงเวลาแล้วใช้สถานะการลงเวลา (ยกเว้นสายแล้วนับตรงเวลา) · ไม่ต้องลงเวลา = not_required (แม้มีใบลา)
     * ยังไม่ลงเวลาแต่มีใบลาที่อนุมัติแล้วครอบวันนี้ = ลา · นอกนั้น = ยังไม่ลงเวลา (จึงมีเฉพาะคนที่ต้องลงเวลา)
     * ใบลาครึ่งวันที่มาทำงานด้วยแสดงตามการลงเวลา
     *
     * @param  Collection<int, Employee>  $employees
     * @return Collection<int, array<string, mixed>>
     */
    public static function todayRows(Collection $employees, CarbonInterface $date): Collection
    {
        $ids = $employees->pluck('id')->all();
        $day = $date->toDateString();

        $attendances = Attendance::whereIn('employee_id', $ids)->whereDate('work_date', $day)
            ->whereNotNull('check_in')->get()->keyBy('employee_id');
        $onLeave = LeaveRequest::whereIn('employee_id', $ids)->where('status', LeaveRequest::APPROVED)
            ->whereDate('start_date', '<=', $day)->whereDate('end_date', '>=', $day)
            ->pluck('employee_id')->flip();

        $order = array_flip(self::TODAY_STATUSES);

        return $employees->map(function (Employee $e) use ($attendances, $onLeave) {
            /** @var Attendance|null $attendance */
            $attendance = $attendances->get($e->id);
            $exempt = $attendance?->isExempt() ?? false;
            $status = match (true) {
                // ลาครึ่งเช้าแล้วมาทำงานช่วงบ่าย นับเป็นลา ไม่ใช่สายหรือขาด (24 ธ.ค. 2569 · test-plan ML3)
                $attendance?->status === Attendance::LEAVE_HALF_MORNING => self::ON_LEAVE,
                $attendance !== null => $exempt ? Attendance::ON_TIME : ($attendance->status ?? Attendance::ON_TIME),
                // แถวการลงเวลาที่มีอยู่ก่อนถูกยกเว้นยังนับตามปกติ (สาขาบน)
                ! ($e->org?->requiresAttendance() ?? true) => self::NOT_REQUIRED,
                $onLeave->has($e->id) => self::ON_LEAVE,
                default => self::NOT_CHECKED_IN,
            };

            return [
                'id' => $e->id,
                'employee_code' => $e->employee_code,
                'full_name' => $e->labelName(),
                ...self::orgFields($e),
                'check_in_at' => $attendance?->check_in?->format('H:i'),
                'status' => $status,
                'is_exempted' => $exempt,
                // รายชื่อ "ไม่ต้องลงเวลา" แสดงว่าเป็น Work From Home หรือไม่ (ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan RA5)
                'is_wfh' => $e->org?->isWorkFromHome() ?? false,
            ];
        })->sortBy([fn ($a, $b) => $order[$a['status']] <=> $order[$b['status']], ['employee_code', 'asc']])->values();
    }

    /**
     * total = คนที่ต้องลงเวลา (ตัวหารของ "ตรงเวลา") ไม่รวม not_required ซึ่งส่งเป็นจำนวนแยก
     *
     * @param  Collection<int, array<string, mixed>>  $rows
     */
    public static function summarize(Collection $rows): array
    {
        $kpi = ['total' => $rows->where('status', '!=', self::NOT_REQUIRED)->count()];
        foreach (self::TODAY_STATUSES as $status) {
            $kpi[$status] = $rows->where('status', $status)->count();
        }

        return $kpi;
    }

    /**
     * ภาพรวมรายทีม · พนักงานที่ยังไม่มีทีมรวมเป็นกลุ่ม "ไม่ระบุทีม" ของแต่ละบริษัท
     *
     * @param  Collection<int, array<string, mixed>>  $rows
     * @param  Collection<int, Employee>  $employees
     */
    public static function teams(Collection $rows, Collection $employees): array
    {
        $leads = $employees->mapWithKeys(fn (Employee $e) => [$e->org?->team_id ?? 0 => $e->org?->team?->lead]);

        return $rows->groupBy(fn (array $r) => $r['company_id'].'-'.($r['team_id'] ?? 0))
            ->map(function (Collection $group) use ($leads) {
                $first = $group->first();
                $lead = $first['team_id'] !== null ? $leads->get($first['team_id']) : null;

                return [
                    'company_id' => $first['company_id'],
                    'company_name' => $first['company_name'],
                    'team_id' => $first['team_id'],
                    'team_name' => $first['team_name'] ?? 'ไม่ระบุทีม',
                    'lead_name' => $lead?->labelName(),
                    'lead_employee_id' => $lead?->id,
                    ...self::summarize($group),
                ];
            })
            ->sortBy([['company_id', 'asc'], fn ($a, $b) => ($a['team_id'] === null) <=> ($b['team_id'] === null), ['team_name', 'asc']])
            ->values()->all();
    }

    /**
     * อัตรามาตรงเวลารายเดือน (%) = รายการลงเวลาที่ตรงเวลาหรือได้รับการยกเว้นสาย ÷ รายการลงเวลาทั้งหมดของเดือน
     * เดือนที่ไม่มีการลงเวลาเป็น 0 และ records = 0 ให้หน้าจอแยกออกจากเดือนที่มาสายทั้งหมด
     * ทุกช่วงสิ้นสุดที่วันที่ดู ($today) · 1 เดือน = รายวันตั้งแต่ต้นเดือนถึงวันที่ดู ข้ามวันที่ไม่มีการลงเวลา เส้นกราฟจึงไม่ตกเป็น 0 ในวันหยุด (test-plan HD1, HD2)
     *
     * @param  list<int>  $employeeIds
     */
    public static function history(array $employeeIds, CarbonInterface $today, int $months): array
    {
        $daily = $months === 1;
        $start = $today->copy()->startOfMonth()->subMonths($months - 1);
        $records = Attendance::whereIn('employee_id', $employeeIds)->whereNotNull('check_in')
            ->whereDate('work_date', '>=', $start->toDateString())->whereDate('work_date', '<=', $today->toDateString())
            ->get(['work_date', 'status', 'exception_note'])
            ->groupBy(fn (Attendance $a) => $a->work_date->format($daily ? 'Y-m-d' : 'Y-m'));

        /** @param  Collection<int, Attendance>  $items */
        $rate = function (Collection $items): array {
            // ลาครึ่งเช้าไม่ใช่การมาสาย จึงไม่ฉุดอัตราตรงเวลา (แบบเดียวกับรายการที่ยกเว้นสาย)
            $onTime = $items->filter(fn (Attendance $a) => in_array($a->status, [Attendance::ON_TIME, Attendance::LEAVE_HALF_MORNING], true) || $a->isExempt())->count();

            return [
                'attendance_rate' => $items->isEmpty() ? 0 : round($onTime * 100 / $items->count(), 1),
                'records' => $items->count(),
            ];
        };

        if ($daily) {
            return $records->sortKeys()->map(function (Collection $items, string $date) use ($rate) {
                $day = $items->first()->work_date;

                return [
                    'month' => $day->format('Y-m'),
                    'date' => $date,
                    'month_label' => $day->day.' '.ThaiDate::month($day->month),
                    ...$rate($items),
                ];
            })->values()->all();
        }

        return collect(range(0, $months - 1))->map(function (int $i) use ($start, $records, $rate) {
            $month = $start->copy()->addMonths($i);

            return [
                'month' => $month->format('Y-m'),
                'month_label' => ThaiDate::month($month->month),
                ...$rate($records->get($month->format('Y-m'), collect())),
            ];
        })->all();
    }

    /**
     * เฝ้าระวังการสาย: นับสายที่ไม่ได้รับการยกเว้นตั้งแต่ต้นปีปฏิทินถึงวันที่ดู แสดงคนที่สายตั้งแต่ (late_count_limit − 1) ครั้งขึ้นไป
     * พร้อมยอดสายสะสมทั้งปีและจำนวนขาดครึ่งเช้าที่แปลงจากสาย (ทุก late_count_limit ครั้ง = 1)
     * เกณฑ์อ่านจาก SYSTEM_SETTING ของบริษัทพนักงานแต่ละคน
     *
     * @param  Collection<int, Employee>  $employees
     * @param  Collection<int, SystemSetting>  $settings  keyBy company_id
     */
    public static function watchlist(Collection $employees, CarbonInterface $asOf, Collection $settings): array
    {
        $lates = Attendance::with('location')
            ->whereIn('employee_id', $employees->pluck('id')->all())
            ->whereYear('work_date', $asOf->year)->whereDate('work_date', '<=', $asOf->toDateString())
            ->where('status', Attendance::LATE)
            ->orderByDesc('work_date')
            ->get()
            ->groupBy('employee_id');

        return $employees->map(function (Employee $e) use ($lates, $settings) {
            /** @var Collection<int, Attendance> $records */
            $records = $lates->get($e->id, collect());
            $count = $records->reject(fn (Attendance $a) => $a->isExempt())->count();
            $limit = $settings->get($e->org?->company_id)?->late_count_limit;
            if ($count === 0 || $count < max(1, ($limit ?? 1) - 1)) {
                return null;
            }

            return [
                'employee_id' => $e->id,
                'employee_code' => $e->employee_code,
                'full_name' => $e->labelName(),
                ...self::orgFields($e),
                'late_count' => $count,
                'late_count_limit' => $limit,
                ...($limit !== null ? array_diff_key(LateRule::yearSummary($count, $limit), ['late_count' => true]) : []),
                'records' => $records->map(fn (Attendance $a) => [
                    'id' => $a->id,
                    'work_date' => $a->work_date->toDateString(),
                    'date_label' => ThaiDate::withShortDay($a->work_date),
                    'check_in_at' => $a->check_in?->format('H:i').' น.',
                    'location_label' => $a->location ? trim($a->location->name.($a->ip_address ? ' · '.$a->ip_address : '')) : ($a->ip_address ?? '-'),
                    'is_exempted' => $a->isExempt(),
                    'note' => $a->exception_note ?? '',
                ])->values()->all(),
            ];
        })->filter()->sortBy([['late_count', 'desc'], ['employee_code', 'asc']])->values()->all();
    }

    /**
     * สรุปอันดับการเข้างาน (ผู้ใช้กำหนด 18 ธ.ค. 2569 · test-plan AR1–AR5) ทุกช่วงสิ้นสุดที่วันที่ดู
     * - day: วันที่ดู เรียงตามเวลา check in (มาเช้า: เช้าสุดก่อน · มาสาย: สายสุดก่อน)
     * - week: จันทร์ของสัปดาห์ที่มีวันที่ดู · month: วันที่ 1 ของเดือน · เรียงตามจำนวนครั้งมากสุด แล้วเวลาเข้าเฉลี่ย
     * มาเช้า = สถานะ on_time (check in ไม่เกิน work_in_time ของแต่ละคน) · มาสาย = late และ absent_half_morning
     * ที่ไม่ได้รับการยกเว้น · สถานะคำนวณไว้แล้วตอนลงเวลาจาก SYSTEM_SETTING จึงไม่อ่านกติกาซ้ำที่นี่
     *
     * @param  Collection<int, Employee>  $employees  พนักงานในขอบเขตที่ผู้ใช้มองเห็น ณ วันที่ดู
     */
    public static function attendanceRanking(Collection $employees, CarbonInterface $asOf): array
    {
        $byId = $employees->keyBy('id');
        $to = $asOf->toDateString();
        $periods = [
            'day' => $to,
            'week' => $asOf->copy()->startOfWeek(CarbonInterface::MONDAY)->toDateString(),
            'month' => $asOf->copy()->startOfMonth()->toDateString(),
        ];

        $records = Attendance::whereIn('employee_id', $byId->keys()->all())
            ->whereNotNull('check_in')
            ->whereIn('status', [Attendance::ON_TIME, Attendance::LATE, Attendance::ABSENT_HALF_MORNING])
            ->whereDate('work_date', '>=', min($periods))->whereDate('work_date', '<=', $to)
            ->get(['employee_id', 'work_date', 'check_in', 'status', 'exception_note']);
        $early = $records->filter(fn (Attendance $a) => $a->status === Attendance::ON_TIME);
        $late = $records->filter(fn (Attendance $a) => $a->status !== Attendance::ON_TIME && ! $a->isExempt());

        $ranking = [];
        foreach ($periods as $period => $from) {
            $within = fn (Collection $items) => $items->filter(fn (Attendance $a) => $a->work_date->toDateString() >= $from);
            $ranking[$period] = [
                'from' => $from,
                'to' => $to,
                'early' => $period === 'day' ? self::rankDaily($within($early), $byId, true) : self::rankCumulative($within($early), $byId, true),
                'late' => $period === 'day' ? self::rankDaily($within($late), $byId, false) : self::rankCumulative($within($late), $byId, false),
            ];
        }

        return $ranking;
    }

    /**
     * รายวัน: 1 แถวต่อคน (1 คนลงเวลาได้วันละครั้ง) เรียงตามเวลา check in
     *
     * @param  Collection<int, Attendance>  $items
     * @param  Collection<int, Employee>  $byId
     */
    private static function rankDaily(Collection $items, Collection $byId, bool $earliestFirst): array
    {
        return $items
            ->map(fn (Attendance $a) => [
                ...self::rankingPerson($byId->get($a->employee_id)),
                'count' => 1,
                'check_in_at' => $a->check_in->format('H:i'),
                'avg_check_in' => $a->check_in->format('H:i'),
                'status' => $a->status,
                '_seconds' => self::secondsOfDay($a->check_in),
            ])
            ->sortBy([['_seconds', $earliestFirst ? 'asc' : 'desc'], ['employee_code', 'asc']])
            ->take(self::RANKING_LIMIT)
            ->map(fn (array $row) => array_diff_key($row, ['_seconds' => true]))
            ->values()->all();
    }

    /**
     * รายสัปดาห์และรายเดือน: นับครั้งต่อคน เสมอกันให้เวลาเข้าเฉลี่ยตัดสิน (มาเช้า: เฉลี่ยเช้ากว่าก่อน · มาสาย: เฉลี่ยสายกว่าก่อน)
     *
     * @param  Collection<int, Attendance>  $items
     * @param  Collection<int, Employee>  $byId
     */
    private static function rankCumulative(Collection $items, Collection $byId, bool $earliestFirst): array
    {
        return $items->groupBy('employee_id')
            ->map(function (Collection $group, int $employeeId) use ($byId) {
                $average = (int) round($group->avg(fn (Attendance $a) => self::secondsOfDay($a->check_in)));

                return [
                    ...self::rankingPerson($byId->get($employeeId)),
                    'count' => $group->count(),
                    'avg_check_in' => sprintf('%02d:%02d', intdiv($average, 3600), intdiv($average % 3600, 60)),
                    '_seconds' => $average,
                ];
            })
            ->sortBy([['count', 'desc'], ['_seconds', $earliestFirst ? 'asc' : 'desc'], ['employee_code', 'asc']])
            ->take(self::RANKING_LIMIT)
            ->map(fn (array $row) => array_diff_key($row, ['_seconds' => true]))
            ->values()->all();
    }

    private static function secondsOfDay(CarbonInterface $time): int
    {
        return $time->hour * 3600 + $time->minute * 60 + $time->second;
    }

    /** @return array<string, mixed> */
    private static function rankingPerson(Employee $e): array
    {
        return [
            'employee_id' => $e->id,
            'employee_code' => $e->employee_code,
            'full_name' => $e->labelName(),
            ...self::orgFields($e),
        ];
    }

    /**
     * ตารางโควตาวันลาของปี · ใช้ QuotaManager เดียวกับ Feature 6 จึงได้ยอดตรงกับหน้ารายละเอียดพนักงาน
     *
     * @param  Collection<int, Employee>  $employees
     */
    public static function leaveQuotas(Collection $employees, int $year): array
    {
        $probations = Probation::whereIn('employee_id', $employees->pluck('id')->all())
            ->where('status', Probation::STATUS_IN)->get()->keyBy('employee_id');
        $unpaid = QuotaView::unpaidUsed($employees->pluck('id')->all(), $year);

        return $employees
            ->filter(fn (Employee $e) => in_array($year, QuotaManager::availableYears($e), true))
            ->map(function (Employee $e) use ($year, $probations, $unpaid) {
                $role = $e->user?->roleCode();
                $probation = $probations->get($e->id);
                $row = [
                    'employee_id' => $e->id,
                    'employee_code' => $e->employee_code,
                    'full_name' => $e->labelName(),
                    // ช่องค้นหาตารางโควตาค้นได้ทั้งชื่อไทยและอังกฤษ (test-plan NS2)
                    'search_names' => $e->searchNames(),
                    ...self::orgFields($e),
                    'role' => $role,
                    'role_rank' => self::ROLE_RANK[$role] ?? 0,
                    'eligibility_status' => match ($probation?->stage) {
                        Probation::STAGE_PRE => 'probation_15',
                        Probation::STAGE_MAIN => 'probation_119',
                        default => 'active',
                    },
                    'probation_days' => $probation?->days,
                ];
                foreach (self::QUOTA_COLUMNS as $key) {
                    $row[$key] = ['entitled' => 0.0, 'used' => 0.0, 'remaining' => 0.0, 'max' => 0.0, 'unpaid_used' => 0.0, 'max_remaining' => 0.0, 'allows_unpaid' => false];
                }

                // ประเภทสำหรับ Intern แสดงเฉพาะ Intern และ Intern เห็นเฉพาะประเภทนี้ (21 ธ.ค. 2569)
                $row['quotas'] = QuotaManager::forYear($e, $year)->filter(fn (LeaveQuota $q) => QuotaRule::allowsIntern((bool) $q->leaveType?->intern_only, $e->isIntern()))
                    ->map(function (LeaveQuota $q) use (&$row, $unpaid) {
                        // entitled / used / remaining = วันรับค่าจ้าง · max / unpaid_used / max_remaining รวมลาไม่รับค่าจ้าง (null = ไม่จำกัด)
                        $view = QuotaView::fields($q, $unpaid);
                        $cell = ['entitled' => $q->entitled_days + $q->carried_days, 'used' => $q->used_days, 'remaining' => $q->remaining(),
                            'max' => $view['max_days'], 'unpaid_used' => $view['unpaid_used_days'], 'max_remaining' => $view['max_remaining_days'],
                            'allows_unpaid' => $view['allows_unpaid']];
                        if (($key = self::QUOTA_COLUMNS[$q->leaveType?->name] ?? null) !== null) {
                            $row[$key] = $cell;
                        }

                        return ['leave_type_id' => $q->leave_type_id, 'leave_type_name' => $q->leaveType?->name, 'carried' => $q->carried_days, ...$cell];
                    })->values()->all();

                return $row;
            })
            ->sortBy([['role_rank', 'desc'], ['employee_code', 'asc']])
            ->values()->all();
    }

    /**
     * ภาพรวมบุคลากร (HR, Admin, Super admin) · ค่าเริ่มต้นไม่นับผู้ที่ลาออกแล้ว จึงแยกจำนวนผู้ลาออกไว้ต่างหาก
     * พร้อมภาพรวมทรัพย์สิน (Feature 10) ของบริษัทเดียวกัน
     *
     * @param  list<int>|null  $companyIds  null = ทุกบริษัทที่ผู้ใช้มองเห็น
     */
    public static function workforce(Builder $employees, User $actor, ?array $companyIds): array
    {
        $active = (clone $employees)->where('status', Employee::STATUS_ACTIVE)->with(['profile', 'employment'])->get();
        $type = fn (string $t) => $active->filter(fn (Employee $e) => $e->employment?->employee_type === $t)->count();
        $permanent = $type('permanent');
        $probation = $type(Employment::PROBATIONARY);

        return [
            'active' => $active->count(),
            'thai' => $active->filter(fn (Employee $e) => $e->profile?->nationality_type === EmployeeProfile::THAI)->count(),
            'foreign' => $active->filter(fn (Employee $e) => $e->profile?->nationality_type === EmployeeProfile::FOREIGN)->count(),
            'permanent' => $permanent,
            'probation' => $probation,
            'other' => $active->count() - $permanent - $probation,
            'resigned' => (clone $employees)->where('status', Employee::STATUS_RESIGNED)->count(),
            'assets' => self::assets($actor, $companyIds),
        ];
    }

    /** @param list<int>|null $companyIds */
    private static function assets(User $actor, ?array $companyIds): array
    {
        $assets = Asset::query()->visibleTo($actor)
            ->when($companyIds !== null, fn (Builder $q) => $q->whereIn('company_id', $companyIds))
            ->get(['id', 'status', 'warranty_end']);
        $count = fn (string $status) => $assets->where('status', $status)->count();

        return [
            'total' => $assets->count(),
            'available' => $count(Asset::AVAILABLE),
            'in_use' => $count(Asset::IN_USE),
            'repair' => $count(Asset::REPAIR),
            'retired' => $count(Asset::RETIRED),
            'warranty_soon' => $assets->filter(fn (Asset $a) => $a->warrantyExpiringSoon())->count(),
        ];
    }

    /**
     * สิ่งที่ต้องจัดการวันนี้ (HR, Admin, Super admin) แสดงเฉพาะรายการที่มีจำนวนมากกว่า 0
     *
     * @param  list<int>  $employeeIds  พนักงานในขอบเขตที่ผู้ใช้มองเห็น
     */
    public static function actionCenter(User $actor, array $employeeIds, CarbonInterface $today): array
    {
        $items = [];

        // ใบลาและคำขอแก้เวลาที่ยังค้าง ทำให้รายงานประจำเดือนเป็นฉบับร่าง (Feature 13) นับทุกขั้นอนุมัติ (คำขอที่ถูกขอเหตุผลรอพนักงานแก้ จึงไม่นับ)
        if ($actor->isSuperAdmin()) {
            $leaves = LeaveRequest::whereIn('employee_id', $employeeIds)->where('status', LeaveRequest::PENDING)->count();
            $corrections = TimeCorrection::where('status', TimeCorrection::PENDING)
                ->whereHas('attendance', fn (Builder $a) => $a->whereIn('employee_id', $employeeIds))->count();
            // แยกการ์ดตามประเภทคำขอ เพื่อให้หน้าจอใช้สีเดียวกับหน้ารออนุมัติ (ผู้ใช้สั่ง 28 ธ.ค. 2569)
            foreach ([
                ['pending-leaves', 'คำขอลารออนุมัติ', $leaves],
                ['pending-time-corrections', 'คำขอแก้เวลารออนุมัติ', $corrections],
            ] as [$id, $title, $count]) {
                if ($count === 0) {
                    continue;
                }
                $items[] = [
                    'id' => $id,
                    'title' => $title,
                    'subtitle' => 'รายงานประจำเดือนเป็นฉบับร่างจนกว่าจะอนุมัติครบ',
                    'count' => $count,
                    'count_label' => "{$count} ใบ",
                    // ตัวเลขดิบให้หน้าจอสร้างข้อความตามภาษาที่เลือก (i18n) · title / subtitle เป็นภาษาไทยสำรอง
                    'params' => ['count' => $count],
                    'variant' => 'danger',
                    'to' => '/admin/approvals',
                ];
            }

            // คำขอลาออกอนุมัติได้เฉพาะ Super admin แสดงจนกว่าจะตัดสิน (ผู้ใช้ยืนยันกติกา 18 ธ.ค. 2569 · test-plan RS6)
            $resignations = ResignationRequest::whereIn('employee_id', $employeeIds)->where('status', ResignationRequest::PENDING)->count();
            if ($resignations > 0) {
                $items[] = [
                    'id' => 'pending-resignations',
                    'title' => 'คำขอลาออกรออนุมัติ',
                    'subtitle' => "คำขอลาออก {$resignations} รายการ · การลาออกจะมีผลเมื่อได้รับอนุมัติ",
                    'count' => $resignations,
                    'count_label' => "{$resignations} รายการ",
                    'params' => ['count' => $resignations],
                    'variant' => 'danger',
                    'to' => '/admin/approvals',
                ];
            }
        }

        $due = Probation::whereIn('employee_id', $employeeIds)->where('status', Probation::STATUS_IN)
            ->whereDate('alert_date', '<=', $today->toDateString())->get();
        if ($due->isNotEmpty()) {
            $items[] = [
                'id' => 'probation-due',
                'title' => 'ทดลองงานใกล้ครบกำหนด',
                'subtitle' => $due->groupBy('days')->sortKeys()
                    ->map(fn (Collection $g, int $days) => "รอบ {$days} วัน: {$g->count()} คน")->implode(' · '),
                'count' => $due->count(),
                'count_label' => $due->count().' คน',
                'params' => ['rounds' => $due->groupBy('days')->sortKeys()
                    ->map(fn (Collection $g, int $days) => ['days' => $days, 'count' => $g->count()])->values()->all()],
                'variant' => 'warning',
                'to' => '/admin/probation',
            ];
        }

        // นักศึกษาฝึกงานใกล้ครบกำหนดฝึกงาน (21 ธ.ค. 2569 · test-plan IN17) กลไกเดียวกับทดลองงาน แต่ไม่ได้เก็บในตาราง PROBATION
        $internDue = InternshipAlerts::due($today, $employeeIds);
        if ($internDue->isNotEmpty()) {
            $items[] = [
                'id' => 'internship-due',
                'title' => 'นักศึกษาฝึกงานใกล้ครบกำหนด',
                'subtitle' => "นักศึกษาฝึกงาน {$internDue->count()} คน ถึงวันแจ้งเตือนครบกำหนดฝึกงานแล้ว",
                'count' => $internDue->count(),
                'count_label' => $internDue->count().' คน',
                'params' => ['count' => $internDue->count()],
                'variant' => 'warning',
                'to' => '/admin/employees',
            ];
        }

        // คำขอทรัพย์สินอนุมัติได้ทั้ง HR, Admin และ Super admin (Feature 10)
        $assetRequests = AssetRequest::whereIn('employee_id', $employeeIds)->where('status', AssetRequest::PENDING)
            ->pluck('type')->countBy();
        if ($assetRequests->sum() > 0) {
            $items[] = [
                'id' => 'pending-asset-requests',
                'title' => 'คำขอทรัพย์สินรออนุมัติ',
                'subtitle' => collect(AssetRequest::TYPE_LABELS)
                    ->map(fn (string $label, string $type) => $assetRequests->get($type) ? "{$label} {$assetRequests->get($type)}" : null)
                    ->filter()->implode(' · ').' (อัปเดตผู้ถือครองอัตโนมัติเมื่ออนุมัติ)',
                'count' => $assetRequests->sum(),
                'count_label' => $assetRequests->sum().' รายการ',
                // แยกตามประเภทของ API (borrow / return / replace)
                'params' => collect(AssetRequest::API_TYPES)->map(fn (string $db) => (int) $assetRequests->get($db, 0))->all(),
                'variant' => 'warning',
                'to' => '/admin/approvals',
            ];
        }

        $pendingSetup = User::whereIn('employee_id', $employeeIds)->where('is_active', true)->whereNull('password')->count();
        if ($pendingSetup > 0) {
            $items[] = [
                'id' => 'pending-setup',
                'title' => 'บัญชีรอยืนยันอีเมลและตั้งรหัสผ่าน',
                'subtitle' => "ยังไม่ตั้งรหัสผ่าน {$pendingSetup} บัญชี · ส่งลิงก์ใหม่ได้ที่หน้าบัญชีผู้ใช้",
                'count' => $pendingSetup,
                'count_label' => $pendingSetup.' บัญชี',
                'params' => ['accounts' => $pendingSetup],
                'variant' => 'info',
                'to' => '/admin/users',
            ];
        }

        return $items;
    }

    /**
     * เหตุการณ์ใกล้ถึง: วันหยุดถัดไปจากปฏิทินที่ใช้งานของบริษัท และวันเกิดของพนักงานในขอบเขตตั้งแต่วันนี้ถึงสิ้นเดือน
     * ส่งแยกส่วนให้หน้าจอเน้นชื่อ วันที่ และจำนวนวันได้ (23 ธ.ค. 2569 เดิมเป็นข้อความสำเร็จรูป) เรียงจากใกล้ที่สุด
     *
     * @param  list<int>  $companyIds
     * @param  Collection<int, Employee>  $employees
     * @return list<array{type: string, title: string, date: string, date_label: string, in_days: int}>
     */
    public static function upcomingItems(array $companyIds, Collection $employees, CarbonInterface $today): array
    {
        return self::upcomingFrom(self::nextHoliday(
            fn (Builder $q) => $q->whereHas('calendar', fn (Builder $c) => $c->whereIn('company_id', $companyIds)->where('status', HolidayCalendar::ACTIVE)),
            $today,
        ), $employees, $today);
    }

    /**
     * รายการเหตุการณ์ใกล้ถึงจากวันหยุดที่หาไว้แล้ว ใช้ร่วมกับหน้าแรกส่วนตัว (วันหยุดของตนเองและวันเกิดของคนในทีม · 28 ธ.ค. 2569)
     *
     * @param  array{date: string, date_label: string, name: string}|null  $holiday
     * @param  Collection<int, Employee>  $employees
     * @return list<array{type: string, title: string, date: string, date_label: string, in_days: int}>
     */
    public static function upcomingFrom(?array $holiday, Collection $employees, CarbonInterface $today): array
    {
        $events = [];
        if ($holiday !== null) {
            $events[] = [
                'type' => 'holiday', 'title' => $holiday['name'], 'date' => $holiday['date'], 'date_label' => $holiday['date_label'],
                'in_days' => (int) Carbon::parse($today->toDateString())->diffInDays(Carbon::parse($holiday['date'])),
            ];
        }

        foreach ($employees as $e) {
            $birth = $e->profile?->birth_date;
            if ($birth === null || $birth->month !== $today->month || $birth->day < $today->day) {
                continue;
            }
            $inDays = $birth->day - $today->day;
            $date = $today->copy()->addDays($inDays);
            $events[] = [
                'type' => 'birthday', 'title' => $e->labelName(), 'employee_id' => $e->id, 'date' => $date->toDateString(), 'date_label' => ThaiDate::short($date),
                'in_days' => $inDays,
            ];
        }

        return collect($events)->sortBy('in_days')->values()->all();
    }

    /** @return array{date: string, date_label: string, name: string}|null */
    public static function nextHoliday(\Closure $scope, CarbonInterface $today): ?array
    {
        /** @var Holiday|null $holiday */
        $holiday = Holiday::query()->tap($scope)
            ->whereDate('holiday_date', '>=', $today->toDateString())
            ->orderBy('holiday_date')->first();

        return $holiday === null ? null : [
            'date' => $holiday->holiday_date->toDateString(),
            'date_label' => ThaiDate::short(Carbon::parse($holiday->holiday_date)),
            'name' => $holiday->name,
        ];
    }

    /** @return array{company_id: int|null, company_name: string|null, team_id: int|null, team_name: string|null, position_name: string|null} */
    private static function orgFields(Employee $e): array
    {
        return [
            'company_id' => $e->org?->company_id,
            'company_name' => $e->org?->company?->name,
            'team_id' => $e->org?->team_id,
            'team_name' => $e->org?->team?->name,
            // คอลัมน์ "ตำแหน่ง · Role" ของตารางโควตาใน Dashboard (หน้าจอใหม่ 22 ธ.ค. 2569 · test-plan DP1)
            'position_name' => $e->org?->position?->name,
            // ทุกรายการรายคนของ Dashboard แสดงคำว่า "นักศึกษาฝึกงาน" กำกับชื่อ (ผู้ใช้สั่ง 22 ธ.ค. 2569)
            'is_intern' => $e->hasInternLabel(),
        ];
    }
}
