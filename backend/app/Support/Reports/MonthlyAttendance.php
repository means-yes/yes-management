<?php

namespace App\Support\Reports;

use App\Models\Attendance;
use App\Models\AttendancePurgeRange;
use App\Models\Employee;
use App\Models\LeaveRequest;
use App\Models\SystemSetting;
use App\Support\Attendance\LateRule;
use App\Support\Leave\LeaveService;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * ผลการเข้างานรายคนรายเดือนของรายงาน (Feature 13) · โหลดข้อมูลทั้งช่วงครั้งเดียว แล้วจัดสถานะรายวันในหน่วยความจำ
 * เกณฑ์รายวันเหมือน AttendanceController::absentRows / leaveRows (test-plan MR6 ตรวจว่าวันขาดงานตรงกัน)
 * วันลานับผ่าน LeaveService::chargedDates เท่านั้น จึงตรงกับการหักโควตาเสมอ
 */
class MonthlyAttendance
{
    public const TOTALS = ['ok' => 0, 'late' => 0, 'half' => 0, 'absent' => 0, 'leave' => 0, 'early' => 0];

    /** @var array<string, Attendance> key = employee_id|Y-m-d */
    private array $records = [];

    /** @var array<string, list<array{fraction: float, name: string|null, name_en: string|null}>> key = employee_id|Y-m-d */
    private array $leaveDays = [];

    /** @var array<int, array<string, true>> วันหยุดต่อปฏิทิน (0 = ไม่มีปฏิทิน) */
    private array $holidays = [];

    /** @var Collection<int, AttendancePurgeRange> */
    private Collection $purges;

    /** @var Collection<int, LeaveRequest> ใบลาที่อนุมัติแล้วคาบเกี่ยวช่วงที่โหลด */
    public readonly Collection $leaves;

    /** @var array<string, array<int, array<string, mixed>>> ผลที่คำนวณแล้วต่อเดือน */
    private array $months = [];

    private ?string $firstRecord;

    /** @param  Collection<int, Employee>  $employees  พนักงานในขอบเขตรายงาน โหลด org, employment, periods มาแล้ว */
    public function __construct(
        private readonly Collection $employees,
        private readonly int $companyId,
        private readonly ?SystemSetting $setting,
        private readonly CarbonInterface $start,
        private readonly CarbonInterface $end,
        private readonly CarbonInterface $now,
    ) {
        $ids = $employees->pluck('id')->all();
        [$from, $to] = [$start->toDateString(), $end->toDateString()];

        foreach (Attendance::whereIn('employee_id', $ids)
            ->where(fn (Builder $w) => $w->whereNotNull('check_in')->orWhereNotNull('check_out'))
            ->whereDate('work_date', '>=', $from)->whereDate('work_date', '<=', $to)->get() as $row) {
            $this->records[$row->employee_id.'|'.$row->work_date->format('Y-m-d')] = $row;
        }

        // วันก่อนบริษัทเริ่มลงเวลาในระบบไม่ตัดสิน มิฉะนั้นทุกคนจะเป็นขาดงานทั้งเดือน (test-plan MR7)
        $first = Attendance::whereNotNull('check_in')
            ->whereHas('employee.org', fn (Builder $o) => $o->where('company_id', $companyId))->min('work_date');
        $this->firstRecord = $first !== null ? substr((string) $first, 0, 10) : null;

        $this->purges = AttendancePurgeRange::whereDate('date_to', '>=', $from)
            ->where(fn (Builder $w) => $w->whereNull('date_from')->orWhereDate('date_from', '<=', $to))->get();

        $this->leaves = LeaveRequest::with('leaveType')->whereIn('employee_id', $ids)->where('status', LeaveRequest::APPROVED)
            ->whereDate('start_date', '<=', $to)->whereDate('end_date', '>=', $from)
            ->orderBy('start_date')->orderBy('id')->get();
        $byId = $employees->keyBy('id');
        foreach ($this->leaves as $leave) {
            foreach ($this->leaveDates($leave, $byId->get($leave->employee_id), $start, $end) as $date) {
                $this->leaveDays[$leave->employee_id.'|'.$date][] = [
                    'fraction' => self::fraction($leave), 'name' => $leave->leaveType?->name, 'name_en' => $leave->leaveType?->name_en,
                ];
            }
        }
    }

    /** ส่วนของวันที่ใบลาใช้ต่อ 1 วัน: เต็มวัน 1 · ครึ่งวัน 0.5 · รายชั่วโมงตามที่หักโควตา */
    public static function fraction(LeaveRequest $leave): float
    {
        return match ($leave->period) {
            'full' => 1.0,
            'hourly' => LeaveService::daysOf($leave),
            default => 0.5,
        };
    }

    /** @return list<string> วันที่นับเป็นวันลาของใบนี้ในช่วงที่ระบุ */
    public function leaveDates(LeaveRequest $leave, Employee $employee, CarbonInterface $from, CarbonInterface $to): array
    {
        // ใบที่เกินช่วงที่โหลดใช้วันหยุดของช่วงเต็มของใบเอง (ใบที่คร่อมเดือน)
        $holidays = $leave->start_date->gte($this->start) && $leave->end_date->lte($this->end)
            ? $this->holidaysOf($employee)
            : LeaveService::holidays($employee, $leave->start_date, $leave->end_date);

        return LeaveService::chargedDates($leave, $holidays, $from, $to);
    }

    /** @return array<string, true> */
    private function holidaysOf(Employee $employee): array
    {
        return $this->holidays[$employee->employment?->calendar_id ?? 0] ??= LeaveService::holidays($employee, $this->start, $this->end);
    }

    /** วันสุดท้ายที่ตัดสินได้: วันนี้นับเมื่อพ้นเวลาเลิกงาน เกณฑ์เดียวกับวันขาดงานในหน้าลงเวลา */
    public function evaluatedTo(CarbonInterface $month): ?string
    {
        $todayCounts = $this->setting !== null && ! LateRule::beforeOpen($this->now, $this->setting->work_end);
        $last = min($month->copy()->endOfMonth()->toDateString(), ($todayCounts ? $this->now : $this->now->copy()->subDay())->toDateString());

        return $last < $month->toDateString() ? null : $last;
    }

    /** มีรอบการจ้างคาบเกี่ยวช่วงวันที่ · ผู้ไม่มีรอบการจ้างนับเมื่อสถานะยังทำงานอยู่ เหมือน Dashboard */
    public static function employedBetween(Employee $employee, string $from, string $to): bool
    {
        return $employee->periods->isEmpty()
            ? $employee->status === Employee::STATUS_ACTIVE
            : $employee->periods->contains(fn ($p) => $p->start_date->format('Y-m-d') <= $to && ($p->end_date === null || $p->end_date->format('Y-m-d') >= $from));
    }

    /**
     * ผลของทุกคนที่อยู่ในรอบการจ้างของเดือน
     *
     * @return array<int, array<string, mixed>> key = employee_id
     */
    public function month(CarbonInterface $month): array
    {
        return $this->months[$month->format('Y-m')] ??= $this->employees
            ->filter(fn (Employee $e) => self::employedBetween($e, $month->toDateString(), $month->copy()->endOfMonth()->toDateString()))
            ->mapWithKeys(fn (Employee $e) => [$e->id => $this->person($e, $month)])->all();
    }

    /** @return array<string, mixed> */
    private function person(Employee $employee, CarbonInterface $month): array
    {
        $holidays = $this->holidaysOf($employee);
        $evaluatedTo = $this->evaluatedTo($month) ?? '';
        $today = $this->now->toDateString();
        $mustAttend = $employee->org?->requiresAttendance() ?? true;
        // leave = วันลาทั้งหมดที่หักโควตา · leave_workdays = เฉพาะที่ตรงวันทำงาน ใช้คิดวันที่ต้องมาทำงานและคะแนน
        $sum = [...self::TOTALS, 'workdays' => 0.0, 'came' => 0, 'missing' => 0, 'leave_workdays' => 0.0];
        $byType = $days = $in = $out = [];
        $seconds = 0;

        $last = $month->copy()->endOfMonth()->toDateString();
        for ($day = Carbon::parse($month->toDateString()); $day->toDateString() <= $last; $day->addDay()) {
            $iso = $day->toDateString();
            $key = $employee->id.'|'.$iso;
            $leaves = $this->leaveDays[$key] ?? [];
            // วันหยุดมีผลเฉพาะเมื่อนับเป็นวันลา (ใบลาคร่อมเสาร์-อาทิตย์ หรือลาคลอด)
            $isDayOff = $day->isWeekend() || isset($holidays[$iso]);
            if ($isDayOff && $leaves === []) {
                continue;
            }
            $record = $this->records[$key] ?? null;
            $fraction = min(1.0, array_sum(array_column($leaves, 'fraction')));
            $isJudged = $iso <= $evaluatedTo;
            $view = ['code' => 'none', 'early' => false, 'leave_type' => null, 'check_in' => null, 'missing' => false];

            if (! self::employedBetween($employee, $iso, $iso) || $this->firstRecord === null || $iso < $this->firstRecord
                || (! $mustAttend && $record?->check_in === null) || (! $isJudged && $fraction <= 0)) {
                $days[$iso] = $view;

                continue;
            }

            if ($fraction > 0) {
                $sum['leave'] += $fraction;
                $sum['leave_workdays'] += $isDayOff ? 0.0 : $fraction;
                $view['leave_type'] = $leaves[0]['name'];
                foreach ($leaves as $leave) {
                    $byType[$leave['name']] ??= ['name' => $leave['name'], 'name_en' => $leave['name_en'], 'days' => 0.0];
                    $byType[$leave['name']]['days'] += $leave['fraction'];
                }
            }

            if ($isDayOff) {
                $view['code'] = 'leave';
            } elseif ($fraction >= 1) {
                $sum['workdays']++;
                $view['code'] = 'leave';
            } elseif ($record !== null && $isJudged) {
                $status = $record->isExempt() ? Attendance::ON_TIME : $record->status;
                $view['code'] = match (true) {
                    $status === Attendance::LATE => 'late',
                    $status === Attendance::ABSENT_HALF_MORNING => 'half',
                    $fraction > 0 => 'leave',
                    default => 'ok',
                };
                $view['early'] = (bool) $record->is_early_leave;
                $view['check_in'] = $record->check_in?->format('H:i');
                $view['missing'] = $iso < $today && ($record->check_in === null || $record->check_out === null);
                $sum['workdays']++;
                $sum['came']++;
                $sum['late'] += (int) ($view['code'] === 'late');
                $sum['half'] += (int) ($view['code'] === 'half');
                $sum['early'] += (int) $view['early'];
                $sum['missing'] += (int) $view['missing'];
                if ($record->check_in !== null) {
                    $in[] = LateRule::seconds($record->check_in->format('H:i:s'));
                }
                if ($record->check_out !== null) {
                    $out[] = LateRule::seconds($record->check_out->format('H:i:s'));
                }
                if ($record->check_in !== null && $record->check_out !== null) {
                    $seconds += max(0, end($out) - end($in));
                }
            } elseif ($fraction > 0) {
                // ลาไม่เต็มวันและไม่มีการลงเวลา: ส่วนที่เหลือไม่นับขาดงาน เกณฑ์เดียวกับหน้าลงเวลา
                $sum['workdays'] += $fraction;
                $view['code'] = 'leave';
            } elseif (! $this->purges->contains(fn (AttendancePurgeRange $p) => $p->covers($employee->id, $this->companyId, $iso))) {
                $sum['workdays']++;
                $sum['absent']++;
                $view['code'] = 'absent';
            }
            $days[$iso] = $view;
        }

        $sum['leave'] = round($sum['leave'], 3);
        $sum['workdays'] = round($sum['workdays'], 3);
        $sum['ok'] = max(0, round($sum['workdays'] - $sum['leave_workdays'] - $sum['late'] - $sum['half'] - $sum['absent'], 3));
        $rules = PerformanceScore::rules($this->setting);
        $result = $rules === null || ! $mustAttend ? null : PerformanceScore::compute(
            round($sum['workdays'] - $sum['leave_workdays'], 3), $sum['came'], $sum['late'], $sum['half'], $sum['absent'], $sum['missing'], $rules['weights'],
        );

        return [
            'must_attend' => $mustAttend,
            'workdays' => $sum['workdays'],
            'came' => $sum['came'],
            ...array_intersect_key($sum, self::TOTALS),
            'leave_by_type' => array_values(array_map(fn (array $t) => [...$t, 'days' => round($t['days'], 3)], $byType)),
            'avg_in' => self::averageTime($in),
            'avg_out' => self::averageTime($out),
            'hours' => $seconds > 0 ? round($seconds / 3600, 1) : null,
            'missing_punch' => $sum['missing'],
            'score' => $result['score'] ?? null,
            'points' => $result['points'] ?? null,
            'level' => $result === null ? null : PerformanceScore::level($result['score'], $rules['levels']),
            'days' => $days,
        ];
    }

    /** @param  list<int>  $seconds */
    private static function averageTime(array $seconds): ?string
    {
        if ($seconds === []) {
            return null;
        }
        $minutes = intdiv((int) round(array_sum($seconds) / count($seconds)), 60);

        return sprintf('%02d:%02d', intdiv($minutes, 60), $minutes % 60);
    }

    /**
     * ยอดรวมของกลุ่ม
     *
     * @param  iterable<array<string, mixed>>  $people
     * @return array<string, int|float>
     */
    public static function totals(iterable $people): array
    {
        $totals = self::TOTALS;
        foreach ($people as $person) {
            foreach ($totals as $key => $value) {
                $totals[$key] = round($value + $person[$key], 3);
            }
        }

        return $totals;
    }

    /** เดือนที่มีวันตัดสินได้อย่างน้อย 1 วัน */
    public static function judged(iterable $people): bool
    {
        foreach ($people as $person) {
            if ($person['workdays'] > 0) {
                return true;
            }
        }

        return false;
    }
}
