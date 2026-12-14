<?php

namespace App\Support\Attendance;

use App\Exceptions\ApiException;
use App\Models\Attendance;
use App\Models\Employee;
use App\Models\Holiday;
use App\Models\OfficeLocation;
use App\Models\SystemSetting;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Support\AuditTrail;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * ขั้นตอนลงเวลา (Feature 4) · ทุกเวลาใช้ now() ของเซิร์ฟเวอร์ ไม่รับเวลาจากเครื่องพนักงาน (test-plan L9)
 * กติกาอ่านจาก SYSTEM_SETTING และ OFFICE_LOCATION ทุกครั้ง ไม่มี cache (test-plan C6, S1)
 * ทุกคนคิดสายจากเวลาเข้างานของบริษัท (SYSTEM_SETTING.work_start) ที่ Super admin ตั้ง ไม่ใช้ EMPLOYMENT.work_in_time (ตัดสินใจ 10 ธ.ค. 2569)
 */
class AttendanceRecorder
{
    /** @return array{setting: SystemSetting} */
    public static function rulesFor(Employee $employee): array
    {
        $setting = ($companyId = $employee->org?->company_id) !== null ? SystemSetting::forCompany($companyId) : null;
        if ($setting === null) {
            throw new ApiException(409, 'ATTENDANCE_RULES_MISSING', 'บริษัทของท่านยังไม่ได้ตั้งกติกาเวลางาน กรุณาติดต่อผู้ดูแลระบบ');
        }

        return ['setting' => $setting];
    }

    /**
     * สถานะสายของเวลาเข้างานตามกติกาปัจจุบันของบริษัท · วันหยุดไม่นับสาย (L8)
     * check in วันหยุดถูกปิดแล้ว (ensureNotHoliday) แต่ยังใช้กับคำขอแก้เวลาที่อนุมัติย้อนหลัง
     */
    public static function statusFor(Employee $employee, CarbonInterface $checkIn, SystemSetting $setting): string
    {
        return self::isHoliday($employee, $checkIn)
            ? Attendance::ON_TIME
            : LateRule::classify($checkIn, $setting->work_start, $setting->late_threshold);
    }

    /** วันหยุดตามปฏิทินของพนักงาน (test-plan L8) */
    public static function isHoliday(Employee $employee, CarbonInterface $date): bool
    {
        return self::holidayOn($employee, $date) !== null;
    }

    /** วันหยุดของวันนั้นตามปฏิทินที่ HR กำหนดให้พนักงาน (EMPLOYMENT.calendar_id) · ไม่มีปฏิทินถือว่าไม่ใช่วันหยุด */
    public static function holidayOn(Employee $employee, CarbonInterface $date): ?Holiday
    {
        $calendarId = $employee->employment?->calendar_id;

        return $calendarId === null
            ? null
            : Holiday::where('calendar_id', $calendarId)->whereDate('holiday_date', $date->toDateString())->first();
    }

    /** วันหยุดปิดระบบ check in และ check out การลงเวลาของวันหยุดไม่มีผลในระบบ (test-plan L8) */
    private static function ensureNotHoliday(Employee $employee, CarbonInterface $date): void
    {
        $holiday = self::holidayOn($employee, $date);
        if ($holiday !== null) {
            throw new ApiException(422, 'HOLIDAY_NO_ATTENDANCE',
                "วันนี้เป็นวันหยุด ({$holiday->name}) ระบบปิดการ check in และ check out เนื่องจากวันหยุดไม่มีผลในระบบลงเวลา");
        }
    }

    public static function checkIn(User $user, ?float $lat, ?float $lng, ?string $ip): Attendance
    {
        $employee = self::employeeOf($user);
        $now = now();
        ['setting' => $setting] = self::rulesFor($employee);
        self::ensureNotHoliday($employee, $now);

        if (LateRule::beforeOpen($now, $setting->checkin_open_time)) {
            throw new ApiException(422, 'CHECKIN_NOT_OPEN', 'ยังไม่ถึงเวลาเปิดรับ check in (เริ่ม '.substr($setting->checkin_open_time, 0, 5).' น.)');
        }

        $existing = Attendance::where('employee_id', $employee->id)->whereDate('work_date', $now->toDateString())->first();
        if ($existing?->check_in !== null) {
            throw new ApiException(409, 'ALREADY_CHECKED_IN', 'ท่าน check in ของวันนี้แล้ว');
        }

        // Work From Home ไม่ตรวจ IP และ GPS ของจุดลงเวลา (ทีมตกลง 11 ธ.ค. 2569) แต่ยังคิดสายตามกติกาเดิม
        $location = $employee->org?->isWorkFromHome() ? null : self::verifyLocation($employee, $lat, $lng, $ip);

        $status = self::statusFor($employee, $now, $setting);

        $values = ['location_id' => $location?->id, 'check_in' => $now, 'ip_address' => $ip, 'status' => $status];

        try {
            if ($existing !== null) {
                // แถวว่างที่ระบบสร้างไว้ให้คำขอแก้เวลา
                $existing->update($values);

                return $existing;
            }

            return Attendance::create(['employee_id' => $employee->id, 'work_date' => $now->toDateString(), ...$values]);
        } catch (UniqueConstraintViolationException) {
            // กดซ้ำพร้อมกัน 2 ครั้ง ให้ผลเหมือนกดครั้งที่สอง
            throw new ApiException(409, 'ALREADY_CHECKED_IN', 'ท่าน check in ของวันนี้แล้ว');
        }
    }

    /**
     * check out ไม่บังคับและไม่ตรวจตำแหน่ง (ยืนยัน 10 ธ.ค. 2569 ว่าไม่จำเป็นต้องอยู่ที่บริษัท)
     * กดได้ตั้งแต่เวลาเลิกงานของบริษัท (SYSTEM_SETTING.work_end) เป็นต้นไป โดยไม่มีกติกาอื่น
     */
    public static function checkOut(User $user): Attendance
    {
        $employee = self::employeeOf($user);
        $now = now();
        ['setting' => $setting] = self::rulesFor($employee);
        self::ensureNotHoliday($employee, $now);

        if (LateRule::beforeOpen($now, $setting->work_end)) {
            throw new ApiException(422, 'CHECKOUT_NOT_OPEN', 'ยังไม่ถึงเวลา check out (เริ่ม '.substr($setting->work_end, 0, 5).' น.)');
        }
        $attendance = Attendance::where('employee_id', $employee->id)->whereDate('work_date', $now->toDateString())->first();

        if ($attendance?->check_in === null) {
            throw new ApiException(409, 'NOT_CHECKED_IN', 'ท่านยังไม่ได้ check in ของวันนี้ หากลืม check in กรุณายื่นขอแก้เวลา');
        }
        if ($attendance->check_out !== null) {
            throw new ApiException(409, 'ALREADY_CHECKED_OUT', 'ท่าน check out ของวันนี้แล้ว หากเวลาไม่ถูกต้อง กรุณายื่นขอแก้เวลา');
        }

        $attendance->update(['check_out' => $now]);

        return $attendance;
    }

    /**
     * จุด check in ที่พนักงานใช้ได้: ทุกจุดของบริษัทที่สังกัด (ตั้งในหน้าองค์กรครั้งเดียวต่อบริษัท)
     * ไม่ผูกจุดรายคนแล้ว (ตัดสินใจ 11 ธ.ค. 2569) · EMPLOYEE_ORG.location_id ของข้อมูลเดิมไม่มีผล
     *
     * @return Collection<int, OfficeLocation>
     */
    public static function checkinLocations(Employee $employee): Collection
    {
        return OfficeLocation::query()
            ->where('company_id', $employee->org?->company_id ?? 0)
            ->orderBy('id')
            ->get();
    }

    /**
     * ยืนยันจุด check in ด้วย IP สาธารณะ + พิกัด GPS + รัศมี (ชื่อ Wi‑Fi เป็นป้ายกำกับเท่านั้น) · ใช้เฉพาะ check in
     * check out ไม่เรียกฟังก์ชันนี้ จึงไม่ตรวจเครือข่ายและพิกัด
     */
    private static function verifyLocation(Employee $employee, ?float $lat, ?float $lng, ?string $ip): OfficeLocation
    {
        if ($lat === null || $lng === null) {
            throw new ApiException(422, 'LOCATION_REQUIRED', 'ระบบต้องใช้ตำแหน่ง GPS เพื่อ check in กรุณาอนุญาตให้เบราว์เซอร์เข้าถึงตำแหน่งแล้วลองใหม่', [
                'latitude' => ['กรุณาอนุญาตให้เบราว์เซอร์เข้าถึงตำแหน่ง'],
            ]);
        }

        $candidates = self::checkinLocations($employee);

        if ($candidates->isEmpty()) {
            throw new ApiException(409, 'NO_CHECKIN_LOCATION', 'ยังไม่มีจุด check in ของท่าน กรุณาติดต่อผู้ดูแลระบบ');
        }

        $onNetwork = $candidates->filter(fn (OfficeLocation $l) => $ip !== null && $l->wifi_ip === $ip);
        if ($onNetwork->isEmpty()) {
            throw new ApiException(422, 'OUTSIDE_NETWORK', 'กรุณาเชื่อมต่อ Wi‑Fi ของบริษัทก่อน check in');
        }

        $nearest = $onNetwork
            ->map(fn (OfficeLocation $l) => ['location' => $l, 'distance' => GeoDistance::meters($lat, $lng, $l->latitude, $l->longitude)])
            ->sortBy('distance')
            ->first(fn (array $c) => $c['distance'] <= $c['location']->radius_m);

        if ($nearest === null) {
            $closest = $onNetwork->map(fn (OfficeLocation $l) => GeoDistance::meters($lat, $lng, $l->latitude, $l->longitude))->min();
            throw new ApiException(422, 'OUTSIDE_RADIUS', sprintf('ท่านอยู่ห่างจุด check in ประมาณ %d เมตร ซึ่งเกินรัศมีที่กำหนด', (int) round($closest)));
        }

        return $nearest['location'];
    }

    /** ยกเว้นการสายรายกรณี (HR, Admin, Super admin) · ต้องมีเหตุผลเสมอ และหลัง late_threshold ยกเว้นได้เฉพาะเหตุสุดวิสัย */
    public static function exempt(Attendance $attendance, string $reason, User $actor): Attendance
    {
        if (! in_array($attendance->status, [Attendance::LATE, Attendance::ABSENT_HALF_MORNING], true)) {
            throw new ApiException(409, 'NOT_LATE', 'ยกเว้นได้เฉพาะรายการที่สายหรือขาดครึ่งเช้า');
        }
        if ($attendance->isExempt()) {
            throw new ApiException(409, 'ALREADY_EXEMPT', 'รายการนี้ได้รับการยกเว้นแล้ว');
        }

        $old = $attendance->only(['status', 'exception_note']);
        $attendance->update(['exception_note' => trim($reason)]);

        AuditTrail::record($actor, AuditTrail::UPDATE, 'ATTENDANCE', $attendance->id, $old,
            $attendance->only(['status', 'exception_note']), $attendance->employee->org?->company_id, trim($reason));

        return $attendance;
    }

    /**
     * สรุปการสายรายปีปฏิทินของพนักงาน (นับเฉพาะรายการที่ไม่ได้รับการยกเว้น · test-plan L5, L7, L10, L11, L13)
     * late_count = ยอดสายสะสมทั้งปี (ไม่จำกัด) · ทุก late_count_limit ครั้งแปลงเป็นขาดครึ่งเช้า 1 ครั้ง (converted_absences)
     * total_half_morning_absences = ขาดครึ่งเช้าจากการเข้าตั้งแต่ late_threshold + ที่แปลงจากสาย
     *
     * @return array{year: int, late_count: int, late_count_limit: int, converted_absences: int, remainder: int, absent_half_morning: int, total_half_morning_absences: int}
     */
    public static function yearSummary(Employee $employee, int $year, SystemSetting $setting): array
    {
        $counts = Attendance::where('employee_id', $employee->id)
            ->whereYear('work_date', $year)
            ->where(fn ($q) => $q->whereNull('exception_note')->orWhere('exception_note', ''))
            ->whereIn('status', [Attendance::LATE, Attendance::ABSENT_HALF_MORNING])
            ->selectRaw('status, COUNT(*) as total')->groupBy('status')->pluck('total', 'status');

        $late = LateRule::yearSummary((int) ($counts[Attendance::LATE] ?? 0), $setting->late_count_limit);
        $absent = (int) ($counts[Attendance::ABSENT_HALF_MORNING] ?? 0);

        return [
            'year' => $year,
            ...$late,
            'late_count_limit' => $setting->late_count_limit,
            'absent_half_morning' => $absent,
            'total_half_morning_absences' => $absent + $late['converted_absences'],
        ];
    }

    /** ยื่นขอแก้เวลา ส่งต่อไปอนุมัติที่ Feature 7 · วันที่ยังไม่มีการลงเวลา ระบบสร้างแถวว่างให้ เพราะ attendance_id ต้องมีค่าตาม ER */
    public static function requestCorrection(User $user, string $workDate, ?string $newIn, ?string $newOut, string $reason): TimeCorrection
    {
        $employee = self::employeeOf($user);
        $date = Carbon::parse($workDate)->startOfDay();
        $newCheckIn = $newIn !== null ? $date->copy()->setTimeFromTimeString($newIn) : null;
        $newCheckOut = $newOut !== null ? $date->copy()->setTimeFromTimeString($newOut) : null;

        foreach (['new_check_in' => $newCheckIn, 'new_check_out' => $newCheckOut] as $field => $time) {
            if ($time !== null && $time->isAfter(now())) {
                throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', [
                    $field => ['ขอแก้เป็นเวลาในอนาคตไม่ได้'],
                ]);
            }
        }

        return DB::transaction(function () use ($employee, $date, $newCheckIn, $newCheckOut, $reason) {
            $attendance = Attendance::where('employee_id', $employee->id)->whereDate('work_date', $date->toDateString())->lockForUpdate()->first()
                ?? Attendance::create(['employee_id' => $employee->id, 'work_date' => $date->toDateString()]);

            if ($attendance->corrections()->where('status', TimeCorrection::PENDING)->exists()) {
                throw new ApiException(409, 'CORRECTION_PENDING', 'วันนี้มีคำขอแก้เวลาที่รออนุมัติอยู่แล้ว');
            }

            $effectiveIn = $newCheckIn ?? $attendance->check_in;
            if ($newCheckOut !== null && $effectiveIn !== null && $newCheckOut->lessThanOrEqualTo($effectiveIn)) {
                throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', [
                    'new_check_out' => ['เวลาออกต้องหลังเวลาเข้า'],
                ]);
            }

            return TimeCorrection::create([
                'attendance_id' => $attendance->id,
                'new_check_in' => $newCheckIn,
                'new_check_out' => $newCheckOut,
                'reason' => trim($reason),
                'status' => TimeCorrection::PENDING,
            ]);
        });
    }

    private static function employeeOf(User $user): Employee
    {
        $employee = $user->employee?->loadMissing(['org', 'employment']);
        if ($employee === null) {
            throw new ApiException(409, 'NO_EMPLOYEE_RECORD', 'บัญชีนี้ยังไม่ผูกกับข้อมูลพนักงาน กรุณาติดต่อฝ่ายบุคคล');
        }

        return $employee;
    }
}
