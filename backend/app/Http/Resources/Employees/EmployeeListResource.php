<?php

namespace App\Http\Resources\Employees;

use App\Models\Employee;
use App\Models\Employment;
use App\Support\Employees\EmployeeOptions;
use App\Support\Employees\SensitiveNumber;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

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
            'email' => $this->user?->email,
            'company_id' => $this->org?->company_id,
            'company_label' => $this->org?->company?->label(),
            'position_name' => $this->org?->position?->name,
            'team_name' => $this->org?->team?->name,
            'employee_type' => $type,
            // ใช้แสดง "นักศึกษาฝึกงาน (Intern)" ใต้ชื่อในรายชื่อพนักงาน (21 ธ.ค. 2569)
            'is_intern' => $type === Employment::INTERN || $this->isIntern(),
            'employee_type_label' => EmployeeOptions::label(EmployeeOptions::EMPLOYEE_TYPES, $type),
            'start_date' => $this->org?->start_date?->format('Y-m-d'),
            'status' => $this->status,
            'account_status' => self::accountStatus($this->resource),
            'resignation' => self::resignation($this->resource, $request),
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
