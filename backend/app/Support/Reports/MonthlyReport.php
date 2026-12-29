<?php

namespace App\Support\Reports;

use App\Models\ApprovalLog;
use App\Models\Asset;
use App\Models\AssetRequest;
use App\Models\Attendance;
use App\Models\AuditLog;
use App\Models\Company;
use App\Models\EarlyLeaveRequest;
use App\Models\Employee;
use App\Models\Employment;
use App\Models\Holiday;
use App\Models\HolidayCalendar;
use App\Models\LeaveRequest;
use App\Models\Probation;
use App\Models\ResignationRequest;
use App\Models\SystemSetting;
use App\Models\Team;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Support\Attendance\LateRule;
use App\Support\AuditTrail;
use App\Support\Dashboard\DashboardData;
use App\Support\Employees\InternshipPeriod;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * ข้อมูลรายงานรายเดือนของ 1 บริษัท (เลือกทีมได้) ครบทุกชุดข้อมูล หน้าจอเป็นผู้เลือกว่าจะแสดงชุดใด (Feature 13)
 * ผู้เรียกต้องตรวจสิทธิ์บริษัทและทีมก่อน (MonthlyReportController)
 * ห้ามส่งข้อมูลอ่อนไหว: เลขบัตร หนังสือเดินทาง ปีเกิด เหตุผลของคำขอและการยกเว้นสาย ใบรับรองแพทย์ IP และพิกัด (test-plan MR18)
 */
class MonthlyReport
{
    /** จำนวนเดือนของแนวโน้มย้อนหลังรวมเดือนของรายงาน (ขนาดการแสดงผล ไม่ใช่กติกาธุรกิจ) */
    private const TREND_MONTHS = 6;

    private readonly Carbon $from;

    private readonly Carbon $to;

    private readonly CarbonInterface $now;

    private readonly ?SystemSetting $setting;

    /** @var Collection<int, Employee> พนักงานทุกคนในขอบเขต รวมผู้ที่ลาออกแล้ว */
    private readonly Collection $employees;

    private readonly MonthlyAttendance $attendance;

    public function __construct(private readonly Company $company, private readonly ?Team $team, string $month, private readonly User $actor)
    {
        $this->now = now();
        $this->from = Carbon::parse($month.'-01')->startOfDay();
        $this->to = $this->from->copy()->endOfMonth()->startOfDay();
        $this->setting = SystemSetting::forCompany($company->id);
        $this->employees = Employee::query()
            ->whereHas('org', fn (Builder $o) => $o->where('company_id', $company->id)
                ->when($team !== null, fn (Builder $q) => $q->where('team_id', $team->id)))
            ->with(['profile', 'user.role', 'employment', 'periods', 'currentPeriod', 'org.company', 'org.position', 'org.team'])
            ->orderBy('employee_code')->get()->keyBy('id')->toBase();
        $this->attendance = new MonthlyAttendance($this->employees, $company->id, $this->setting,
            $this->from->copy()->subMonths(self::TREND_MONTHS - 1), $this->to, $this->now);
    }

    /** @return array<string, mixed> */
    public function toArray(): array
    {
        $current = $this->attendance->month($this->from);
        $previous = $this->attendance->month($this->from->copy()->subMonth());
        $people = $this->people($current);
        $pending = $this->pending();
        $monthOpen = $this->now->toDateString() <= $this->to->toDateString();
        $holidays = $this->holidays();
        $leaves = $this->leaves();

        return [
            'month' => $this->from->format('Y-m'),
            'from' => $this->from->toDateString(),
            'to' => $this->to->toDateString(),
            'evaluated_to' => $this->attendance->evaluatedTo($this->from),
            // มีคำขอค้างหรือยังไม่สิ้นเดือน ออกรายงานได้แต่เป็นฉบับร่าง (ผู้ใช้กำหนด 28 ธ.ค. 2569 แทนการห้ามออก)
            'is_draft' => $pending['total'] > 0 || $monthOpen,
            'draft_reasons' => ['pending' => $pending, 'month_open' => $monthOpen],
            'company' => ['id' => $this->company->id, 'name' => $this->company->name],
            'team' => $this->team !== null ? ['id' => $this->team->id, 'name' => $this->team->name] : null,
            'generated_at' => $this->now->toIso8601String(),
            'generated_by' => self::nameOf($this->actor),
            'issue' => null,
            'working_days' => $this->workingDays($holidays),
            'late_count_limit' => $this->setting?->late_count_limit,
            'performance_rules' => PerformanceScore::rules($this->setting),
            'summary' => [
                'employees' => count($current),
                'previous_employees' => count($previous),
                'totals' => MonthlyAttendance::totals($current),
                'previous' => MonthlyAttendance::judged($previous) ? MonthlyAttendance::totals($previous) : null,
            ],
            'trend' => $this->trend(),
            'teams' => $this->teams($people),
            'people' => $people,
            'late_absent' => $this->lateAbsent($people),
            'exemptions' => $this->exemptions(),
            'leaves' => $leaves['rows'],
            'leave_types' => $leaves['types'],
            'quotas' => $this->quotas(array_keys($current)),
            'approvals' => $this->approvals(),
            'corrections' => $this->correctionRows(),
            'early_leaves' => $this->earlyLeaveRows(),
            'staff' => $this->staff(),
            'probation' => $this->probation(),
            'holidays' => $holidays,
            'birthdays' => $this->birthdays(array_keys($current)),
            'assets' => $this->assets(),
            'warranty' => $this->warranty(),
            'asset_requests' => $this->assetRequestRows(),
        ];
    }

    private static function nameOf(User $user): string
    {
        return $user->employee?->displayName() ?: $user->email;
    }

    /** @return array{id: int, code: string, name: string, team: string|null, is_intern: bool} */
    private function ref(int $employeeId): array
    {
        $e = $this->employees->get($employeeId);

        return ['id' => $e->id, 'code' => $e->employee_code, 'name' => $e->displayName(), 'team' => $e->org?->team?->name, 'is_intern' => $e->hasInternLabel()];
    }

    /** @return list<int> */
    private function ids(): array
    {
        return $this->employees->keys()->all();
    }

    /**
     * เรียงตามวันที่ แล้วรหัสพนักงาน
     *
     * @param  iterable<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    private static function byDate(iterable $rows, string $key = 'date'): array
    {
        return collect($rows)->sortBy([[$key, 'asc'], ['employee.code', 'asc']])->values()->all();
    }

    // ---------- เวลาทำงานและ Performance ----------

    /**
     * @param  array<int, array<string, mixed>>  $current
     * @return list<array<string, mixed>>
     */
    private function people(array $current): array
    {
        $lates = $this->yearLates();
        $limit = $this->setting?->late_count_limit ?? 0;
        $months = $this->trendMonths();

        return collect($current)->map(function (array $person, int $id) use ($lates, $limit, $months) {
            $history = array_map(fn (Carbon $m) => [
                'month' => $m->format('Y-m'), 'score' => $this->attendance->month($m)[$id]['score'] ?? null,
            ], $months);
            [$before, $total] = $lates[$id] ?? [0, 0];

            return [
                ...$this->ref($id),
                ...$person,
                'late_ytd' => $total,
                // จำนวนครั้งที่ครบเกณฑ์สายในเดือนนี้ (ยอดสะสมทั้งปีไม่ถูกหักเมื่อแปลง)
                'late_converted' => LateRule::yearSummary($total, $limit)['converted_absences'] - LateRule::yearSummary($before, $limit)['converted_absences'],
                'previous_score' => $history[count($history) - 2]['score'],
                'score_history' => $history,
                'days' => (object) $person['days'],
            ];
        })->values()->all();
    }

    /**
     * สายที่ไม่ได้รับการยกเว้นตั้งแต่ต้นปีปฏิทิน · [ก่อนเดือนของรายงาน, ถึงสิ้นเดือนของรายงาน]
     *
     * @return array<int, array{0: int, 1: int}>
     */
    private function yearLates(): array
    {
        return Attendance::whereIn('employee_id', $this->ids())->where('status', Attendance::LATE)
            ->whereDate('work_date', '>=', $this->from->copy()->startOfYear()->toDateString())
            ->whereDate('work_date', '<=', $this->to->toDateString())
            ->get(['employee_id', 'work_date', 'exception_note'])
            ->reject(fn (Attendance $a) => $a->isExempt())
            ->groupBy('employee_id')
            ->map(fn (Collection $rows) => [$rows->filter(fn (Attendance $a) => $a->work_date->lt($this->from))->count(), $rows->count()])
            ->all();
    }

    /** @return list<Carbon> เก่าสุดก่อน เดือนของรายงานอยู่ท้าย */
    private function trendMonths(): array
    {
        return array_map(fn (int $back) => $this->from->copy()->subMonths($back), range(self::TREND_MONTHS - 1, 0));
    }

    /** @return list<array<string, mixed>> */
    private function trend(): array
    {
        return array_map(function (Carbon $month) {
            $people = $this->attendance->month($month);

            return [
                'month' => $month->format('Y-m'),
                'judged' => MonthlyAttendance::judged($people),
                ...MonthlyAttendance::totals($people),
                'score' => PerformanceScore::average(array_column($people, 'score')),
            ];
        }, $this->trendMonths());
    }

    /**
     * @param  list<array<string, mixed>>  $people
     * @return list<array<string, mixed>>
     */
    private function teams(array $people): array
    {
        return collect($people)->groupBy(fn (array $p) => $this->employees->get($p['id'])->org?->team_id ?? 0)
            ->map(fn (Collection $members, int $teamId) => [
                'id' => $teamId ?: null,
                'name' => $members->first()['team'],
                'employees' => $members->count(),
                'totals' => MonthlyAttendance::totals($members),
                'score' => PerformanceScore::average($members->pluck('score')),
            ])
            ->sortBy([fn (array $a, array $b) => ($a['id'] === null) <=> ($b['id'] === null), ['name', 'asc']])
            ->values()->all();
    }

    /**
     * @param  list<array<string, mixed>>  $people
     * @return list<array<string, mixed>>
     */
    private function lateAbsent(array $people): array
    {
        $rows = [];
        foreach ($people as $person) {
            foreach ((array) $person['days'] as $date => $day) {
                if (in_array($day['code'], ['late', 'half', 'absent'], true)) {
                    $rows[] = ['date' => $date, 'employee' => $this->ref($person['id']), 'status' => $day['code'], 'check_in' => $day['check_in']];
                }
            }
        }

        return self::byDate($rows);
    }

    /** ผู้ยกเว้นสายอ่านจากประวัติระบบ (ATTENDANCE ไม่เก็บชื่อผู้ยกเว้น) · ไม่ส่งเหตุผล */
    private function exemptions(): array
    {
        $rows = $this->inMonth(Attendance::whereIn('employee_id', $this->ids()), 'work_date')
            ->whereIn('status', [Attendance::LATE, Attendance::ABSENT_HALF_MORNING])
            ->whereNotNull('exception_note')->get()->filter(fn (Attendance $a) => $a->isExempt());
        $actors = AuditLog::where('target_table', 'ATTENDANCE')->where('action', AuditTrail::UPDATE)
            ->whereIn('target_id', $rows->pluck('id')->all())->orderBy('id')->get()
            ->filter(fn (AuditLog $log) => filled($log->new_values['exception_note'] ?? null))
            ->pluck('user_id', 'target_id');
        $users = User::with('employee.profile')->whereIn('id', $actors->filter()->unique()->values()->all())->get()->keyBy('id');

        return self::byDate($rows->toBase()->map(function (Attendance $a) use ($actors, $users) {
            $user = $users->get($actors->get($a->id));

            return [
                'date' => $a->work_date->toDateString(),
                'employee' => $this->ref($a->employee_id),
                'check_in' => $a->check_in?->format('H:i'),
                'exempted_by' => $user !== null ? self::nameOf($user) : null,
            ];
        }));
    }

    // ---------- การลา ----------

    /**
     * ใบลาที่อนุมัติแล้ว นับเฉพาะวันที่อยู่ในเดือนของรายงาน (ใบที่คร่อมเดือนแบ่งวันตามเดือน · test-plan MR5)
     * วันรับค่าจ้างของใบใช้ก่อนวันไม่รับค่าจ้างตามลำดับวันที่
     *
     * @return array{rows: list<array<string, mixed>>, types: list<array<string, mixed>>}
     */
    private function leaves(): array
    {
        $rows = [];
        $types = [];
        foreach ($this->attendance->leaves as $leave) {
            $employee = $this->employees->get($leave->employee_id);
            $dates = $this->attendance->leaveDates($leave, $employee, $this->from, $this->to);
            if ($dates === []) {
                continue;
            }
            $fraction = MonthlyAttendance::fraction($leave);
            $days = round(count($dates) * $fraction, 3);
            $before = $leave->start_date->lt($this->from)
                ? count($this->attendance->leaveDates($leave, $employee, $leave->start_date, $this->from->copy()->subDay())) * $fraction : 0.0;
            $paid = $leave->paid_days === null ? $days : max(0.0, min($days, $leave->paid_days - $before));

            $rows[] = [
                'employee' => $this->ref($leave->employee_id),
                'type' => $leave->leaveType?->name,
                'type_en' => $leave->leaveType?->name_en,
                'start' => $leave->start_date->max($this->from)->toDateString(),
                'end' => $leave->end_date->min($this->to)->toDateString(),
                'period' => $leave->period,
                'days' => $days,
            ];
            $types[$leave->leave_type_id] ??= ['name' => $leave->leaveType?->name, 'name_en' => $leave->leaveType?->name_en, 'employees' => [], 'paid_days' => 0.0, 'unpaid_days' => 0.0];
            $types[$leave->leave_type_id]['employees'][$leave->employee_id] = true;
            $types[$leave->leave_type_id]['paid_days'] += $paid;
            $types[$leave->leave_type_id]['unpaid_days'] += $days - $paid;
        }
        ksort($types);

        return [
            'rows' => self::byDate($rows, 'start'),
            'types' => array_values(array_map(fn (array $t) => [
                ...$t, 'employees' => count($t['employees']), 'paid_days' => round($t['paid_days'], 3), 'unpaid_days' => round($t['unpaid_days'], 3),
            ], $types)),
        ];
    }

    /**
     * โควตาของปีเดียวกับเดือนรายงาน เป็นยอดปัจจุบันจาก Feature 6 (ไม่ใช่ยอด ณ สิ้นเดือน) · ไม่มีสิทธิ์ = null
     *
     * @param  list<int>  $ids
     * @return list<array<string, mixed>>
     */
    private function quotas(array $ids): array
    {
        $rows = collect(DashboardData::leaveQuotas($this->employees->only($ids)->values(), $this->from->year))->keyBy('employee_id');
        $cell = fn (?array $q) => $q === null || $q['entitled'] <= 0 ? null : ['remaining' => $q['remaining'], 'total' => $q['entitled']];

        return array_map(function (int $id) use ($rows, $cell) {
            $row = $rows->get($id);

            return [
                'employee' => $this->ref($id),
                'personal' => $cell($row['personal'] ?? null),
                'annual' => $cell($row['annual'] ?? null),
                'sick_used' => round(($row['sick']['used'] ?? 0) + ($row['sick']['unpaid_used'] ?? 0), 3),
            ];
        }, $ids);
    }

    // ---------- คำขอและการอนุมัติ ----------

    private function inMonth(Builder $query, string $column): Builder
    {
        return $query->whereDate($column, '>=', $this->from->toDateString())->whereDate($column, '<=', $this->to->toDateString());
    }

    private function leaveRequests(): Builder
    {
        return LeaveRequest::whereIn('employee_id', $this->ids())->where('status', '!=', LeaveRequest::CANCELLED)
            ->whereDate('start_date', '<=', $this->to->toDateString())->whereDate('end_date', '>=', $this->from->toDateString());
    }

    private function corrections(): Builder
    {
        return TimeCorrection::whereHas('attendance', fn (Builder $a) => $this->inMonth($a->whereIn('employee_id', $this->ids()), 'work_date'));
    }

    private function earlyLeaves(): Builder
    {
        return $this->inMonth(EarlyLeaveRequest::whereIn('employee_id', $this->ids()), 'work_date');
    }

    private function assetRequests(): Builder
    {
        return $this->inMonth(AssetRequest::whereIn('employee_id', $this->ids())->where('status', '!=', AssetRequest::CANCELLED), 'created_at');
    }

    /**
     * คำขอที่ยังเปิดอยู่ของเดือน เกณฑ์เดียวกับ ApprovalController::gate แต่ตามขอบเขตของรายงาน (รวมตัวกรองทีม)
     *
     * @return array{leave: int, time_correction: int, early_leave: int, total: int}
     */
    private function pending(): array
    {
        $counts = [
            'leave' => $this->leaveRequests()->whereIn('status', [LeaveRequest::PENDING, LeaveRequest::NEED_REASON])->count(),
            'time_correction' => $this->corrections()->whereIn('status', TimeCorrection::OPEN_STATUSES)->count(),
            'early_leave' => $this->earlyLeaves()->where('status', EarlyLeaveRequest::PENDING)->count(),
        ];

        return [...$counts, 'total' => array_sum($counts)];
    }

    /** @return list<array<string, mixed>> */
    private function approvals(): array
    {
        $rows = [];
        foreach ([
            ApprovalLog::TYPE_LEAVE => $this->leaveRequests(),
            ApprovalLog::TYPE_TIME_CORRECTION => $this->corrections(),
            ApprovalLog::TYPE_EARLY_LEAVE => $this->earlyLeaves(),
            ApprovalLog::TYPE_ASSET => $this->assetRequests(),
            ApprovalLog::TYPE_RESIGNATION => $this->inMonth(ResignationRequest::whereIn('employee_id', $this->ids()), 'created_at'),
        ] as $type => $query) {
            $requests = $query->get(['id', 'status', 'created_at']);
            $decided = $requests->whereIn('status', ['approved', 'rejected']);
            $decidedAt = ApprovalLog::where('request_type', $type)->whereIn('request_id', $decided->pluck('id')->all())
                ->whereIn('action', [ApprovalLog::APPROVE, ApprovalLog::REJECT])
                ->selectRaw('request_id, MAX(acted_at) as decided_at')->groupBy('request_id')->pluck('decided_at', 'request_id');
            $days = $decided->toBase()->filter(fn (Model $r) => $decidedAt->has($r->id) && $r->created_at !== null)
                ->map(fn (Model $r) => max(0, $r->created_at->diffInSeconds(Carbon::parse($decidedAt[$r->id]), false)) / 86400);

            $rows[] = [
                'type' => $type,
                'submitted' => $requests->count(),
                'approved' => $requests->where('status', 'approved')->count(),
                'rejected' => $requests->where('status', 'rejected')->count(),
                'pending' => $requests->count() - $decided->count(),
                'avg_decision_days' => $days->isEmpty() ? null : round($days->avg(), 1),
            ];
        }

        return $rows;
    }

    /**
     * การอนุมัติเขียนเวลาใหม่ทับ ATTENDANCE โดยไม่เก็บเวลาเดิม ช่องที่ขอแก้ของคำขอที่อนุมัติแล้วจึงไม่ทราบเวลาเดิม
     * ส่ง null พร้อม old_in_unknown / old_out_unknown ให้หน้าจอไม่แสดงว่า "ไม่มี"
     */
    private function correctionRows(): array
    {
        return self::byDate($this->corrections()->with('attendance')->get()->toBase()->map(function (TimeCorrection $c) {
            $attendance = $c->attendance;
            $applied = $c->status === TimeCorrection::APPROVED;
            $inUnknown = $applied && $c->new_check_in !== null;
            $outUnknown = $applied && $c->new_check_out !== null;

            return [
                'employee' => $this->ref($attendance->employee_id),
                'date' => $attendance->work_date->toDateString(),
                'old_in' => $inUnknown ? null : $attendance->check_in?->format('H:i'),
                'old_out' => $outUnknown ? null : $attendance->check_out?->format('H:i'),
                'old_in_unknown' => $inUnknown,
                'old_out_unknown' => $outUnknown,
                'new_in' => ($c->new_check_in ?? $attendance->check_in)?->format('H:i'),
                'new_out' => ($c->new_check_out ?? $attendance->check_out)?->format('H:i'),
                'status' => $c->status,
            ];
        }));
    }

    private function earlyLeaveRows(): array
    {
        return self::byDate($this->earlyLeaves()->get()->toBase()->map(fn (EarlyLeaveRequest $r) => [
            'employee' => $this->ref($r->employee_id),
            'date' => $r->work_date->toDateString(),
            'leave_time' => substr((string) $r->leave_time, 0, 5),
            'status' => $r->status,
        ]));
    }

    // ---------- บุคลากร ----------

    /** สิ้นเดือน = ต้นเดือน + เข้าใหม่ − ลาออก (ผู้ที่วันสุดท้ายอยู่ในเดือนนับเป็นลาออกของเดือนนั้น) */
    private function staff(): array
    {
        [$from, $to] = [$this->from->toDateString(), $this->to->toDateString()];
        $changes = [];
        $opening = 0;
        foreach ($this->employees as $e) {
            if ($e->periods->isEmpty()) {
                $opening += (int) ($e->status === Employee::STATUS_ACTIVE);

                continue;
            }
            foreach ($e->periods as $period) {
                $start = $period->start_date->toDateString();
                $end = $period->end_date?->toDateString();
                $opening += (int) ($start < $from && ($end === null || $end >= $from));
                if ($start >= $from && $start <= $to) {
                    $changes[] = ['employee' => $this->ref($e->id), 'kind' => 'joined', 'date' => $start];
                }
                if ($end !== null && $end >= $from && $end <= $to) {
                    $changes[] = ['employee' => $this->ref($e->id), 'kind' => 'resigned', 'date' => $end];
                }
            }
        }
        $joined = count(array_filter($changes, fn (array $c) => $c['kind'] === 'joined'));
        $resigned = count($changes) - $joined;

        return ['opening' => $opening, 'joined' => $joined, 'resigned' => $resigned, 'closing' => $opening + $joined - $resigned, 'changes' => self::byDate($changes)];
    }

    /** ทดลองงานและฝึกงานที่คาบเกี่ยวเดือน รวมทดลองงานที่เลยกำหนดแต่ยังไม่บันทึกผล */
    private function probation(): array
    {
        [$from, $to] = [$this->from->toDateString(), $this->to->toDateString()];
        $rows = Probation::whereIn('employee_id', $this->ids())->whereDate('start_date', '<=', $to)
            ->where(fn (Builder $q) => $q->whereDate('end_date', '>=', $from)->orWhere('status', Probation::STATUS_IN))->get()->toBase()
            ->map(fn (Probation $p) => [
                'employee' => $this->ref($p->employee_id), 'kind' => 'probation', 'due_date' => $p->end_date->toDateString(), 'status' => $p->status,
            ])->all();

        foreach ($this->employees as $e) {
            if ($e->employment?->employee_type !== Employment::INTERN || ! MonthlyAttendance::employedBetween($e, $from, $to)) {
                continue;
            }
            $end = InternshipPeriod::effectiveEnd($e->employment->internship_end_date, $e->employment->internship_start_date ?? $e->org?->start_date,
                $this->setting?->internship_days, $e->employment->hasCustomInternshipEnd())?->toDateString();
            if ($end !== null && $end < $from) {
                continue;
            }
            $rows[] = ['employee' => $this->ref($e->id), 'kind' => 'internship', 'due_date' => $end,
                'status' => $end !== null && $end < $this->now->toDateString() ? 'completed' : 'in_internship'];
        }

        // ยังไม่ทราบวันครบกำหนดอยู่ท้าย
        return collect($rows)->sortBy([fn (array $a, array $b) => ($a['due_date'] === null) <=> ($b['due_date'] === null), ['due_date', 'asc'], ['employee.code', 'asc']])->values()->all();
    }

    /**
     * วันหยุดจากชุดปฏิทินที่บริษัทใช้งาน (ชื่อเดียวกันทุกปี เหมือน Holiday::scopeOfCalendarSeries)
     * ดูเฉพาะฉบับ active ไม่ได้ เพราะขึ้นปีใหม่แล้วปฏิทินปีก่อนเป็น archived วันหยุดของเดือนปีก่อนจะหายจากรายงาน (test-plan MR21)
     *
     * @return list<array{date: string, name: string, name_en: null}>
     */
    private function holidays(): array
    {
        $names = HolidayCalendar::where('company_id', $this->company->id)->where('status', HolidayCalendar::ACTIVE)->pluck('name')->unique()->all();

        return $this->inMonth(Holiday::query(), 'holiday_date')
            ->whereHas('calendar', fn (Builder $c) => $c->where('company_id', $this->company->id)->whereIn('name', $names))
            ->orderBy('holiday_date')->get()->toBase()
            ->unique(fn (Holiday $h) => $h->holiday_date->toDateString().'|'.$h->name)
            ->map(fn (Holiday $h) => ['date' => $h->holiday_date->toDateString(), 'name' => $h->name, 'name_en' => null])
            ->values()->all();
    }

    /** @param  list<array{date: string}>  $holidays */
    private function workingDays(array $holidays): int
    {
        $off = array_flip(array_column($holidays, 'date'));
        $count = 0;
        for ($day = $this->from->copy(); $day->lte($this->to); $day->addDay()) {
            $count += (int) (! $day->isWeekend() && ! isset($off[$day->toDateString()]));
        }

        return $count;
    }

    /**
     * ส่งเฉพาะวันและเดือน ไม่ส่งปีเกิด
     *
     * @param  list<int>  $ids
     */
    private function birthdays(array $ids): array
    {
        return $this->employees->only($ids)
            ->filter(fn (Employee $e) => $e->profile?->birth_date?->month === $this->from->month)
            ->map(fn (Employee $e) => ['day' => $e->profile->birth_date->day, 'month' => $this->from->month, 'employee' => $this->ref($e->id)])
            ->sortBy([['day', 'asc'], ['employee.code', 'asc']])->values()->all();
    }

    // ---------- ทรัพย์สิน (สถานะปัจจุบัน ระบบไม่เก็บสถานะย้อนหลัง) ----------

    /** เลือกทีม = เฉพาะชิ้นที่คนในทีมถือครอง · ไม่นับทรัพย์สินที่จำหน่ายแล้ว */
    private function assetQuery(): Builder
    {
        return Asset::where('company_id', $this->company->id)->where('status', '!=', Asset::RETIRED)
            ->when($this->team !== null, fn (Builder $q) => $q->whereIn('holder_id', $this->ids()));
    }

    private function assets(): array
    {
        $assets = $this->assetQuery()->get(['id', 'status', 'holder_id'])->toBase();

        return [
            'total' => $assets->count(),
            'in_use' => $assets->where('status', Asset::IN_USE)->count(),
            'available' => $assets->where('status', Asset::AVAILABLE)->count(),
            'repair' => $assets->where('status', Asset::REPAIR)->count(),
            'by_team' => $assets->filter(fn (Asset $a) => $a->holder_id !== null && $this->employees->has($a->holder_id))
                ->groupBy(fn (Asset $a) => $this->employees->get($a->holder_id)->org?->team_id ?? 0)
                ->map(fn (Collection $held, int $teamId) => [
                    'id' => $teamId ?: null,
                    'name' => $this->employees->get($held->first()->holder_id)->org?->team?->name,
                    'count' => $held->count(),
                ])->sortBy([['count', 'desc'], ['name', 'asc']])->values()->all(),
        ];
    }

    /** ประกันหมดภายใน Asset::WARRANTY_SOON_DAYS วันนับจากสิ้นเดือนของรายงาน หรือวันนี้ถ้ายังไม่สิ้นเดือน */
    private function warranty(): array
    {
        $ref = $this->now->copy()->startOfDay()->min($this->to);

        return $this->assetQuery()
            ->whereDate('warranty_end', '>=', $ref->toDateString())
            ->whereDate('warranty_end', '<=', $ref->copy()->addDays(Asset::WARRANTY_SOON_DAYS)->toDateString())
            ->orderBy('warranty_end')->orderBy('asset_code')->get()->toBase()
            ->map(fn (Asset $a) => ['name' => $a->name, 'code' => $a->asset_code, 'warranty_end' => $a->warranty_end->toDateString()])->all();
    }

    private function assetRequestRows(): array
    {
        return self::byDate($this->assetRequests()->with('asset')->get()->toBase()->map(fn (AssetRequest $r) => [
            'employee' => $this->ref($r->employee_id),
            'type' => $r->apiType(),
            'asset' => $r->asset?->name,
            'date' => $r->created_at->toDateString(),
            'status' => $r->status,
        ]));
    }
}
