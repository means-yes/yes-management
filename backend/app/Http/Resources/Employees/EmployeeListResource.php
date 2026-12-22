<?php

namespace App\Http\Resources\Employees;

use App\Models\Employee;
use App\Models\Employment;
use App\Models\SystemSetting;
use App\Support\Employees\EmployeeOptions;
use App\Support\Employees\InternshipPeriod;
use App\Support\Employees\SensitiveNumber;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Carbon;

/**
 * แถวในหน้ารายชื่อพนักงาน (Feature 3)
 *
 * @mixin Employee
 */
class EmployeeListResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $type = $this->employment?->employee_type;
        $profile = $this->profile;
        // Lead ดูภาพรวมทีม จึงไม่ได้เลขเอกสารแม้แบบปิดบัง
        $document = $request->user()?->hasRole('LEAD') || $profile === null ? null
            : SensitiveNumber::mask($profile->nationality_type === 'foreign' ? $profile->passport_no : $profile->national_id);

        return [
            'id' => $this->id,
            'user_id' => $this->user?->id,
            'employee_code' => $this->employee_code,
            'nationality_type' => $profile?->nationality_type,
            'title_prefix' => $profile?->title_prefix,
            'first_name_th' => $profile?->first_name_th,
            'last_name_th' => $profile?->last_name_th,
            'masked_document_no' => $document,
            'role_code' => $this->user?->roleCode(),
            'team_id' => $this->org?->team_id,
            'position_id' => $this->org?->position_id,
            'full_name_th' => $this->profile?->fullNameTh(),
            'full_name_en' => $this->profile ? trim("{$this->profile->first_name_en} {$this->profile->last_name_en}") : null,
            'nickname_th' => $this->profile?->nickname_th,
            // หน้าจอต่อชื่อเล่นท้ายชื่อเอง ชาวต่างชาติใช้ชื่อเล่นอังกฤษ (test-plan NK1)
            'nickname_en' => $this->profile?->nickname_en,
            // ช่องค้นหาที่หน้าจอกรองเอง (เช่น เลือกพนักงานในหน้าทรัพย์สิน) ค้นได้ทั้งชื่อไทยและอังกฤษ (test-plan NS2)
            'search_names' => $this->searchNames(),
            'email' => $this->user?->email,
            'company_id' => $this->org?->company_id,
            'company_label' => $this->org?->company?->label(),
            'position_name' => $this->org?->position?->name,
            'team_name' => $this->org?->team?->name,
            'employee_type' => $type,
            // ใช้แสดง "นักศึกษาฝึกงาน (Intern)" ใต้ชื่อในรายชื่อพนักงาน (21 ธ.ค. 2569)
            'is_intern' => $this->hasInternLabel(),
            ...self::internshipRemaining($this->resource, $request),
            'employee_type_label' => EmployeeOptions::label(EmployeeOptions::EMPLOYEE_TYPES, $type),
            'start_date' => $this->org?->start_date?->format('Y-m-d'),
            'status' => $this->status,
            'account_status' => self::accountStatus($this->resource),
            'resignation' => self::resignation($this->resource, $request),
        ];
    }

    /**
     * วันสิ้นสุดและจำนวนวันที่เหลือของนักศึกษาฝึกงาน ใช้แสดง "นักศึกษาฝึกงาน (เหลือ N วัน)" ใต้ชื่อ (ผู้ใช้สั่ง 21 ธ.ค. 2569)
     * วันสิ้นสุดที่เก็บไว้ ถ้าไม่มี (ข้อมูลเก่า) ระบบคำนวณจากวันเริ่ม + internship_days ของบริษัท · เหลือ = วันสิ้นสุด − วันนี้ (Asia/Bangkok)
     * ติดลบ = เลยวันสิ้นสุดแล้ว · ไม่ใช่นักศึกษาฝึกงานหรือคำนวณไม่ได้ = null
     * ตัวควบคุมรายการใส่ค่าตั้งค่าทุกบริษัทไว้ใน attribute ของคำขอ เพื่อไม่ต้อง query ซ้ำทุกแถว
     *
     * internship_end_unknown = กำหนดวันสิ้นสุดเองแต่ยังไม่เลือกวัน แสดง "ยังไม่กำหนดวันสิ้นสุด" (22 ธ.ค. 2569 · IN27)
     * internship_months = ระยะเวลาฝึกงานทั้งหมด (วันเริ่มถึงวันสิ้นสุด) เป็นเดือน เศษวันปัดขึ้นเป็นอีก 1 เดือน
     * เช่น 2 เดือน 27 วัน = 3 · ใต้ชื่อในรายชื่อแสดง "นักศึกษาฝึกงาน (3 เดือน)" ส่วนจำนวนวันที่เหลือแสดงในหน้ารายละเอียด (22 ธ.ค. 2569 · IN34)
     *
     * @return array{internship_end_date: ?string, internship_days_left: ?int, internship_months: ?int, internship_end_unknown: bool}
     */
    public static function internshipRemaining(Employee $employee, Request $request): array
    {
        $none = ['internship_end_date' => null, 'internship_days_left' => null, 'internship_months' => null, 'internship_end_unknown' => false];
        $employment = $employee->employment;
        if ($employment === null || $employment->employee_type !== Employment::INTERN) {
            return $none;
        }
        if ($employment->hasCustomInternshipEnd() && $employment->internship_end_date === null) {
            return ['internship_end_unknown' => true] + $none;
        }

        $settings = $request->attributes->get('internship_settings')
            ?? SystemSetting::query()->get(['company_id', 'internship_days'])->keyBy('company_id');
        $companyId = $employee->org?->company_id;
        $start = $employment->internship_start_date ?? $employee->org?->start_date;
        $end = InternshipPeriod::effectiveEnd(
            $employment->internship_end_date,
            $start,
            $companyId !== null ? $settings->get($companyId)?->internship_days : null,
        );
        if ($end === null) {
            return $none;
        }
        $duration = InternshipPeriod::duration($start, $end);

        return [
            'internship_end_date' => $end->format('Y-m-d'),
            'internship_days_left' => (int) Carbon::now('Asia/Bangkok')->startOfDay()->diffInDays($end, false),
            'internship_months' => $duration === null ? null : $duration['months'] + ($duration['days'] > 0 ? 1 : 0),
            'internship_end_unknown' => false,
        ];
    }

    /**
     * คำขอลาออกที่ยังเปิดอยู่ (pending = รออนุมัติ · approved = อนุมัติแล้วรอวันที่มีผล) ใช้ติดป้ายในรายชื่อและหน้ารายละเอียด
     * ส่งเฉพาะ HR, Admin, Super admin เพื่อไม่ให้พนักงานหรือ Lead เห็นก่อน CEO อนุมัติ · ไม่มี = null
     *
     * @return array{id: int, status: string, end_date: string}|null
     */
    public static function resignation(Employee $employee, Request $request): ?array
    {
        if (! $employee->relationLoaded('openResignation') || ! $request->user()?->hasRole('SA', 'ADMIN', 'HR')) {
            return null;
        }
        $open = $employee->openResignation;

        return $open === null ? null : ['id' => $open->id, 'status' => $open->status, 'end_date' => $open->end_date->format('Y-m-d')];
    }

    /** pending = ยังไม่ตั้งรหัสผ่าน · inactive = ปิดบัญชี · active = ใช้งานได้ · none = ไม่มีบัญชี */
    public static function accountStatus(Employee $employee): string
    {
        $user = $employee->user;

        return match (true) {
            $user === null => 'none',
            ! $user->is_active => 'inactive',
            $user->hasPendingSetup() => 'pending',
            default => 'active',
        };
    }
}
