<?php

namespace App\Support\Holidays;

use App\Models\Employee;
use App\Models\Holiday;
use App\Models\HolidayCalendar;
use App\Models\LeaveRequest;
use App\Models\SystemSetting;
use App\Models\Team;
use App\Support\Leave\LeaveDays;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * ปฏิทินรวม (Feature 9 · ตกลง 14 ธ.ค. 2569)
 * - forEmployee (หน้าลงเวลา · ทุก role): วันหยุดตามปฏิทินของตนเอง (EMPLOYMENT.calendar_id) แหล่งเดียวกับที่ปิด check in
 *   (AttendanceRecorder::holidayOn) ไม่เห็นวันหยุดของคนอื่น ยกเว้นหัวหน้าทีม (TEAM.lead_employee_id) เห็นวันหยุดเพิ่มเติม
 *   ของสมาชิกในทีมที่ใช้ปฏิทินต่างจากตน พร้อมชื่อผู้ที่หยุด และวันลาของสมาชิกในทีม ไม่ส่งเหตุผลการลา (25 ธ.ค. 2569)
 * - forCompany (หน้าจัดการวันหยุด · SA, ADMIN, HR ตรวจที่ route): วันเกิดของพนักงานทั้งบริษัท ชื่อจริง ทีม และหัวหน้าทีม
 *   วันเกิดอ่านจาก EMPLOYEE_PROFILE.birth_date ที่ HR กรอกตอนเพิ่มหรือแก้ข้อมูลพนักงาน ส่งเฉพาะวันกับเดือนของปีที่แสดง ไม่ส่งปีเกิด
 *   และวันลาของพนักงานทั้งบริษัท (ใบที่รออนุมัติ ขอเหตุผลเพิ่ม และอนุมัติแล้ว) กระจายรายวันด้วย LeaveDays::chargeableDates
 *   ตรงกับวันที่ระบบหักลาจริง ไม่ส่งเหตุผลการลา
 * - เหตุการณ์ใกล้ถึงใช้ SYSTEM_SETTING.upcoming_alert_days ของบริษัท อ่านทุกครั้ง ไม่มี cache
 */
class CalendarEvents
{
    public const HOLIDAY = 'holiday';

    public const TEAM_HOLIDAY = 'team_holiday';

    public const BIRTHDAY = 'birthday';

    public const LEAVE = 'leave';

    /**
     * @return array{events: list<array<string, mixed>>, upcoming: list<array<string, mixed>>, upcoming_alert_days: int|null, is_team_lead: bool}
     */
    public static function forEmployee(?Employee $employee, int $year, int $month, CarbonInterface $today): array
    {
        $employee?->loadMissing(['org', 'employment']);
        $members = $employee === null ? collect() : self::teamMembersLedBy($employee);
        $collect = fn (Carbon $from, Carbon $to) => self::sortEvents(
            self::ownHolidays($employee, $from, $to)
                ->concat(self::teamHolidays($employee, $members, $from, $to))
                ->concat($members->isEmpty() ? [] : self::leaves(fn ($q) => $q->whereIn('employee_id', $members->modelKeys()), $from, $to))
        );

        $from = Carbon::create($year, $month, 1)->startOfDay();

        return [
            ...self::rangeAndUpcoming($collect, $from, $from->copy()->endOfMonth()->startOfDay(), $today, $employee?->org?->company_id),
            'is_team_lead' => $employee !== null && Team::where('lead_employee_id', $employee->id)->exists(),
        ];
    }

    /**
     * วันเกิดและวันลาทั้งบริษัทในช่วง $from–$to และเหตุการณ์ใกล้ถึง (รวมวันหยุดของปฏิทินที่เลือก ถ้าระบุ)
     *
     * @return array{events: list<array<string, mixed>>, upcoming: list<array<string, mixed>>, upcoming_alert_days: int|null}
     */
    public static function forCompany(int $companyId, ?HolidayCalendar $calendar, Carbon $from, Carbon $to, CarbonInterface $today): array
    {
        $people = Employee::query()
            ->where('status', Employee::STATUS_ACTIVE)
            ->whereHas('org', fn ($q) => $q->where('company_id', $companyId))
            ->with(['profile', 'user', 'org.team.lead.profile', 'org.team.lead.user'])
            ->get()
            ->filter(fn (Employee $e) => $e->profile?->birth_date !== null)
            ->values();

        $events = self::rangeAndUpcoming(
            fn (Carbon $start, Carbon $end) => self::sortEvents(
                self::birthdays($people, $start, $end)->concat(self::leaves(
                    fn ($q) => $q->whereHas('employee.org', fn ($org) => $org->where('company_id', $companyId)), $start, $end,
                ))
            ),
            $from, $to, $today, $companyId,
        );

        // วันหยุดใกล้ถึงของปฏิทินที่กำลังดู ให้แถบแจ้งเตือนของหน้าจัดการวันหยุดรวมวันหยุดด้วย
        if ($calendar !== null && $events['upcoming_alert_days'] !== null) {
            $start = Carbon::parse($today->toDateString());
            $holidays = self::holidaysOf($calendar->id, $start, $start->copy()->addDays($events['upcoming_alert_days']))
                ->map(fn (array $e) => $e + ['days_until' => (int) $start->diffInDays(Carbon::parse($e['date']))]);
            $events['upcoming'] = self::sortEvents($holidays->concat($events['upcoming']));
        }

        return $events;
    }

    /** ชื่อจริงภาษาไทย (ชื่อ นามสกุล ไม่มีคำนำหน้า) ต่อชื่อเล่นในวงเล็บ (22 ธ.ค. 2569 · test-plan NK1) · ยังไม่มีข้อมูลหน้า 1 ใช้ชื่อที่แสดงตามเดิม */
    public static function realName(Employee $employee): string
    {
        $name = trim(($employee->profile?->first_name_th ?? '').' '.($employee->profile?->last_name_th ?? ''));

        return $name !== '' ? Employee::withNickname($name, $employee->profile) : $employee->labelName();
    }

    /**
     * @param  \Closure(Carbon, Carbon): list<array<string, mixed>>  $collect
     * @return array{events: list<array<string, mixed>>, upcoming: list<array<string, mixed>>, upcoming_alert_days: int|null}
     */
    private static function rangeAndUpcoming(\Closure $collect, Carbon $from, Carbon $to, CarbonInterface $today, ?int $companyId): array
    {
        $alertDays = $companyId !== null ? SystemSetting::forCompany($companyId)?->upcoming_alert_days : null;
        $events = $collect($from, $to);

        $upcoming = [];
        if ($alertDays !== null) {
            $start = Carbon::parse($today->toDateString());
            $end = $start->copy()->addDays($alertDays);
            // ช่วงแจ้งเตือนอยู่ในช่วงที่ดึงแล้ว (เช่น ดูทั้งปี) ใช้ผลเดิม ไม่ query ซ้ำ · ทุกเหตุการณ์เป็นรายวัน ผลจึงเท่ากับดึงใหม่
            $items = $start->gte($from) && $end->lte($to)
                ? array_values(array_filter($events, fn (array $e) => $e['date'] >= $start->toDateString() && $e['date'] <= $end->toDateString()))
                : $collect($start, $end);
            $upcoming = array_map(
                fn (array $e) => $e + ['days_until' => (int) $start->diffInDays(Carbon::parse($e['date']))],
                $items,
            );
        }

        return [
            'events' => $events,
            'upcoming' => $upcoming,
            'upcoming_alert_days' => $alertDays,
        ];
    }

    /** @return Collection<int, array<string, mixed>> */
    private static function ownHolidays(?Employee $employee, Carbon $from, Carbon $to): Collection
    {
        $calendarId = $employee?->employment?->calendar_id;

        return $calendarId === null ? collect() : self::holidaysOf($calendarId, $from, $to);
    }

    /** @return Collection<int, array<string, mixed>> */
    private static function holidaysOf(int $calendarId, Carbon $from, Carbon $to): Collection
    {
        // holiday_date เป็นคอลัมน์ DATE จึงเทียบตรง ไม่ครอบด้วย DATE() เพื่อให้ใช้ index ได้
        return Holiday::query()
            ->where('calendar_id', $calendarId)
            ->whereBetween('holiday_date', [$from->toDateString(), $to->toDateString()])
            ->get()
            ->map(fn (Holiday $h) => [
                'date' => $h->holiday_date->toDateString(),
                'type' => self::HOLIDAY,
                'name' => $h->name,
                'holiday_type' => $h->type,
            ]);
    }

    /**
     * วันหยุดเพิ่มเติมของสมาชิกทีม: เฉพาะปฏิทินที่ต่างจากของหัวหน้า และวันที่หัวหน้าไม่ได้หยุดอยู่แล้ว
     *
     * @param  Collection<int, Employee>  $members
     * @return Collection<int, array<string, mixed>>
     */
    private static function teamHolidays(?Employee $lead, Collection $members, Carbon $from, Carbon $to): Collection
    {
        $ownCalendarId = $lead?->employment?->calendar_id;
        $ownDates = self::ownHolidays($lead, $from, $to)->pluck('date')->all();

        return $members
            ->filter(fn (Employee $e) => $e->employment?->calendar_id !== null && $e->employment->calendar_id !== $ownCalendarId)
            ->groupBy(fn (Employee $e) => $e->employment->calendar_id)
            ->flatMap(fn (Collection $group, int $calendarId) => self::holidaysOf($calendarId, $from, $to)
                ->reject(fn (array $h) => in_array($h['date'], $ownDates, true))
                ->map(fn (array $h) => [
                    ...$h,
                    'type' => self::TEAM_HOLIDAY,
                    'members' => $group->map(fn (Employee $e) => self::realName($e))->sort()->values()->all(),
                ]))
            ->values();
    }

    /** @return Collection<int, Employee> สมาชิกที่ยังทำงานอยู่ของทีมที่พนักงานคนนี้เป็นหัวหน้า (ไม่รวมตนเอง) */
    private static function teamMembersLedBy(Employee $lead): Collection
    {
        $teamIds = Team::where('lead_employee_id', $lead->id)->pluck('id')->all();
        if ($teamIds === []) {
            return collect();
        }

        return Employee::query()
            ->where('status', Employee::STATUS_ACTIVE)
            ->whereKeyNot($lead->id)
            ->whereHas('org', fn ($q) => $q->whereIn('team_id', $teamIds))
            ->with(['profile', 'user', 'employment'])
            ->get();
    }

    /**
     * @param  Collection<int, Employee>  $people
     * @return Collection<int, array<string, mixed>>
     */
    private static function birthdays(Collection $people, Carbon $from, Carbon $to): Collection
    {
        return $people->flatMap(function (Employee $e) use ($from, $to) {
            $team = $e->org?->team;
            $items = [];
            for ($year = $from->year; $year <= $to->year; $year++) {
                $date = self::birthdayIn($year, $e->profile->birth_date);
                if ($date->betweenIncluded($from, $to)) {
                    $items[] = [
                        'date' => $date->toDateString(),
                        'type' => self::BIRTHDAY,
                        'name' => self::realName($e),
                        'employee_id' => $e->id,
                        'team_name' => $team?->name,
                        'is_team_lead' => $team !== null && $team->lead_employee_id === $e->id,
                        'team_lead_name' => $team?->lead !== null ? self::realName($team->lead) : null,
                    ];
                }
            }

            return $items;
        });
    }

    /**
     * วันลาของพนักงานในขอบเขต $scope (ทั้งบริษัท หรือสมาชิกทีมของหัวหน้า) 1 รายการต่อ 1 วันลา · ใบที่ถูกปฏิเสธหรือยกเลิกไม่แสดง
     * วันที่แสดงคือวันที่ถูกนับเป็นวันลา (ไม่รวมเสาร์-อาทิตย์และวันหยุดในปฏิทินของพนักงาน ยกเว้นประเภทที่ counts_holidays)
     *
     * @param  \Closure(Builder<LeaveRequest>): mixed  $scope
     * @return Collection<int, array<string, mixed>>
     */
    private static function leaves(\Closure $scope, Carbon $from, Carbon $to): Collection
    {
        // start_date และ end_date เป็นคอลัมน์ DATE จึงเทียบตรง ไม่ครอบด้วย DATE() เพื่อให้ใช้ index ได้
        $leaves = LeaveRequest::query()
            ->whereIn('status', LeaveRequest::ACTIVE_STATUSES)
            ->where('start_date', '<=', $to->toDateString())
            ->where('end_date', '>=', $from->toDateString())
            ->where($scope)
            ->with(['leaveType', 'employee.profile', 'employee.user', 'employee.employment', 'employee.org.team.lead.profile', 'employee.org.team.lead.user'])
            ->get();

        // วันหยุดของทุกปฏิทินที่เกี่ยวข้องใน query เดียว แทนการ query ทีละใบลา (N+1) · ผลเท่ากับ LeaveService::holidays
        $calendarIds = $leaves->map(fn (LeaveRequest $l) => $l->employee->employment?->calendar_id)->filter()->unique()->values();
        $holidaysByCalendar = $calendarIds->isEmpty() ? collect() : Holiday::query()
            ->whereIn('calendar_id', $calendarIds)
            ->whereBetween('holiday_date', [$from->toDateString(), $to->toDateString()])
            ->get(['calendar_id', 'holiday_date'])
            ->groupBy('calendar_id')
            ->map(fn (Collection $rows) => $rows->mapWithKeys(fn (Holiday $h) => [$h->holiday_date->toDateString() => true])->all());

        return $leaves
            ->flatMap(function (LeaveRequest $leave) use ($from, $to, $holidaysByCalendar) {
                $employee = $leave->employee;
                $start = $leave->start_date->max($from);
                $end = $leave->end_date->min($to);
                $holidays = $holidaysByCalendar->get($employee->employment?->calendar_id, []);
                $dates = LeaveDays::chargeableDates($start, $end, $holidays, (bool) $leave->leaveType?->counts_holidays);
                $team = $employee->org?->team;
                // ข้อมูลเดียวกันทุกวันของใบ คำนวณครั้งเดียว
                $base = [
                    'type' => self::LEAVE,
                    'name' => self::realName($employee),
                    // ชื่อสั้นในช่องปฏิทิน · ไม่มีชื่อเล่นใช้ชื่อจริง
                    'nickname' => Employee::nicknameOf($employee->profile) ?: ($employee->profile?->first_name_th ?: self::realName($employee)),
                    'employee_id' => $employee->id,
                    'leave_request_id' => $leave->id,
                    'leave_type' => $leave->leaveType?->name,
                    'period' => $leave->period,
                    'start_time' => $leave->start_time !== null ? substr((string) $leave->start_time, 0, 5) : null,
                    'end_time' => $leave->end_time !== null ? substr((string) $leave->end_time, 0, 5) : null,
                    'status' => $leave->status,
                    'team_name' => $team?->name,
                    'is_team_lead' => $team !== null && $team->lead_employee_id === $employee->id,
                    'team_lead_name' => $team?->lead !== null ? self::realName($team->lead) : null,
                ];

                return array_map(fn (string $date) => ['date' => $date, ...$base], $dates);
            })
            ->values();
    }

    /** วันเกิดในปีที่ระบุ · เกิด 29 ก.พ. ในปีที่ไม่ใช่ปีอธิกสุรทินใช้ 28 ก.พ. */
    public static function birthdayIn(int $year, CarbonInterface $birth): Carbon
    {
        $first = Carbon::create($year, $birth->month, 1)->startOfDay();

        return $first->day(min($birth->day, $first->daysInMonth));
    }

    /**
     * เรียงตามวันที่ แล้ววันหยุดของตน → วันหยุดของทีม → วันเกิด → วันลา แล้วตามชื่อ
     *
     * @param  Collection<int, array<string, mixed>>  $events
     * @return list<array<string, mixed>>
     */
    private static function sortEvents(Collection $events): array
    {
        $order = [self::HOLIDAY => 0, self::TEAM_HOLIDAY => 1, self::BIRTHDAY => 2, self::LEAVE => 3];

        return $events
            ->sortBy(fn (array $e) => $e['date'].'|'.$order[$e['type']].'|'.$e['name'])
            ->values()->all();
    }
}
