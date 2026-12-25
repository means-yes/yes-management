<?php

namespace App\Support\Attendance;

use App\Exceptions\ApiException;
use App\Models\ApprovalLog;
use App\Models\Attendance;
use App\Models\Employee;
use App\Models\Holiday;
use App\Models\LeaveRequest;
use App\Models\OfficeLocation;
use App\Models\SystemSetting;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Support\Approvals\ApprovalSteps;
use App\Support\AttachmentFiles;
use App\Support\AuditTrail;
use App\Support\Leave\LeaveDays;
use App\Support\Leave\LeaveService;
use App\Support\Notifications\RequestAlerts;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * ขั้นตอนลงเวลา (Feature 4) · ทุกเวลาใช้ now() ของเซิร์ฟเวอร์ ไม่รับเวลาจากเครื่องพนักงาน (test-plan L9)
 * กติกาอ่านจาก SYSTEM_SETTING และ OFFICE_LOCATION ทุกครั้ง ไม่มี cache (test-plan C6, S1)
 * ทุกคนคิดสายจากเวลาเข้างานของบริษัท (SYSTEM_SETTING.work_start) ที่ Super admin ตั้ง ไม่ใช้ EMPLOYMENT.work_in_time (ตัดสินใจ 10 ธ.ค. 2569)
 */
class AttendanceRecorder
{
    /** ช่วงของใบลาที่คลุมช่วงเช้า */
    private const MORNING_PERIODS = ['am', 'full'];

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
     * สถานะสายของเวลาเข้างานตามกติกาปัจจุบันของบริษัท · วันหยุดและเสาร์-อาทิตย์ไม่นับสาย (L8, L22)
     * check in วันหยุดถูกปิดแล้ว (ensureNotHoliday) แต่ยังใช้กับคำขอแก้เวลาที่อนุมัติย้อนหลัง
     * มีใบลาที่คลุมช่วงเช้าและอนุมัติแล้ว: ไม่นับสายและขาด เป็น "ลาครึ่งเช้า" (24 ธ.ค. 2569 · ML3)
     */
    public static function statusFor(Employee $employee, CarbonInterface $checkIn, SystemSetting $setting): string
    {
        if (self::isDayOff($employee, $checkIn)) {
            return Attendance::ON_TIME;
        }
        $status = LateRule::classify($checkIn, $setting->work_start, $setting->late_threshold, (int) $setting->late_grace_seconds);

        return $status !== Attendance::ON_TIME && self::approvedLeaveOn($employee, $checkIn, self::MORNING_PERIODS) !== null
            ? Attendance::LEAVE_HALF_MORNING
            : $status;
    }

    /**
     * คำนวณสถานะของวันที่ใบลาคลุมใหม่ เมื่อใบลาได้รับอนุมัติ ถูกแทน หรือถูกลบ (ML3) · ขาดครึ่งเช้าก่อนจนกว่าใบลาจะอนุมัติ
     * แตะเฉพาะแถวที่นับสาย ขาดครึ่งเช้า หรือลาครึ่งเช้า แถวที่ตรงเวลาคงเดิม
     */
    public static function refreshStatusesFor(LeaveRequest $leave): void
    {
        if (! in_array($leave->period, self::MORNING_PERIODS, true)) {
            return;
        }
        $rows = Attendance::where('employee_id', $leave->employee_id)
            ->whereDate('work_date', '>=', $leave->start_date->toDateString())->whereDate('work_date', '<=', $leave->end_date->toDateString())
            ->whereNotNull('check_in')
            ->whereIn('status', [Attendance::LATE, Attendance::ABSENT_HALF_MORNING, Attendance::LEAVE_HALF_MORNING])
            ->lockForUpdate()->get();
        if ($rows->isEmpty()) {
            return;
        }
        $employee = $leave->employee->loadMissing(['org', 'employment']);
        ['setting' => $setting] = self::rulesFor($employee);
        $rows->each(fn (Attendance $row) => $row->update(['status' => self::statusFor($employee, $row->check_in, $setting)]));
    }

    /** วันที่บริษัทไม่ทำงาน: เสาร์-อาทิตย์ หรือวันหยุดตามปฏิทินของพนักงาน (ผู้ใช้กำหนด 24 ธ.ค. 2569 · test-plan L22) */
    public static function isDayOff(Employee $employee, CarbonInterface $date): bool
    {
        return $date->isWeekend() || self::isHoliday($employee, $date);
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

    /** วันหยุดและเสาร์-อาทิตย์ปิดระบบ check in และ check out การลงเวลาของวันหยุดไม่มีผลในระบบ (test-plan L8, L22) */
    private static function ensureNotHoliday(Employee $employee, CarbonInterface $date): void
    {
        if ($date->isWeekend()) {
            throw new ApiException(422, 'HOLIDAY_NO_ATTENDANCE', 'วันนี้เป็นวันหยุดประจำสัปดาห์ (เสาร์-อาทิตย์) ระบบปิดการ check in และ check out');
        }
        $holiday = self::holidayOn($employee, $date);
        if ($holiday !== null) {
            throw new ApiException(422, 'HOLIDAY_NO_ATTENDANCE',
                "วันนี้เป็นวันหยุด ({$holiday->name}) ระบบปิดการ check in และ check out เนื่องจากวันหยุดไม่มีผลในระบบลงเวลา");
        }
    }

    /**
     * ใบลาเต็มวันที่อนุมัติแล้วของวันนั้น (test-plan ML2 · 24 ธ.ค. 2569) · นับวันแบบเดียวกับการหักโควตา (LeaveDays::chargeableDates)
     * ใบรออนุมัติและใบไม่ถึงวัน (ครึ่งวัน รายชั่วโมง) ไม่นับ เพราะพนักงานยังต้องลงเวลาของวันนั้น
     */
    public static function fullDayLeaveOn(Employee $employee, CarbonInterface $date): ?LeaveRequest
    {
        return self::approvedLeaveOn($employee, $date, ['full']);
    }

    /** @param  list<string>  $periods  ช่วงของใบลาที่สนใจ (LeaveRequest::PERIODS) */
    private static function approvedLeaveOn(Employee $employee, CarbonInterface $date, array $periods): ?LeaveRequest
    {
        $leaves = LeaveRequest::with('leaveType')
            ->where('employee_id', $employee->id)
            ->where('status', LeaveRequest::APPROVED)
            ->whereIn('period', $periods)
            ->where('start_date', '<=', $date->toDateString())
            ->where('end_date', '>=', $date->toDateString())
            ->orderBy('id')
            ->get();
        if ($leaves->isEmpty()) {
            return null;
        }
        $holidays = LeaveService::holidays($employee, $date, $date);

        return $leaves->first(fn (LeaveRequest $leave) => LeaveDays::chargeableDates($date, $date, $holidays, (bool) $leave->leaveType?->counts_holidays) !== []);
    }

    public static function checkIn(User $user, ?float $lat, ?float $lng, ?string $ip): Attendance
    {
        $employee = self::employeeOf($user);
        $now = now();
        ['setting' => $setting] = self::rulesFor($employee);
        ['existing' => $existing, 'location' => $location] = self::assertCanCheckIn($employee, $now, $lat, $lng, $ip);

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
     * ตรวจทุกเงื่อนไขของ check in โดยไม่บันทึก (ใช้ร่วมกับเครื่องมือทดสอบ เพื่อให้ผลทดสอบตรงกับการ check in จริง)
     * ลำดับ: ไม่ต้องลงเวลา → วันหยุด → check in ซ้ำ → ลาเต็มวันที่อนุมัติแล้ว → จุด check in
     * check in ได้ทุกเวลาของวัน ไม่ล็อกด้วย checkin_open_time แล้ว (ผู้ดูแลโครงการตัดสิน 16 ธ.ค. 2569) เกณฑ์สายคงเดิม
     *
     * @return array{existing: ?Attendance, location: ?OfficeLocation}
     */
    private static function assertCanCheckIn(Employee $employee, CarbonInterface $now, ?float $lat, ?float $lng, ?string $ip): array
    {
        // Work From Home และพนักงานที่ยกเว้นการลงเวลาไม่ต้อง check in (ผู้ดูแลโครงการตัดสิน 17 ธ.ค. 2569 แทนข้อตกลง 11 ธ.ค.)
        // ปิด check in เพื่อไม่ให้เกิดสถานะสายหรือขาดของคนที่ไม่ต้องลงเวลา
        if ($employee->org !== null && ! $employee->org->requiresAttendance()) {
            throw new ApiException(422, 'ATTENDANCE_NOT_REQUIRED', 'ท่านได้รับการยกเว้นการลงเวลาเข้า-ออกงาน จึงไม่ต้อง check in');
        }

        self::ensureNotHoliday($employee, $now);

        $existing = Attendance::where('employee_id', $employee->id)->whereDate('work_date', $now->toDateString())->first();
        if ($existing?->check_in !== null) {
            throw new ApiException(409, 'ALREADY_CHECKED_IN', 'ท่าน check in ของวันนี้แล้ว');
        }

        // ลาเต็มวันที่อนุมัติแล้วไม่ต้อง check in (24 ธ.ค. 2569) · มาทำงานจริงในวันลาให้ยื่นขอแก้เวลา · check out ไม่ถูกปิด
        if (self::fullDayLeaveOn($employee, $now) !== null) {
            throw new ApiException(422, 'LEAVE_NO_ATTENDANCE', 'วันนี้ท่านมีใบลาเต็มวันที่อนุมัติแล้ว จึงไม่ต้อง check in');
        }

        $location = self::verifyLocation(self::checkinLocations($employee), $lat, $lng, $ip);

        return ['existing' => $existing, 'location' => $location];
    }

    /**
     * check out ไม่ตรวจตำแหน่ง (ยืนยัน 10 ธ.ค. 2569) และกดได้ทุกเวลาหลัง check in โดยไม่บังคับเหตุผล (16 ธ.ค. 2569)
     * ก่อนเวลาเลิกงานของบริษัท (SYSTEM_SETTING.work_end เทียบระดับวินาที) บันทึก is_early_leave = true ณ เวลาที่กด
     * เหตุผล (early_leave_reason) ส่งมาได้แต่ไม่บังคับ และเก็บเฉพาะเมื่อออกก่อนเวลา
     * ออกก่อนเวลาไม่เปลี่ยนสถานะสายหรือขาด และไม่ตัดวันลา
     */
    public static function checkOut(User $user, ?string $reason = null): Attendance
    {
        $employee = self::employeeOf($user);
        $now = now();
        ['setting' => $setting] = self::rulesFor($employee);
        ['attendance' => $attendance, 'early' => $early] = self::assertCanCheckOut($employee, $now, $setting);

        $reason = trim((string) $reason);
        $attendance->update([
            'check_out' => $now,
            'is_early_leave' => $early,
            'early_leave_reason' => $early && $reason !== '' ? $reason : null,
        ]);

        return $attendance;
    }

    /** @return array{attendance: Attendance, early: bool} */
    private static function assertCanCheckOut(Employee $employee, CarbonInterface $now, SystemSetting $setting): array
    {
        self::ensureNotHoliday($employee, $now);

        $attendance = Attendance::where('employee_id', $employee->id)->whereDate('work_date', $now->toDateString())->first();
        if ($attendance?->check_in === null) {
            throw new ApiException(409, 'NOT_CHECKED_IN', 'ท่านยังไม่ได้ check in ของวันนี้ หากลืม check in กรุณายื่นขอแก้เวลา');
        }
        if ($attendance->check_out !== null) {
            throw new ApiException(409, 'ALREADY_CHECKED_OUT', 'ท่าน check out ของวันนี้แล้ว หากเวลาไม่ถูกต้อง กรุณายื่นขอแก้เวลา');
        }
        // เวลาออกต้องไม่ก่อนเวลาเข้า (test-plan L20 · 17 ธ.ค. 2569) · ใช้งานจริงเกิดไม่ได้เพราะเวลาเซิร์ฟเวอร์เดินหน้าเสมอ
        // แต่เครื่องมือทดสอบเวลาเกิดได้เมื่อ check in ด้วยเวลาทดสอบแล้ว check out ด้วยเวลาจริงหรือเวลาทดสอบที่ย้อนหลัง
        // ซึ่งทำให้ชั่วโมงทำงานติดลบ
        if ($now->lt($attendance->check_in)) {
            throw new ApiException(422, 'CHECK_OUT_BEFORE_CHECK_IN', sprintf(
                'เวลาออกงานต้องไม่ก่อนเวลาเข้างาน (เข้างาน %s น.) หากใช้เครื่องมือทดสอบเวลา กรุณาตั้งเวลาทดสอบให้หลังเวลาเข้างาน',
                $attendance->check_in->timezone(config('app.timezone'))->format('H:i'),
            ));
        }

        return ['attendance' => $attendance, 'early' => self::isEarlyLeave($now, $setting)];
    }

    /** ออกก่อนเวลา = ก่อนเวลาเลิกงานของบริษัท (เทียบระดับวินาที 18:29:59 ก่อนเวลา · 18:30:00 ไม่ก่อน) */
    public static function isEarlyLeave(CarbonInterface $now, SystemSetting $setting): bool
    {
        return LateRule::beforeOpen($now, $setting->work_end);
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
     * ผลตรวจรายจุดตามสวิตช์ของจุด (15 ธ.ค. 2569) · ip_ok / gps_ok เป็น null เมื่อจุดนั้นปิดการตรวจข้อนั้น
     * distance_m คำนวณเมื่อมีพิกัดทั้งสองฝั่ง (แม้ปิดตรวจ GPS ก็คำนวณไว้ให้เครื่องมือทดสอบแสดง)
     *
     * @param  Collection<int, OfficeLocation>  $candidates
     * @return list<array{location: OfficeLocation, ip_ok: ?bool, distance_m: ?float, gps_ok: ?bool, pass: bool}>
     */
    public static function evaluateLocations(Collection $candidates, ?float $lat, ?float $lng, ?string $ip): array
    {
        // wifi_ip เป็น IP หรือชื่อโดเมนก็ได้ (22 ธ.ค. 2569) ชื่อโดเมนจะถาม DNS และจำคำตอบไว้ครู่หนึ่ง
        $matcher = app(WifiAddressMatcher::class);

        return $candidates->map(function (OfficeLocation $l) use ($lat, $lng, $ip, $matcher) {
            $ipOk = $l->require_ip ? $matcher->matches($l->wifi_ip, $ip) : null;
            $distance = ($lat !== null && $lng !== null && $l->latitude !== null && $l->longitude !== null)
                ? GeoDistance::meters($lat, $lng, $l->latitude, $l->longitude) : null;
            $gpsOk = $l->require_gps ? ($distance !== null && $distance <= $l->radius_m) : null;

            return ['location' => $l, 'ip_ok' => $ipOk, 'distance_m' => $distance, 'gps_ok' => $gpsOk, 'pass' => $ipOk !== false && $gpsOk !== false];
        })->values()->all();
    }

    /**
     * ยืนยันจุด check in: ผ่านเมื่อมีอย่างน้อย 1 จุดที่ผ่านทุกข้อที่จุดนั้นเปิดตรวจ (IP สาธารณะ / พิกัด GPS + รัศมี)
     * จุดที่ปิดการตรวจทั้งคู่ check in ได้จากทุกที่ · ชื่อ Wi‑Fi เป็นป้ายกำกับเท่านั้น · check out ไม่เรียกฟังก์ชันนี้
     * error ตามลำดับเดิม: LOCATION_REQUIRED → OUTSIDE_NETWORK → OUTSIDE_RADIUS
     *
     * @param  Collection<int, OfficeLocation>  $candidates
     */
    public static function verifyLocation(Collection $candidates, ?float $lat, ?float $lng, ?string $ip): OfficeLocation
    {
        if ($candidates->isEmpty()) {
            throw new ApiException(409, 'NO_CHECKIN_LOCATION', 'ยังไม่มีจุด check in ของท่าน กรุณาติดต่อผู้ดูแลระบบ');
        }

        $results = collect(self::evaluateLocations($candidates, $lat, $lng, $ip));

        // ผ่านหลายจุด: เลือกจุดที่ใกล้ที่สุด (จุดที่ไม่มีระยะไว้ท้าย)
        $passed = $results->where('pass', true)->sortBy(fn (array $r) => $r['distance_m'] ?? PHP_FLOAT_MAX)->first();
        if ($passed !== null) {
            return $passed['location'];
        }

        $noCoords = $lat === null || $lng === null;
        $locationRequired = new ApiException(422, 'LOCATION_REQUIRED', 'ระบบต้องใช้ตำแหน่ง GPS เพื่อ check in กรุณาอนุญาตให้เบราว์เซอร์เข้าถึงตำแหน่งแล้วลองใหม่', [
            'latitude' => ['กรุณาอนุญาตให้เบราว์เซอร์เข้าถึงตำแหน่ง'],
        ]);

        $onNetwork = $results->filter(fn (array $r) => $r['ip_ok'] !== false);
        if ($onNetwork->isEmpty()) {
            throw ($noCoords && $results->contains(fn (array $r) => $r['location']->require_gps))
                ? $locationRequired
                : new ApiException(422, 'OUTSIDE_NETWORK', 'กรุณาเชื่อมต่อ Wi‑Fi ของบริษัทก่อน check in');
        }
        if ($noCoords) {
            throw $locationRequired;
        }

        $closest = $onNetwork->pluck('distance_m')->filter(fn ($d) => $d !== null)->min();
        throw new ApiException(422, 'OUTSIDE_RADIUS', $closest !== null
            ? sprintf('ท่านอยู่ห่างจุด check in ประมาณ %d เมตร ซึ่งเกินรัศมีที่กำหนด', (int) round($closest))
            : 'ไม่สามารถคำนวณระยะจากจุด check in ได้ เนื่องจากจุดยังไม่มีพิกัด กรุณาติดต่อผู้ดูแลระบบ');
    }

    /**
     * เครื่องมือทดสอบ check in / check out แบบไม่บันทึกข้อมูล (15 ธ.ค. 2569) · ใช้ตรรกะเดียวกับการลงเวลาจริงทุกข้อ
     * - locations: ผลรายจุดของบริษัทที่เลือก (Super admin เลือกบริษัทได้ · Admin และ HR ใช้บริษัทตน ตรวจที่ Controller)
     * - check_in / check_out: ผลถ้าผู้ทดสอบกดจริงตอนนี้ ตามข้อมูลพนักงานและบริษัทของผู้ทดสอบเอง
     *
     * @return array<string, mixed>
     */
    public static function simulate(User $user, int $companyId, ?float $lat, ?float $lng, ?string $ip): array
    {
        $now = now();
        $candidates = OfficeLocation::query()->where('company_id', $companyId)->orderBy('id')->get();

        $location = self::attempt(fn () => self::verifyLocation($candidates, $lat, $lng, $ip));
        $checkIn = ['pass' => false, 'code' => 'NO_EMPLOYEE_RECORD', 'message' => 'บัญชีนี้ยังไม่ผูกกับข้อมูลพนักงาน จึงทดสอบได้เฉพาะจุด check in'];
        $checkOut = $checkIn + ['early_leave' => null, 'work_end' => null];

        $employee = $user->employee?->loadMissing(['org', 'employment']);
        if ($employee !== null) {
            $rules = self::attempt(fn () => self::rulesFor($employee));
            if ($rules['pass']) {
                $setting = $rules['value']['setting'];
                $checkIn = self::attempt(fn () => self::assertCanCheckIn($employee, $now, $lat, $lng, $ip));
                $checkIn['location_id'] = $checkIn['pass'] ? $checkIn['value']['location']?->id : null;
                $checkIn['status_if_now'] = $checkIn['pass'] ? self::statusFor($employee, $now, $setting) : null;
                $checkOut = self::attempt(fn () => self::assertCanCheckOut($employee, $now, $setting));
                $checkOut['early_leave'] = self::isEarlyLeave($now, $setting);
                $checkOut['work_end'] = substr($setting->work_end, 0, 5);
            } else {
                $checkIn = $rules;
                $checkOut = $rules + ['early_leave' => null, 'work_end' => null];
            }
        }

        return [
            'server_time' => $now->toIso8601String(),
            'ip' => $ip,
            'latitude' => $lat,
            'longitude' => $lng,
            'company_id' => $companyId,
            'locations' => array_map(fn (array $r) => [
                'id' => $r['location']->id,
                'name' => $r['location']->name,
                'require_ip' => $r['location']->require_ip,
                'require_gps' => $r['location']->require_gps,
                'ip_match' => $r['ip_ok'],
                'distance_m' => $r['distance_m'] !== null ? (int) round($r['distance_m']) : null,
                'radius_m' => $r['location']->radius_m,
                'inside_radius' => $r['gps_ok'],
                'pass' => $r['pass'],
            ], self::evaluateLocations($candidates, $lat, $lng, $ip)),
            'location' => [...self::withoutValue($location), 'location_id' => $location['pass'] ? $location['value']->id : null],
            'check_in' => self::withoutValue($checkIn),
            'check_out' => self::withoutValue($checkOut),
        ];
    }

    /** เรียกขั้นตอนตรวจแล้วแปลง ApiException เป็นผล pass/code/message สำหรับเครื่องมือทดสอบ */
    private static function attempt(callable $check): array
    {
        try {
            return ['pass' => true, 'code' => null, 'message' => null, 'value' => $check()];
        } catch (ApiException $e) {
            return ['pass' => false, 'code' => $e->errorCode, 'message' => $e->getMessage(), 'value' => null];
        }
    }

    private static function withoutValue(array $result): array
    {
        unset($result['value']);

        return $result;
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

    /**
     * ยื่นขอแก้เวลา ส่งต่อไปอนุมัติที่ Feature 7 · วันที่ยังไม่มีการลงเวลา ระบบสร้างแถวว่างให้ เพราะ attendance_id ต้องมีค่าตาม ER
     *
     * @param  list<UploadedFile>  $evidences  รูปหลักฐานอย่างน้อย 1 รูป
     */
    public static function requestCorrection(User $user, string $workDate, ?string $newIn, ?string $newOut, string $reason, array $evidences): TimeCorrection
    {
        $employee = self::employeeOf($user);
        $date = Carbon::parse($workDate)->startOfDay();
        [$newCheckIn, $newCheckOut] = self::requestedTimes($date, $newIn, $newOut);
        self::ensureNotFuture($newCheckIn, $newCheckOut);

        return AttachmentFiles::save(function () use ($employee, $date, $newCheckIn, $newCheckOut, $reason) {
            $attendance = Attendance::where('employee_id', $employee->id)->whereDate('work_date', $date->toDateString())->lockForUpdate()->first()
                ?? Attendance::create(['employee_id' => $employee->id, 'work_date' => $date->toDateString()]);

            if ($attendance->corrections()->whereIn('status', TimeCorrection::OPEN_STATUSES)->exists()) {
                throw new ApiException(409, 'CORRECTION_PENDING', 'วันนี้มีคำขอแก้เวลาที่รออนุมัติอยู่แล้ว');
            }

            self::ensureOutAfterIn($attendance, $newCheckIn, $newCheckOut);

            $correction = TimeCorrection::create([
                'attendance_id' => $attendance->id,
                'new_check_in' => $newCheckIn,
                'new_check_out' => $newCheckOut,
                'reason' => trim($reason),
                'status' => TimeCorrection::PENDING,
            ]);
            ApprovalSteps::start($correction);
            RequestAlerts::submitted(ApprovalLog::TYPE_TIME_CORRECTION, $correction->id);

            return $correction;
        }, $evidences, CorrectionEvidence::put(...));
    }

    /**
     * ผู้ยื่นแก้เวลา เหตุผล และรูปของคำขอก่อนอนุมัติขั้นแรก (25 ธ.ค. 2569 · test-plan RE1–RE9) · วันที่แก้ไม่ได้ และไม่แจ้งเตือนผู้อนุมัติ
     * เวลาไม่เปลี่ยน = ไม่ตรวจเวลาซ้ำ เพราะผู้ยื่นอาจ check in หลังส่งคำขอ ทำให้แก้เฉพาะเหตุผลไม่ผ่าน
     *
     * @param  list<UploadedFile>  $evidences  รูปใหม่แทนรูปเดิมทั้งชุด · [] = ใช้รูปเดิม
     */
    public static function editCorrection(TimeCorrection $correction, ?string $newIn, ?string $newOut, string $reason, array $evidences): TimeCorrection
    {
        return AttachmentFiles::save(function () use ($correction, $newIn, $newOut, $reason) {
            // ล็อกแถวเดียวกับ ApprovalService::decideCorrection เพื่อไม่ให้แก้ชนกับการอนุมัติ
            $correction = TimeCorrection::with('attendance')->lockForUpdate()->findOrFail($correction->id);
            if (! $correction->canBeEdited()) {
                throw new ApiException(409, 'REQUEST_NOT_EDITABLE', 'แก้ไขได้เฉพาะคำขอที่ยังไม่ผ่านการพิจารณาขั้นแรก');
            }

            $values = ['reason' => trim($reason), 'edited_at' => now()];
            if ($newIn !== $correction->new_check_in?->format('H:i') || $newOut !== $correction->new_check_out?->format('H:i')) {
                [$newCheckIn, $newCheckOut] = self::requestedTimes($correction->attendance->work_date, $newIn, $newOut);
                self::ensureNotFuture($newCheckIn, $newCheckOut);
                self::ensureOutAfterIn($correction->attendance, $newCheckIn, $newCheckOut);
                $values += ['new_check_in' => $newCheckIn, 'new_check_out' => $newCheckOut];
            }
            $correction->update($values);

            return $correction;
        }, $evidences, CorrectionEvidence::put(...));
    }

    /** @return array{0: ?CarbonInterface, 1: ?CarbonInterface} เวลาเข้าและออกที่ขอแก้ของวันนั้น · null = ไม่ขอแก้ฝั่งนั้น */
    private static function requestedTimes(CarbonInterface $date, ?string $newIn, ?string $newOut): array
    {
        $at = fn (?string $time) => $time !== null ? $date->copy()->startOfDay()->setTimeFromTimeString($time) : null;

        return [$at($newIn), $at($newOut)];
    }

    private static function ensureNotFuture(?CarbonInterface $newCheckIn, ?CarbonInterface $newCheckOut): void
    {
        foreach (['new_check_in' => $newCheckIn, 'new_check_out' => $newCheckOut] as $field => $time) {
            if ($time !== null && $time->isAfter(now())) {
                throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', [
                    $field => ['ขอแก้เป็นเวลาในอนาคตไม่ได้'],
                ]);
            }
        }
    }

    /** ไม่ขอแก้เวลาเข้า ให้เทียบกับเวลาเข้าที่บันทึกไว้ของวันนั้น */
    private static function ensureOutAfterIn(Attendance $attendance, ?CarbonInterface $newCheckIn, ?CarbonInterface $newCheckOut): void
    {
        $effectiveIn = $newCheckIn ?? $attendance->check_in;
        if ($newCheckOut !== null && $effectiveIn !== null && $newCheckOut->lessThanOrEqualTo($effectiveIn)) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', [
                'new_check_out' => ['เวลาออกต้องหลังเวลาเข้า'],
            ]);
        }
    }

    /** ผู้ยื่นตอบเหตุผลเพิ่มเมื่อผู้อนุมัติขอ (24 ธ.ค. 2569) · คำขอกลับไปรออนุมัติที่ขั้นเดิม แก้ได้เท่ากับใบลา */
    public static function editCorrectionReason(TimeCorrection $correction, string $reason): TimeCorrection
    {
        return DB::transaction(function () use ($correction, $reason) {
            $correction = TimeCorrection::lockForUpdate()->findOrFail($correction->id);
            if ($correction->status !== TimeCorrection::NEED_REASON) {
                throw new ApiException(409, 'CORRECTION_NOT_EDITABLE', 'แก้เหตุผลได้เฉพาะคำขอที่ผู้อนุมัติขอเหตุผลเพิ่ม');
            }

            $correction->update([
                'reason' => trim($reason),
                'reason_edit_count' => $correction->reason_edit_count + 1,
                'status' => TimeCorrection::PENDING,
                'edited_at' => now(),
            ]);
            RequestAlerts::submitted(ApprovalLog::TYPE_TIME_CORRECTION, $correction->id);

            return $correction;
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
