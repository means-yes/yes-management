<?php

namespace Database\Seeders;

use App\Models\ApprovalLog;
use App\Models\Employee;
use App\Models\EmployeeOrg;
use App\Models\EmployeeProfile;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\LeaveQuota;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\OfficeLocation;
use App\Models\Position;
use App\Models\SystemSetting;
use App\Models\Team;
use App\Models\User;
use App\Support\Employees\SensitiveNumber;
use App\Support\Leave\LeaveDays;
use App\Support\Leave\LeaveService;
use App\Support\LeaveQuota\QuotaManager;
use Carbon\CarbonInterface;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;

/**
 * ข้อมูลใบลาสมมติ (Feature 5, 6, 7) สำหรับทดสอบหน้าใบลา ปฏิทินทีม การลาซ้อน และกล่องรออนุมัติ
 * - เพื่อนร่วม "ทีม Dev" สมมติ 3 คน (YES931–YES933 บัญชีสร้างใน EmployeeAccountSeeder สถานะรอตั้งรหัสผ่าน) พร้อมใบลาช่วง 2–5 สัปดาห์ข้างหน้า
 * - ใบลาของ lead@example.com และ hr@example.com ครบทุกสถานะ (employee@example.com อยู่ระหว่างทดลองงาน โควตาเป็น 0)
 * วันที่นับจากวันที่รัน · รันซ้ำไม่สร้างเพิ่ม (dev.bat รัน seed ทุกครั้ง) · ชื่อและเลขบัตรเป็นข้อมูลสมมติทั้งหมด
 */
class LeaveSeeder extends Seeder
{
    private const MARK = '(ข้อมูลสมมติ)';

    /** @var array<string, int> */
    private array $types = [];

    private ?User $approver = null;

    private CarbonInterface $today;

    public function run(): void
    {
        $this->types = LeaveType::pluck('id', 'name')->all();
        $this->approver = User::whereHas('employee', fn ($q) => $q->where('employee_code', 'YES901'))->first();
        $this->today = now('Asia/Bangkok')->startOfDay();
        $lead = Employee::where('employee_code', 'YES904')->with('org')->first();
        $team = $lead?->org?->team_id !== null ? Team::find($lead->org->team_id) : null;

        foreach (['พักร้อน', 'ลากิจ', 'ลาป่วย'] as $name) {
            if (! isset($this->types[$name])) {
                $this->command?->warn("ข้ามใบลาสมมติ: ยังไม่มีประเภทลา {$name} (รัน SettingsSeeder ก่อน)");

                return;
            }
        }
        if ($this->approver === null || $team === null || SystemSetting::forCompany($team->company_id) === null) {
            $this->command?->warn('ข้ามใบลาสมมติ: ยังไม่มีบัญชี Super admin ทีม Dev หรือกติกาของบริษัท');

            return;
        }

        $this->addTeammates($team);
        $this->addOwnLeaves('YES904');
        $this->addOwnLeaves('YES903');
    }

    /** เพื่อนร่วมทีมสมมติ: ลาคนละช่วงกัน (ไม่ละเมิดกติกาห้ามลาซ้อน) ยกเว้นลาป่วยที่ลาซ้อนได้ */
    private function addTeammates(Team $team): void
    {
        // [รหัส, ชื่อ, นามสกุล, คำนำหน้า, เพศ, [[ประเภท, เริ่มอีก n วันทำการ, จำนวนวันทำการ, period, สถานะ, เหตุผล]]]
        $people = [
            ['YES931', 'มานะ', 'ร่วมทีม', 'นาย', 'male', [
                ['พักร้อน', 10, 3, 'full', LeaveRequest::APPROVED, 'ไปเที่ยวต่างจังหวัดกับครอบครัว'],
                ['ลากิจ', 22, 1, 'am', LeaveRequest::PENDING, 'ติดต่อธนาคาร'],
            ]],
            ['YES932', 'ปิติ', 'ร่วมทีม', 'นาย', 'male', [
                ['ลากิจ', 14, 1, 'full', LeaveRequest::APPROVED, 'ย้ายที่พัก'],
                ['ลาป่วย', 10, 1, 'full', LeaveRequest::APPROVED, 'ไข้หวัด'],
                ['พักร้อน', 18, 2, 'full', LeaveRequest::PENDING, 'งานแต่งงานญาติ'],
            ]],
            ['YES933', 'ชูใจ', 'ร่วมทีม', 'นางสาว', 'female', [
                ['พักร้อน', 24, 2, 'full', LeaveRequest::APPROVED, 'พักผ่อนประจำปี'],
                ['ลากิจ', 16, 1, 'pm', LeaveRequest::PENDING, 'ไปรับเอกสารราชการ'],
            ]],
        ];

        $position = Position::where('company_id', $team->company_id)->where('name', 'Web Developer')->value('id')
            ?? Position::where('company_id', $team->company_id)->value('id');
        $setting = SystemSetting::forCompany($team->company_id);

        foreach ($people as [$code, $first, $last, $prefix, $gender, $leaves]) {
            $employee = Employee::firstOrCreate(['employee_code' => $code], ['status' => Employee::STATUS_ACTIVE]);
            EmployeeOrg::firstOrCreate(['employee_id' => $employee->id], [
                'company_id' => $team->company_id, 'team_id' => $team->id, 'position_id' => $position,
                'location_id' => OfficeLocation::where('company_id', $team->company_id)->orderBy('id')->value('id'),
                'job_level' => 'staff', 'start_date' => '2025-01-06',
            ]);
            $nationalId = '19999'.str_pad(substr($code, 3), 8, '0', STR_PAD_LEFT);
            EmployeeProfile::firstOrCreate(['employee_id' => $employee->id], [
                'nationality_type' => EmployeeProfile::THAI, 'title_prefix' => $prefix,
                'first_name_th' => $first, 'last_name_th' => $last, 'first_name_en' => $first, 'last_name_en' => $last,
                'birth_date' => '1996-04-10', 'gender' => $gender,
                'national_id' => $nationalId, 'national_id_hash' => SensitiveNumber::nationalIdHash($nationalId),
            ]);
            // ทำงานเกิน 1 ปีแล้ว และเป็นพนักงานประจำ จึงมีสิทธิ์พักร้อน
            Employment::firstOrCreate(['employee_id' => $employee->id], [
                'employee_type' => 'permanent', 'employment_type' => 'monthly', 'manpower_type' => 'new',
                'work_in_time' => $setting->work_start, 'work_out_time' => $setting->work_end,
                'calendar_id' => Employment::whereHas('employee', fn ($q) => $q->where('employee_code', 'YES904'))->value('calendar_id'),
            ]);
            EmploymentPeriod::firstOrCreate(
                ['employee_id' => $employee->id, 'end_date' => null],
                ['company_id' => $team->company_id, 'start_date' => '2025-01-06'],
            );

            $this->seedLeaves($employee, $leaves);
        }
    }

    /** ใบลาของตนเองครบทุกสถานะ เพื่อดูประวัติ ความเห็น CEO แก้เหตุผล ยกเลิก และยื่นเต็มวันแทนครึ่งวัน */
    private function addOwnLeaves(string $code): void
    {
        $employee = Employee::where('employee_code', $code)->first();
        if ($employee === null || $employee->employment === null) {
            return;
        }

        $this->seedLeaves($employee, [
            // ผ่านมาแล้ว (ติดลบ = ย้อนหลัง n วันทำการ)
            ['ลาป่วย', -15, 1, 'full', LeaveRequest::APPROVED, 'ปวดท้อง พบแพทย์'],
            ['ลากิจ', -8, 1, 'am', LeaveRequest::APPROVED, 'ไปทำบัตรประชาชน'],
            ['พักร้อน', -5, 2, 'full', LeaveRequest::REJECTED, 'พักผ่อน', 'ตรงกับช่วงส่งมอบงาน กรุณาเลือกวันอื่น'],
            // ข้างหน้า
            ['ลากิจ', 6, 1, 'pm', LeaveRequest::NEED_REASON, 'ธุระส่วนตัว', 'กรุณาระบุรายละเอียดธุระเพิ่มเติม'],
            // วันที่ไม่ชนกับเพื่อนร่วมทีม · ใช้ลากิจ เพราะบัญชีทดสอบเริ่มงาน พ.ย. 2569 ยังไม่มีสิทธิ์พักร้อน
            ['ลากิจ', 28, 1, 'full', LeaveRequest::PENDING, 'พาครอบครัวไปทำธุระต่างจังหวัด'],
            ['ลาป่วย', 3, 1, 'full', LeaveRequest::CANCELLED, 'นัดตรวจสุขภาพ (เลื่อนนัดแล้ว)'],
        ]);
    }

    /** @param list<array{0: string, 1: int, 2: int, 3: string, 4: string, 5: string, 6?: string}> $leaves */
    private function seedLeaves(Employee $employee, array $leaves): void
    {
        // รันซ้ำไม่สร้างเพิ่ม: วันที่นับจากวันที่รัน จึงตรวจจากเครื่องหมายข้อมูลสมมติแทนการตรวจวันที่
        if (LeaveRequest::where('employee_id', $employee->id)->where('reason', 'like', '%'.self::MARK)->exists()) {
            return;
        }
        $employee->load(['employment', 'currentPeriod']);

        foreach ($leaves as $leave) {
            [$typeName, $offset, $length, $period, $status, $reason] = $leave;
            $comment = $leave[6] ?? null;
            $type = LeaveType::find($this->types[$typeName] ?? null);
            if ($type === null) {
                continue;
            }

            $start = $this->workday($offset);
            $end = $period === 'full' ? $this->workday($offset, $length - 1) : $start->copy();
            // ใบหนึ่งต้องอยู่ในปีเดียว (โควตาแยกรายปี)
            if ($end->year !== $start->year) {
                $end = $start->copy();
            }
            $days = LeaveDays::count($start, $end, $period, LeaveService::holidays($employee, $start, $end), $type->counts_holidays);
            if ($days <= 0) {
                continue;
            }

            if ($status === LeaveRequest::APPROVED && ! $this->hasQuota($employee, $type, $start->year, $days)) {
                $this->command?->warn("ข้ามใบลาที่อนุมัติของ {$employee->employee_code}: โควตา {$typeName} ไม่พอ");

                continue;
            }

            $request = LeaveRequest::create([
                'employee_id' => $employee->id, 'leave_type_id' => $type->id,
                'approver_id' => in_array($status, [LeaveRequest::APPROVED, LeaveRequest::REJECTED], true) ? $this->approver->id : null,
                'start_date' => $start->toDateString(), 'end_date' => $end->toDateString(), 'period' => $period, 'days' => $days,
                'reason' => "{$reason} ".self::MARK, 'status' => $status,
            ]);

            $action = match ($status) {
                LeaveRequest::APPROVED => ApprovalLog::APPROVE,
                LeaveRequest::REJECTED => ApprovalLog::REJECT,
                LeaveRequest::NEED_REASON => ApprovalLog::ASK_REASON,
                default => null,
            };
            if ($action !== null) {
                ApprovalLog::create([
                    'actor_id' => $this->approver->id, 'request_type' => ApprovalLog::TYPE_LEAVE, 'request_id' => $request->id,
                    'action' => $action, 'comment' => $comment, 'acted_at' => $start->copy()->subDays(6)->setTime(10, 0),
                ]);
            }
        }
    }

    /** ใบที่อนุมัติแล้วหักโควตาเหมือนอนุมัติจริงใน Feature 7 */
    private function hasQuota(Employee $employee, LeaveType $type, int $year, float $days): bool
    {
        $quotaId = QuotaManager::forYear($employee, $year)->firstWhere('leave_type_id', $type->id)?->id;
        $quota = LeaveQuota::find($quotaId);
        if ($quota === null || $quota->remaining() < $days) {
            return false;
        }
        $quota->update(['used_days' => $quota->used_days + $days]);

        return true;
    }

    /** วันทำการที่ห่างจากวันนี้ n วันทำการ (ข้ามเสาร์-อาทิตย์) แล้วเลื่อนต่ออีก extra วันทำการ */
    private function workday(int $offset, int $extra = 0): Carbon
    {
        $date = Carbon::instance($this->today);
        $step = $offset >= 0 ? 1 : -1;
        for ($i = 0; $i < abs($offset); $i++) {
            do {
                $date->addDays($step);
            } while ($date->isWeekend());
        }
        while ($date->isWeekend()) {
            $date->addDay();
        }
        for ($i = 0; $i < $extra; $i++) {
            do {
                $date->addDay();
            } while ($date->isWeekend());
        }

        return $date;
    }
}
