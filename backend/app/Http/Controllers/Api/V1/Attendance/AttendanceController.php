<?php

namespace App\Http\Controllers\Api\V1\Attendance;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Resources\Attendance\AttendanceResource;
use App\Models\Attendance;
use App\Models\AttendancePurgeRange;
use App\Models\Employee;
use App\Models\EmployeeProfile;
use App\Models\LeaveRequest;
use App\Models\OfficeLocation;
use App\Models\SystemSetting;
use App\Models\User;
use App\Support\Attendance\AttendanceRecorder;
use App\Support\Attendance\LateRule;
use App\Support\Attendance\TestClock;
use App\Support\Attendance\WifiAddressMatcher;
use App\Support\Leave\LeaveDays;
use App\Support\Leave\LeaveService;
use App\Support\RoleCatalog;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;

/**
 * ลงเวลาเข้า-ออกงาน (Feature 4)
 * ADR-0006 ชั้นที่ 1 ตรวจ role ที่ route · ชั้นที่ 2 Attendance::visibleTo (บริษัทอื่นและทีมอื่นของ Lead ได้ 404)
 * ชั้นที่ 3 HR และ Admin ยกเว้นสายได้เฉพาะพนักงานที่บัญชีเป็น Employee หรือ Lead และห้ามยกเว้นของตนเอง
 */
class AttendanceController extends Controller
{
    // employee.employment และ employee.user.role ใช้ตัดสินป้าย "นักศึกษาฝึกงาน" (Employee::hasInternLabel) โดยไม่ query ทีละแถว
    private const RELATIONS = ['employee.profile', 'employee.user.role', 'employee.employment', 'employee.org.team', 'location'];

    /** สถานะวันนี้และกติกาที่หน้า check in ใช้แสดง (อ่านจากฐานข้อมูลทุกครั้ง) */
    public function today(Request $request): array
    {
        /** @var User $user */
        $user = $request->user();
        $employee = $user->employee?->loadMissing(['org', 'employment']);
        if ($employee === null) {
            throw new ApiException(409, 'NO_EMPLOYEE_RECORD', 'บัญชีนี้ยังไม่ผูกกับข้อมูลพนักงาน กรุณาติดต่อฝ่ายบุคคล');
        }
        ['setting' => $setting] = AttendanceRecorder::rulesFor($employee);
        $now = now();

        $attendance = Attendance::with('location')->where('employee_id', $employee->id)->whereDate('work_date', $now->toDateString())->first();
        $holiday = AttendanceRecorder::holidayOn($employee, $now);
        $leave = AttendanceRecorder::fullDayLeaveOn($employee, $now);
        $meta = [
            'date' => $now->toDateString(),
            'server_time' => $now->toIso8601String(),
            // วันหยุดปิด check in และ check out หน้าจอใช้ค่านี้ปิดปุ่มและแจ้งชื่อวันหยุด
            // เสาร์-อาทิตย์ถือเป็นวันหยุดด้วย (24 ธ.ค. 2569 · test-plan L22) โดย holiday_name เป็น null
            'is_holiday' => AttendanceRecorder::isDayOff($employee, $now),
            'holiday_name' => $holiday?->name,
            // ลาเต็มวันที่อนุมัติแล้วของวันนี้ปิด check in หน้าจอแสดงสถานะ "ลา" (test-plan ML2) · ไม่ส่งเหตุผลการลา
            'full_day_leave' => $leave === null ? null : ['leave_type' => $leave->leaveType?->name],
            // เวลาเข้า-เลิกงานของบริษัทที่ Super admin ตั้ง ใช้กับทุกคน (ไม่ใช้ EMPLOYMENT.work_in_time · ตัดสินใจ 10 ธ.ค. 2569)
            'work_in_time' => substr($setting->work_start, 0, 5),
            'work_out_time' => substr($setting->work_end, 0, 5),
            'checkin_open_time' => substr($setting->checkin_open_time, 0, 5),
            'late_threshold' => substr($setting->late_threshold, 0, 5),
            // ช่วงผ่อนผัน (22 ธ.ค. 2569) และเวลาแรกที่นับขาดครึ่งเช้าจริง ให้หน้าจอแสดงกติกาตรงกับการคำนวณ (เช่น 09:41)
            'late_grace_seconds' => (int) $setting->late_grace_seconds,
            'half_day_from' => LateRule::halfDayFrom($setting->late_threshold, $setting->late_grace_seconds),
            // check out กดได้ทุกเวลาหลัง check in (15 ธ.ค. 2569) ก่อน work_out_time ต้องกรอกเหตุผลออกก่อนเวลา
            // test-plan L12: แจ้งเตือนก่อนเวลาเข้างานของบริษัทตาม reminder_minutes (ช่องทางส่งอยู่ใน Feature 11)
            'reminder_at' => LateRule::reminderTime($setting->work_start, $setting->reminder_minutes),
            // หน้าจอแจ้งเตือน Wi-Fi ล่วงหน้าตั้งแต่เวลานี้ถึง work_in_time (24 ธ.ค. 2569) · null = ไม่เตือนล่วงหน้า
            'wifi_alert_from' => $setting->wifi_alert_from === null ? null : substr($setting->wifi_alert_from, 0, 5),
            'year_summary' => AttendanceRecorder::yearSummary($employee, $now->year, $setting),
            'work_place' => $employee->org?->work_place ?? 'office',
            // false = Work From Home หรือยกเว้นการลงเวลา: หน้าจอซ่อนปุ่ม check in และ Backend ปิด check in (17 ธ.ค. 2569)
            'require_attendance' => $employee->org?->requiresAttendance() ?? true,
            // เครื่องมือทดสอบเวลา (กำหนดเวลาเอง + รีเซต) ใช้ได้หรือไม่ · หน้าจอแสดงปุ่มตามค่านี้ (16 ธ.ค. 2569)
            'test_tools' => TestClock::allowedFor($user),
            // จุด check in ของพนักงาน (เงื่อนไขเดียวกับตอนตรวจ) ให้หน้าจอแสดงระยะและรัศมีในหน้าต่างเงื่อนไข · ไม่ส่ง IP ของ Wi-Fi
            // require_ip / require_gps: สวิตช์ตรวจรายจุด หน้าจอคำนวณระยะเฉพาะจุดที่เปิดตรวจ GPS
            // ip_match (22 ธ.ค. 2569): IP ปัจจุบันของพนักงานตรงกับ Wi-Fi ของจุดหรือไม่ (null = จุดปิดตรวจ IP)
            // หน้าจอใช้แจ้งเตือนว่ายังไม่ได้เชื่อมต่อ Wi-Fi บริษัทก่อนกด check in · ตอบเป็นค่าจริงเท็จ ไม่เปิดเผย IP
            'checkin_locations' => AttendanceRecorder::checkinLocations($employee)->map(fn (OfficeLocation $l) => [
                'id' => $l->id,
                'name' => $l->name,
                'latitude' => $l->latitude,
                'longitude' => $l->longitude,
                'radius_m' => $l->radius_m,
                'require_ip' => $l->require_ip,
                'require_gps' => $l->require_gps,
                'ip_match' => $l->require_ip ? app(WifiAddressMatcher::class)->matches($l->wifi_ip, $request->ip()) : null,
            ])->values()->all(),
        ];

        return ['data' => $attendance ? new AttendanceResource($attendance) : null, 'meta' => $meta];
    }

    /** ตอบ 201 เสมอ รวมกรณีเติมแถวว่างที่คำขอแก้เวลาสร้างไว้ เพื่อให้หน้าจอตรวจผลแบบเดียว */
    public function checkIn(Request $request): JsonResponse
    {
        // ไม่รับเวลาจากเครื่องพนักงาน ช่องเวลาที่ส่งมาจะถูกละเลย (test-plan L9)
        $data = $this->validateCoordinates($request);

        $attendance = AttendanceRecorder::checkIn(
            $request->user(),
            isset($data['latitude']) ? (float) $data['latitude'] : null,
            isset($data['longitude']) ? (float) $data['longitude'] : null,
            $request->ip(),
        );

        $message = match ($attendance->status) {
            Attendance::LATE => 'check in สำเร็จ (สาย)',
            Attendance::ABSENT_HALF_MORNING => 'check in สำเร็จ (นับเป็นขาดครึ่งเช้า)',
            Attendance::LEAVE_HALF_MORNING => 'check in สำเร็จ (ลาครึ่งเช้า)',
            default => 'check in สำเร็จ',
        };

        return (new AttendanceResource($attendance->load('location')))->additional(['message' => $message])
            ->response()->setStatusCode(201);
    }

    public function checkOut(Request $request): AttendanceResource
    {
        $data = $request->validate([
            'reason' => ['nullable', 'string', 'max:1000'],
        ], ['reason.*' => 'เหตุผลออกก่อนเวลายาวได้ไม่เกิน 1000 ตัวอักษร']);

        $attendance = AttendanceRecorder::checkOut($request->user(), $data['reason'] ?? null);

        return (new AttendanceResource($attendance->load('location')))->additional([
            'message' => $attendance->is_early_leave ? 'check out สำเร็จ (ออกก่อนเวลา)' : 'check out สำเร็จ',
        ]);
    }

    /**
     * เครื่องมือทดสอบ check in / check out แบบไม่บันทึกข้อมูล (SA, Admin, HR · 15 ธ.ค. 2569)
     * ใช้ IP จริงที่เซิร์ฟเวอร์เห็นและพิกัดที่ส่งมา (GPS ของเครื่อง หรือหมุดจำลองบนแผนที่)
     * Admin และ HR ทดสอบได้เฉพาะจุดของบริษัทตน (ADR-0006 ชั้นที่ 2) · Super admin เลือกบริษัทได้
     */
    public function test(Request $request): array
    {
        $data = $this->validateCoordinates($request, ['company_id' => ['nullable', 'integer', 'exists:companies,id']]);
        /** @var User $user */
        $user = $request->user();

        $companyId = $user->isSuperAdmin() && isset($data['company_id']) ? (int) $data['company_id'] : $user->companyId();
        if ($companyId === null) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', ['company_id' => ['กรุณาเลือกบริษัทที่ต้องการทดสอบ']]);
        }
        if (! $user->isSuperAdmin() && isset($data['company_id']) && (int) $data['company_id'] !== $companyId) {
            throw new ApiException(403, 'FORBIDDEN', 'ท่านทดสอบได้เฉพาะจุด check in ของบริษัทตนเอง');
        }

        return ['data' => AttendanceRecorder::simulate(
            $user,
            $companyId,
            isset($data['latitude']) ? (float) $data['latitude'] : null,
            isset($data['longitude']) ? (float) $data['longitude'] : null,
            $request->ip(),
        )];
    }

    /** @return array{latitude?: numeric-string|float, longitude?: numeric-string|float, company_id?: int} */
    private function validateCoordinates(Request $request, array $extra = []): array
    {
        return $request->validate([
            'latitude' => ['nullable', 'numeric', 'between:-90,90'],
            'longitude' => ['nullable', 'numeric', 'between:-180,180'],
            ...$extra,
        ], [
            'company_id.*' => 'ไม่พบบริษัทที่เลือก',
            'latitude.*' => 'พิกัด latitude ไม่ถูกต้อง',
            'longitude.*' => 'พิกัด longitude ไม่ถูกต้อง',
        ]);
    }

    /** ประวัติลงเวลาของตนเองพร้อมสรุปการสายของปี */
    public function mine(Request $request): AnonymousResourceCollection
    {
        $data = $request->validate([
            'year' => ['nullable', 'integer', 'between:2000,2100'],
            'month' => ['nullable', 'integer', 'between:1,12'],
        ], ['year.*' => 'ปีไม่ถูกต้อง', 'month.*' => 'เดือนต้องอยู่ระหว่าง 1–12']);

        /** @var User $user */
        $user = $request->user();
        $employee = $user->employee?->loadMissing(['org', 'employment']);
        if ($employee === null) {
            throw new ApiException(409, 'NO_EMPLOYEE_RECORD', 'บัญชีนี้ยังไม่ผูกกับข้อมูลพนักงาน กรุณาติดต่อฝ่ายบุคคล');
        }
        $year = (int) ($data['year'] ?? now()->year);

        $records = Attendance::with(['location', 'corrections'])
            ->where('employee_id', $employee->id)
            ->whereYear('work_date', $year)
            ->when(isset($data['month']), fn (Builder $q) => $q->whereMonth('work_date', $data['month']))
            ->orderByDesc('work_date')
            ->get();

        ['setting' => $setting] = AttendanceRecorder::rulesFor($employee);

        return AttendanceResource::collection($records)->additional([
            'meta' => [
                'year_summary' => AttendanceRecorder::yearSummary($employee, $year, $setting),
                'leave_days' => $this->myLeaveDays($employee, $year, isset($data['month']) ? (int) $data['month'] : null),
            ],
        ]);
    }

    /**
     * วันลาที่อนุมัติแล้วของตนเอง กระจายรายวัน ให้ปฏิทินหน้าลงเวลาแสดงสถานะ "ลา" (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan ML1)
     * นับวันแบบเดียวกับการหักโควตา (LeaveDays::chargeableDates): ข้ามวันหยุดตามปฏิทินของพนักงาน ยกเว้นประเภทที่นับรวมวันหยุด (ลาคลอด)
     * ใบที่ยังรออนุมัติหรือขอเหตุผลเพิ่มไม่นับ เพราะยังไม่ใช่การลาจริง
     *
     * @return list<array<string, mixed>>
     */
    private function myLeaveDays(Employee $employee, int $year, ?int $month): array
    {
        $from = Carbon::create($year, $month ?? 1, 1)->startOfDay();
        $to = ($month !== null ? $from->copy()->endOfMonth() : $from->copy()->endOfYear())->startOfDay();

        $leaves = LeaveRequest::with('leaveType')
            ->where('employee_id', $employee->id)
            ->where('status', LeaveRequest::APPROVED)
            ->where('start_date', '<=', $to->toDateString())
            ->where('end_date', '>=', $from->toDateString())
            ->orderBy('start_date')
            ->get();
        if ($leaves->isEmpty()) {
            return [];
        }
        $holidays = LeaveService::holidays($employee, $from, $to);

        return $leaves->flatMap(function (LeaveRequest $leave) use ($from, $to, $holidays) {
            $dates = LeaveDays::chargeableDates($leave->start_date->max($from), $leave->end_date->min($to), $holidays, (bool) $leave->leaveType?->counts_holidays);

            return array_map(fn (string $date) => [
                'date' => $date,
                'leave_request_id' => $leave->id,
                'leave_type' => $leave->leaveType?->name,
                'period' => $leave->period,
                'start_time' => $leave->start_time !== null ? substr((string) $leave->start_time, 0, 5) : null,
                'end_time' => $leave->end_time !== null ? substr((string) $leave->end_time, 0, 5) : null,
            ], $dates);
        })->sortBy('date')->values()->all();
    }

    /** ดูการลงเวลาของทุกคน (HR, Admin, Super admin) และของทีมตน (Lead) */
    public function index(Request $request): AnonymousResourceCollection
    {
        $data = $request->validate([
            'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:date_from'],
            'status' => ['nullable', Rule::in(Attendance::STATUSES)],
            'exempt' => ['nullable', 'boolean'],
            'employee_id' => ['nullable', 'integer'],
            'company_id' => ['nullable', 'integer'],
            'team_id' => ['nullable', 'integer'],
            'q' => ['nullable', 'string', 'max:100'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
            // ส่งทุกแถวในช่วงวันที่ในหน้าเดียว (หน้าลงเวลาพนักงานไม่แบ่งหน้า · ผู้ใช้สั่ง 22 ธ.ค. 2569)
            'all' => ['nullable', 'boolean'],
        ], [
            'date_from.*' => 'วันที่เริ่มต้องเป็นรูปแบบ YYYY-MM-DD',
            'date_to.*' => 'วันที่สิ้นสุดต้องเป็นรูปแบบ YYYY-MM-DD และไม่ก่อนวันที่เริ่ม',
            'status.in' => 'สถานะต้องเป็น on_time, late, absent_half_morning หรือ leave_half_morning',
        ]);

        // ไม่ระบุช่วงวันที่ ใช้วันนี้ เพื่อไม่ดึงข้อมูลทั้งปีโดยไม่ตั้งใจ
        $from = $data['date_from'] ?? $data['date_to'] ?? now()->toDateString();
        $to = $data['date_to'] ?? $from;

        $query = Attendance::query()
            ->visibleTo($request->user())
            ->with(self::RELATIONS)
            ->whereNotNull('check_in')
            ->whereDate('work_date', '>=', $from)->whereDate('work_date', '<=', $to)
            ->when(isset($data['status']), fn (Builder $q) => $q->where('status', $data['status']))
            ->when(isset($data['exempt']), fn (Builder $q) => $request->boolean('exempt')
                ? $q->whereNotNull('exception_note')->where('exception_note', '!=', '')
                : $q->where(fn (Builder $w) => $w->whereNull('exception_note')->orWhere('exception_note', '')))
            ->when(isset($data['employee_id']), fn (Builder $q) => $q->where('employee_id', $data['employee_id']))
            ->when(isset($data['company_id']), fn (Builder $q) => $q->whereHas('employee.org', fn (Builder $o) => $o->where('company_id', $data['company_id'])))
            ->when(isset($data['team_id']), fn (Builder $q) => $q->whereHas('employee.org', fn (Builder $o) => $o->where('team_id', $data['team_id'])))
            // จัดกลุ่มเงื่อนไข OR ไว้ใน where ซ้อน เพื่อไม่ให้หลุดออกจากเงื่อนไขผูกกับแถวพนักงาน
            ->when(isset($data['q']), fn (Builder $q) => $q->whereHas('employee', fn (Builder $e) => $e->where(fn (Builder $w) => $w
                ->where('employee_code', 'like', EmployeeProfile::likeTerm($data['q']))
                // ชื่อ นามสกุล ชื่อเล่น และชื่อเต็ม ทั้งไทยและอังกฤษ (test-plan NS1)
                ->orWhereHas('profile', fn (Builder $p) => $p->matchingName($data['q'])))))
            ->orderByDesc('work_date')->orderBy('check_in');
        // all=1: หน้าเดียวขนาดเท่าจำนวนแถวทั้งหมด จึงคงรูปแบบ response (meta การแบ่งหน้า) เดิมไว้ให้ผู้เรียกอื่น
        $perPage = $request->boolean('all') ? max(1, (clone $query)->count()) : $request->integer('per_page', 20);
        $records = $query->paginate($perPage);

        // สายสะสมและขาดครึ่งเช้า (เข้าตั้งแต่ late_threshold) รายปี ไม่รวมที่ยกเว้น ของพนักงานในหน้านี้
        // ปีตามวันที่สิ้นสุดที่ดู · ใช้ query เดียวแบบ group ตามพนักงานและสถานะ
        $year = Carbon::parse($to)->year;
        $yearCounts = Attendance::query()
            ->whereIn('employee_id', $records->getCollection()->pluck('employee_id')->unique()->all())
            ->whereYear('work_date', $year)
            ->whereIn('status', [Attendance::LATE, Attendance::ABSENT_HALF_MORNING])
            ->where(fn (Builder $w) => $w->whereNull('exception_note')->orWhere('exception_note', ''))
            ->selectRaw('employee_id, status, COUNT(*) as total')->groupBy('employee_id', 'status')
            ->get();
        $countsOf = fn (string $status) => $yearCounts->where('status', $status)
            ->mapWithKeys(fn ($row) => [$row->employee_id => (int) $row->total]);
        $lateCounts = $countsOf(Attendance::LATE);
        $absentCounts = $countsOf(Attendance::ABSENT_HALF_MORNING);

        // กติกาจำนวนครั้งสายของบริษัทผู้ดู (Super admin ที่ไม่ได้กรองบริษัท ใช้บริษัทของตน)
        $companyId = isset($data['company_id']) && $request->user()->isSuperAdmin() ? (int) $data['company_id'] : $request->user()->companyId();
        $setting = $companyId !== null ? SystemSetting::forCompany($companyId) : null;

        // แถวที่ไม่อยู่ในตาราง ATTENDANCE (ไม่ต้องลงเวลา ลา ขาดงาน) ส่งเมื่อไม่ได้กรองสถานะ
        $withDayRows = ! isset($data['status']) && ! isset($data['exempt']);
        $notRequired = $withDayRows ? self::notRequiredRows($request->user(), $data, $from, $to) : [];

        return AttendanceResource::collection($records)->additional(['meta' => [
            'date_from' => $from,
            'date_to' => $to,
            'late_year' => $year,
            'late_count_ytd' => (object) $lateCounts->all(),
            'absent_half_morning_ytd' => (object) $absentCounts->all(),
            'late_count_limit' => $setting?->late_count_limit,
            // วันลาที่อนุมัติแล้ว ให้หน้าลงเวลาพนักงานแสดงและนับสถานะ "ลา" · วันที่ส่งเป็นไม่ต้องลงเวลาแล้วไม่ส่งซ้ำ
            'leaves' => $withDayRows ? self::leaveRows($request->user(), $data, $from, $to, $notRequired) : [],
            // วันขาดงาน (ไม่มีการลงเวลาเลยทั้งวัน) คำนวณจากข้อมูล ไม่ได้เก็บในตาราง ATTENDANCE (er-diagram.md จ.1 ข้อ A1 ยังเป็นข้อเสนอ)
            'absences' => $withDayRows ? self::absentRows($request->user(), $data, $from, $to) : [],
            // วันทำงานของพนักงานที่ไม่ต้องลงเวลา (ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan RA6)
            'not_required' => $notRequired,
        ]]);
    }

    /** ขอบเขตบริษัทตาม role และตัวกรองพนักงาน (บริษัท ทีม พนักงาน คำค้น) ที่แถวลาและแถวขาดงานใช้ร่วมกัน */
    private static function scopeEmployees(Builder $employees, User $actor, array $data): Builder
    {
        return $employees->visibleTo($actor)
            ->when(isset($data['employee_id']), fn (Builder $q) => $q->whereKey($data['employee_id']))
            ->when(isset($data['company_id']), fn (Builder $q) => $q->whereHas('org', fn (Builder $o) => $o->where('company_id', $data['company_id'])))
            ->when(isset($data['team_id']), fn (Builder $q) => $q->whereHas('org', fn (Builder $o) => $o->where('team_id', $data['team_id'])))
            ->when(isset($data['q']), fn (Builder $q) => $q->where(fn (Builder $w) => $w
                ->where('employee_code', 'like', EmployeeProfile::likeTerm($data['q']))
                ->orWhereHas('profile', fn (Builder $p) => $p->matchingName($data['q']))));
    }

    /**
     * พนักงานในขอบเขตที่มีรอบการจ้างคาบเกี่ยวช่วงวันที่ (ผู้ไม่มีรอบการจ้างนับเมื่อสถานะยังทำงานอยู่ เหมือน Dashboard)
     *
     * @return Collection<int, Employee>
     */
    private static function employedBetween(User $actor, array $data, string $from, string $to): Collection
    {
        return self::scopeEmployees(Employee::query(), $actor, $data)
            ->where(fn (Builder $q) => $q
                ->whereHas('periods', fn (Builder $p) => $p->whereDate('start_date', '<=', $to)
                    ->where(fn (Builder $end) => $end->whereNull('end_date')->orWhereDate('end_date', '>=', $from)))
                ->orWhere(fn (Builder $none) => $none->doesntHave('periods')->where('status', Employee::STATUS_ACTIVE)))
            ->with(['profile', 'user.role', 'employment', 'org.team', 'periods'])
            ->get();
    }

    /** ต้องลงเวลาหรือไม่ (ไม่ใช่ Work From Home และไม่ได้ยกเว้นการลงเวลา) เกณฑ์เดียวกับ Dashboard */
    private static function mustAttend(Employee $employee): bool
    {
        return $employee->org?->requiresAttendance() ?? true;
    }

    /** วันนั้นอยู่ในรอบการจ้างของพนักงาน */
    private static function employedOn(Employee $employee, string $iso): bool
    {
        return $employee->periods->isEmpty() || $employee->periods->contains(fn ($p) => $p->start_date->format('Y-m-d') <= $iso
            && ($p->end_date === null || $p->end_date->format('Y-m-d') >= $iso));
    }

    /** @return array<string, mixed> */
    private static function dayRow(string $prefix, Employee $employee, string $iso): array
    {
        return [
            'id' => $prefix.'-'.$employee->id.'-'.$iso,
            'employee' => [
                'id' => $employee->id,
                'employee_code' => $employee->employee_code,
                'name' => $employee->labelName(),
                'team' => $employee->org?->team?->name,
                'is_intern' => $employee->hasInternLabel(),
            ],
            'work_date' => $iso,
        ];
    }

    /**
     * ล่าสุดก่อนเหมือนแถวการลงเวลา แล้วตามรหัสพนักงาน
     *
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    private static function latestFirst(array $rows): array
    {
        usort($rows, fn (array $a, array $b) => [$b['work_date'], $a['employee']['employee_code']] <=> [$a['work_date'], $b['employee']['employee_code']]);

        return $rows;
    }

    /**
     * แถวรายวันของพนักงานที่ไม่ต้องลงเวลา (ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan RA6) ใช้เกณฑ์เดียวกับ Dashboard:
     * มีการ check in แล้วแสดงแถวการลงเวลาตามปกติ · มีใบลาที่อนุมัติแล้วยังเป็นไม่ต้องลงเวลา
     * เฉพาะวันทำงานในรอบการจ้างถึงวันนี้ · วันนี้นับทันที ไม่ต้องรอเวลาเลิกงานแบบขาดงาน
     *
     * @return list<array<string, mixed>>
     */
    private static function notRequiredRows(User $actor, array $data, string $from, string $to): array
    {
        $rangeStart = Carbon::parse($from)->startOfDay();
        $rangeEnd = Carbon::parse(min($to, now()->toDateString()))->startOfDay();
        if ($rangeEnd->lt($rangeStart)) {
            return [];
        }
        $endIso = $rangeEnd->toDateString();

        $employees = self::employedBetween($actor, $data, $from, $endIso)->reject(fn (Employee $e) => self::mustAttend($e));
        if ($employees->isEmpty()) {
            return [];
        }
        $checkedIn = Attendance::whereIn('employee_id', $employees->pluck('id')->all())
            ->whereNotNull('check_in')
            ->whereDate('work_date', '>=', $from)->whereDate('work_date', '<=', $endIso)
            ->get(['employee_id', 'work_date'])
            ->mapWithKeys(fn (Attendance $a) => [$a->employee_id.'|'.$a->work_date->format('Y-m-d') => true]);

        $rows = [];
        foreach ($employees as $employee) {
            $holidays = LeaveService::holidays($employee, $rangeStart, $rangeEnd);
            for ($day = $rangeStart->copy(); $day->lte($rangeEnd); $day->addDay()) {
                $iso = $day->toDateString();
                if ($day->isWeekend() || isset($holidays[$iso]) || isset($checkedIn[$employee->id.'|'.$iso]) || ! self::employedOn($employee, $iso)) {
                    continue;
                }
                $rows[] = self::dayRow('not-required', $employee, $iso);
            }
        }

        return self::latestFirst($rows);
    }

    /**
     * แถวขาดงานรายวัน (ผู้ใช้กำหนด 22 ธ.ค. 2569 · test-plan AB1): วันทำงานที่พนักงานไม่มีการลงเวลาเลย
     * แยกจากขาดครึ่งเช้า (check in หลัง late_threshold) · ไม่นับเมื่อ:
     * - เสาร์-อาทิตย์ หรือวันหยุดในปฏิทินของพนักงาน
     * - ไม่ต้องลงเวลา (Work From Home หรือยกเว้นการลงเวลา) · อยู่นอกรอบการจ้าง (ก่อนเริ่มงาน หลังลาออก)
     * - มีใบลาที่อนุมัติแล้วครอบวันนั้น (รวมลาครึ่งวันหรือรายชั่วโมง · ใบลารออนุมัติยังนับขาดงาน)
     * - อยู่ในช่วงที่ Super admin ล้างข้อมูลการลงเวลา (ATTENDANCE_PURGE_RANGE · 22 ธ.ค. 2569 test-plan AP8–AP10)
     * - วันในอนาคต และวันนี้ก่อนเวลาเลิกงานของบริษัท (SYSTEM_SETTING.work_end) เพราะยังมา check in ได้
     *
     * @return list<array<string, mixed>>
     */
    private static function absentRows(User $actor, array $data, string $from, string $to): array
    {
        $now = now();
        $todayIso = $now->toDateString();
        $rangeStart = Carbon::parse($from)->startOfDay();
        $rangeEnd = Carbon::parse(min($to, $todayIso))->startOfDay();
        if ($rangeEnd->lt($rangeStart)) {
            return [];
        }
        $endIso = $rangeEnd->toDateString();

        $employees = self::employedBetween($actor, $data, $from, $endIso)->filter(fn (Employee $e) => self::mustAttend($e));
        if ($employees->isEmpty()) {
            return [];
        }
        $ids = $employees->pluck('id')->all();

        // แถวที่มีเวลาเข้าหรือออกอย่างใดอย่างหนึ่งถือว่าลงเวลาแล้ว (แถวว่างของคำขอแก้เวลาที่ยังไม่อนุมัติยังนับขาดงาน)
        $attended = Attendance::whereIn('employee_id', $ids)
            ->where(fn (Builder $w) => $w->whereNotNull('check_in')->orWhereNotNull('check_out'))
            ->whereDate('work_date', '>=', $from)->whereDate('work_date', '<=', $endIso)
            ->get(['employee_id', 'work_date'])
            ->mapWithKeys(fn (Attendance $a) => [$a->employee_id.'|'.$a->work_date->format('Y-m-d') => true]);
        $leaves = LeaveRequest::whereIn('employee_id', $ids)->where('status', LeaveRequest::APPROVED)
            ->whereDate('start_date', '<=', $endIso)->whereDate('end_date', '>=', $from)
            ->get(['employee_id', 'start_date', 'end_date'])
            ->groupBy('employee_id');
        // ช่วงที่ Super admin ล้างข้อมูลการลงเวลา ไม่นับขาดงาน (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan AP8–AP10)
        $purges = AttendancePurgeRange::whereDate('date_to', '>=', $from)
            ->where(fn (Builder $w) => $w->whereNull('date_from')->orWhereDate('date_from', '<=', $endIso))
            ->get();

        // วันนี้นับขาดงานเมื่อพ้นเวลาเลิกงานของบริษัทแล้ว · บริษัทที่ยังไม่ตั้งกติกาไม่นับวันนี้
        $pastWorkEnd = [];
        $todayCounts = function (Employee $e) use (&$pastWorkEnd, $now): bool {
            $companyId = $e->org?->company_id;
            if ($companyId === null) {
                return false;
            }
            if (! array_key_exists($companyId, $pastWorkEnd)) {
                $setting = SystemSetting::forCompany($companyId);
                $pastWorkEnd[$companyId] = $setting !== null && ! LateRule::beforeOpen($now, $setting->work_end);
            }

            return $pastWorkEnd[$companyId];
        };

        $rows = [];
        foreach ($employees as $employee) {
            $holidays = LeaveService::holidays($employee, $rangeStart, $rangeEnd);
            $employeeLeaves = $leaves->get($employee->id, collect());
            for ($day = $rangeStart->copy(); $day->lte($rangeEnd); $day->addDay()) {
                $iso = $day->toDateString();
                if ($day->isWeekend() || isset($holidays[$iso]) || isset($attended[$employee->id.'|'.$iso])) {
                    continue;
                }
                if ($iso === $todayIso && ! $todayCounts($employee)) {
                    continue;
                }
                if (! self::employedOn($employee, $iso)) {
                    continue;
                }
                if ($employeeLeaves->contains(fn (LeaveRequest $l) => $l->start_date->format('Y-m-d') <= $iso && $l->end_date->format('Y-m-d') >= $iso)) {
                    continue;
                }
                if ($purges->contains(fn (AttendancePurgeRange $p) => $p->covers($employee->id, $employee->org?->company_id, $iso))) {
                    continue;
                }
                $rows[] = self::dayRow('absent', $employee, $iso);
            }
        }

        return self::latestFirst($rows);
    }

    /**
     * แถวลารายวันของใบลาที่อนุมัติแล้วในช่วงวันที่ (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan AL1)
     * ขอบเขตและตัวกรอง (บริษัท ทีม พนักงาน คำค้น) เหมือนแถวการลงเวลา · วันที่นับเป็นวันลาใช้ LeaveDays::chargeableDates
     * กับปฏิทินวันหยุดของพนักงาน (ข้ามเสาร์-อาทิตย์และวันหยุด ยกเว้นประเภทลาที่นับวันหยุด) จึงตรงกับวันที่ถูกหักโควตา
     * วันที่พนักงานลงเวลาแล้ว (เช่น ลาครึ่งวันแล้วมาทำงาน) ไม่ส่งซ้ำ เพราะมีแถวการลงเวลาแสดงอยู่แล้ว
     * วันที่อยู่ใน $notRequired แล้วไม่ส่งซ้ำ (ไม่ต้องลงเวลามาก่อนลา เหมือน Dashboard · test-plan RA6)
     *
     * @param  list<array<string, mixed>>  $notRequired
     * @return list<array<string, mixed>>
     */
    private static function leaveRows(User $actor, array $data, string $from, string $to, array $notRequired): array
    {
        $leaves = LeaveRequest::query()
            ->with(['leaveType', 'employee.profile', 'employee.user.role', 'employee.employment', 'employee.org.team'])
            ->where('status', LeaveRequest::APPROVED)
            ->whereDate('start_date', '<=', $to)->whereDate('end_date', '>=', $from)
            ->whereHas('employee', fn (Builder $e) => self::scopeEmployees($e, $actor, $data))
            ->orderBy('start_date')
            ->get();
        if ($leaves->isEmpty()) {
            return [];
        }

        $attended = Attendance::whereIn('employee_id', $leaves->pluck('employee_id')->unique()->all())
            ->whereNotNull('check_in')
            ->whereDate('work_date', '>=', $from)->whereDate('work_date', '<=', $to)
            ->get(['employee_id', 'work_date'])
            ->mapWithKeys(fn (Attendance $a) => [$a->employee_id.'|'.$a->work_date->format('Y-m-d') => true])->all();
        foreach ($notRequired as $row) {
            $attended[$row['employee']['id'].'|'.$row['work_date']] = true;
        }

        $rangeStart = Carbon::parse($from);
        $rangeEnd = Carbon::parse($to);
        $rows = [];
        foreach ($leaves as $leave) {
            $employee = $leave->employee;
            $start = $leave->start_date->max($rangeStart);
            $end = $leave->end_date->min($rangeEnd);
            $holidays = LeaveService::holidays($employee, $start, $end);
            foreach (LeaveDays::chargeableDates($start, $end, $holidays, (bool) $leave->leaveType?->counts_holidays) as $date) {
                if (isset($attended[$employee->id.'|'.$date])) {
                    continue;
                }
                $rows[] = [
                    'id' => 'leave-'.$leave->id.'-'.$date,
                    'leave_request_id' => $leave->id,
                    'employee' => [
                        'id' => $employee->id,
                        'employee_code' => $employee->employee_code,
                        'name' => $employee->labelName(),
                        'team' => $employee->org?->team?->name,
                        'is_intern' => $employee->hasInternLabel(),
                    ],
                    'work_date' => $date,
                    'leave_type' => $leave->leaveType?->name,
                    'leave_type_en' => $leave->leaveType?->name_en,
                    'period' => $leave->period,
                    'start_time' => $leave->start_time ? substr((string) $leave->start_time, 0, 5) : null,
                    'end_time' => $leave->end_time ? substr((string) $leave->end_time, 0, 5) : null,
                ];
            }
        }

        return self::latestFirst($rows);
    }

    public function show(Request $request, int $attendance): AttendanceResource
    {
        return new AttendanceResource(
            Attendance::query()->visibleTo($request->user())->with([...self::RELATIONS, 'corrections'])->findOrFail($attendance)
        );
    }

    /** ยกเว้นการสาย (test-plan L7, L13, L14) */
    public function exempt(Request $request, int $attendance): AttendanceResource
    {
        $target = Attendance::query()->visibleTo($request->user())->with([...self::RELATIONS, 'employee.org'])->findOrFail($attendance);
        /** @var User $actor */
        $actor = $request->user();

        if ($target->employee_id === $actor->employee_id) {
            throw new ApiException(403, 'CANNOT_DECIDE_SELF', 'ไม่สามารถยกเว้นการสายของตนเองได้');
        }
        $targetRole = $target->employee->user?->roleCode();
        if (! $actor->isSuperAdmin() && $targetRole !== null && ! in_array($targetRole, RoleCatalog::GENERAL_ROLES, true)) {
            throw new ApiException(403, 'FORBIDDEN', 'ท่านยกเว้นการสายได้เฉพาะพนักงานที่มีบทบาท Employee หรือ Lead');
        }

        // ER: หลังเวลาตัดขาดครึ่งเช้ายกเว้นได้เฉพาะเหตุสุดวิสัยและต้องกรอกเหตุผล (L14) · สายก่อนเวลานั้นไม่บังคับ
        $afterCutoff = $target->status === Attendance::ABSENT_HALF_MORNING;
        $data = $request->validate([
            'reason' => [$afterCutoff ? 'required' : 'nullable', 'string', 'max:1000'],
        ], [
            'reason.required' => 'การเข้างานหลังเวลาตัดขาดครึ่งเช้า ยกเว้นได้เฉพาะเหตุสุดวิสัย กรุณากรอกเหตุผล',
            'reason.max' => 'เหตุผลยาวได้ไม่เกิน 1000 ตัวอักษร',
        ]);
        $reason = trim((string) ($data['reason'] ?? ''));
        if ($afterCutoff && $reason === '') {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', ['reason' => ['กรุณากรอกเหตุผลเหตุสุดวิสัย']]);
        }

        // exception_note ที่ไม่ว่างคือเครื่องหมายว่ายกเว้นแล้ว จึงใส่ข้อความแทนเมื่อไม่ได้ระบุเหตุผล
        AttendanceRecorder::exempt($target, $reason !== '' ? $reason : 'ยกเว้นการสายโดยไม่ระบุเหตุผล', $actor);

        return (new AttendanceResource($target->fresh(self::RELATIONS)))->additional(['message' => 'ยกเว้นการสายแล้ว']);
    }
}
