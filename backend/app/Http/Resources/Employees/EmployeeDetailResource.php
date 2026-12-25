<?php

namespace App\Http\Resources\Employees;

use App\Models\Employee;
use App\Models\EmployeeAddress;
use App\Models\Employment;
use App\Support\Employees\EmployeeOptions;
use App\Support\Employees\EmployeeTypeConverter;
use App\Support\Employees\InternshipPeriod;
use App\Support\Employees\SensitiveNumber;
use App\Support\Employees\Tenure;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * ข้อมูลพนักงานครบ 3 หน้า (Feature 3) · โครงสร้างเดียวกับ body ของ POST /employees เพื่อให้หน้าแก้ไขนำไปเติมฟอร์มได้ทันที
 * เลขบัตรประชาชน หนังสือเดินทาง และใบขับขี่ส่งเฉพาะแบบปิดบัง (*_masked) ไม่ส่งเลขเต็ม
 *
 * @mixin Employee
 */
class EmployeeDetailResource extends JsonResource
{
    private bool $limited = false;

    /** มุมมองของ Lead: ตัดข้อมูลส่วนบุคคล (ติดต่อส่วนตัว ที่อยู่ ผู้ติดต่อฉุกเฉิน วันเกิด เลขเอกสาร) เหลือเฉพาะข้อมูลงาน */
    public function limited(bool $limited = true): static
    {
        $this->limited = $limited;

        return $this;
    }

    public function toArray(Request $request): array
    {
        $data = $this->full();
        if (! $this->limited) {
            return $data;
        }

        $data['profile'] = array_merge($data['profile'] ?? [], ['birth_date' => null, 'national_id_masked' => null, 'passport_no_masked' => null]);
        $data['contact'] = ['email' => $data['contact']['email'], 'work_phone' => $data['contact']['work_phone'],
            'personal_email' => null, 'personal_phone' => null, 'line_id' => null];
        $data['addresses'] = ['current' => null, 'registered' => null];
        $data['emergency_contacts'] = [];
        $data['employment']['license_no_masked'] = null;
        $data['limited'] = true;

        return $data;
    }

    /** @return array<string, mixed> */
    private function full(): array
    {
        $profile = $this->profile;
        $org = $this->org;
        $employment = $this->employment;
        $address = fn (string $type) => ($row = $this->addresses->firstWhere('address_type', $type))
            ? $row->only(['country', ...EmployeeAddress::FIELDS])
            : null;

        return [
            'id' => $this->id,
            'employee_code' => $this->employee_code,
            'status' => $this->status,
            'resignation' => EmployeeListResource::resignation($this->resource, request()),
            'account' => $this->user ? [
                'id' => $this->user->id,
                'email' => $this->user->email,
                'role_code' => $this->user->roleCode(),
                'status' => EmployeeListResource::accountStatus($this->resource),
            ] : null,
            'profile' => $profile ? [
                ...$profile->only(['nationality_type', 'nationality', 'title_prefix', 'first_name_th', 'last_name_th', 'first_name_en',
                    'last_name_en', 'nickname_th', 'nickname_en', 'university_name', 'gender']),
                // ชื่อเพศสำหรับหน้าโปรไฟล์ของตนเอง (Employee และ Lead เรียก GET /employees/options ไม่ได้)
                'gender_label' => EmployeeOptions::label(EmployeeOptions::GENDERS, $profile->gender),
                'birth_date' => $profile->birth_date?->format('Y-m-d'),
                'full_name_th' => $profile->fullNameTh(),
                'national_id_masked' => SensitiveNumber::mask($profile->national_id),
                'passport_no_masked' => SensitiveNumber::mask($profile->passport_no),
            ] : null,
            'contact' => [
                'email' => $this->user?->email,
                'work_phone' => $this->contact?->work_phone,
                'personal_email' => $this->contact?->personal_email,
                'personal_phone' => $this->contact?->personal_phone,
                'line_id' => $this->contact?->line_id,
            ],
            'addresses' => [
                'current' => $address(EmployeeAddress::CURRENT),
                'registered' => $address(EmployeeAddress::REGISTERED),
            ],
            'emergency_contacts' => $this->emergencyContacts->map->only(['first_name', 'last_name', 'relationship', 'phone'])->values(),
            'employment' => [
                'company_id' => $org?->company_id,
                'company_label' => $org?->company?->label(),
                'position_id' => $org?->position_id,
                'position_name' => $org?->position?->name,
                'team_id' => $org?->team_id,
                'team_name' => $org?->team?->name,
                'location_id' => $org?->location_id,
                'location_name' => $org?->location?->name,
                'work_place' => $org?->work_place ?? 'office',
                'work_place_label' => ($org?->work_place ?? 'office') === 'wfh' ? EmployeeOptions::WORK_PLACES['wfh'] : ($org?->company?->label() ?? EmployeeOptions::WORK_PLACES['office']),
                // ค่าที่ตั้งไว้ (ตั้ง false = ยกเว้นการลงเวลา) · requires_attendance = ผลจริงหลังรวมกติกา Work From Home ไม่ต้องลงเวลา
                'require_attendance' => $org?->require_attendance ?? true,
                'requires_attendance' => $org?->requiresAttendance() ?? true,
                'job_level' => $org?->job_level,
                'job_level_label' => EmployeeOptions::label(EmployeeOptions::JOB_LEVELS, $org?->job_level),
                'start_date' => $org?->start_date?->format('Y-m-d'),
                // อายุงาน {years, months, days} เฉพาะพนักงานประจำ (23 ธ.ค. 2569 · test-plan TN1, TN2)
                'tenure' => Tenure::of($this->resource),
                'supervisor_id' => $employment?->supervisor_id,
                'supervisor_name' => $employment?->supervisor?->labelName(),
                'calendar_id' => $employment?->calendar_id,
                'calendar_name' => $employment?->calendar ? "{$employment->calendar->name} {$employment->calendar->year}" : null,
                'employee_type' => $employment?->employee_type,
                'employee_type_label' => EmployeeOptions::label(EmployeeOptions::EMPLOYEE_TYPES, $employment?->employee_type),
                'employment_type' => $employment?->employment_type,
                'employment_type_label' => EmployeeOptions::employmentTypeLabel($employment?->employment_type),
                'manpower_type' => $employment?->manpower_type,
                'manpower_type_label' => EmployeeOptions::label(EmployeeOptions::MANPOWER_TYPES, $employment?->manpower_type),
                'contract_end_date' => $employment?->contract_end_date?->format('Y-m-d'),
                // นักศึกษาฝึกงาน (21 ธ.ค. 2569) · is_intern ใช้เลือกฟอร์มตอนแก้
                // วันเริ่มฝึกงาน = internship_start_date ซึ่งตรงกับวันเริ่มงานเสมอ (24 ธ.ค. 2569 · IN39) · ไม่มีค่าใช้วันเริ่มงาน
                // internship_duration = {total_days, months, days, label} คำนวณจากวันเริ่มถึงวันสิ้นสุด นับรวมทั้งสองวัน
                'is_intern' => $this->isIntern(),
                'internship_start_date' => $this->isIntern()
                    ? ($employment?->internship_start_date ?? $org?->start_date)?->format('Y-m-d')
                    : null,
                'internship_end_date' => $employment?->internship_end_date?->format('Y-m-d'),
                // auto = คำนวณจากจำนวนวันของบริษัท · custom = HR กำหนดเอง วันสิ้นสุด null = ยังไม่ทราบ (22 ธ.ค. 2569)
                'internship_end_mode' => $employment?->internship_end_mode ?: Employment::END_AUTO,
                // วันเริ่มรอบทดลองงาน (พนักงานทดลองงานเท่านั้น) ใช้เป็นค่าเริ่มต้นวันเริ่มฝึกงานใน dialog แปลง (22 ธ.ค. 2569 · IN31)
                'probation_start_date' => $this->currentPeriod !== null
                    ? EmployeeTypeConverter::probationStart($this->resource, $this->currentPeriod->id)
                    : null,
                'internship_duration' => $this->isIntern()
                    ? InternshipPeriod::duration($employment?->internship_start_date ?? $org?->start_date, $employment?->internship_end_date)
                    : null,
                // จำนวนวันที่เหลือ (ติดลบ = เลยกำหนด) แสดงที่ป้ายในหน้ารายละเอียดแทนรายชื่อ (ผู้ใช้สั่ง 22 ธ.ค. 2569 · IN34)
                'internship_days_left' => $this->isIntern()
                    ? EmployeeListResource::internshipRemaining($this->resource, request())['internship_days_left']
                    : null,
                'license_no_masked' => SensitiveNumber::mask($employment?->license_no),
                'work_in_time' => $employment ? substr($employment->work_in_time, 0, 5) : null,
                'work_out_time' => $employment ? substr($employment->work_out_time, 0, 5) : null,
            ],
            // ทรัพย์สินที่ถือครองอยู่ (Feature 10) ให้หน้ารายละเอียดและหน้าต่างลาออกเตือนรับคืน
            'held_assets' => $this->heldAssetList(),
            'periods' => $this->periods->map(fn ($period) => [
                'id' => $period->id,
                'company_label' => $period->company?->label(),
                'start_date' => $period->start_date->format('Y-m-d'),
                'end_date' => $period->end_date?->format('Y-m-d'),
                'end_reason' => $period->end_reason,
                'end_reason_label' => EmployeeOptions::label(EmployeeOptions::END_REASONS, $period->end_reason),
            ])->values(),
        ];
    }
}
