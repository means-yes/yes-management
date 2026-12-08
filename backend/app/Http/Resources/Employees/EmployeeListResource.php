<?php

namespace App\Http\Resources\Employees;

use App\Models\Employee;
use App\Support\Employees\EmployeeOptions;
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

        return [
            'id' => $this->id,
            'employee_code' => $this->employee_code,
            'full_name_th' => $this->profile?->fullNameTh(),
            'full_name_en' => $this->profile ? trim("{$this->profile->first_name_en} {$this->profile->last_name_en}") : null,
            'nickname_th' => $this->profile?->nickname_th,
            'email' => $this->user?->email,
            'company_id' => $this->org?->company_id,
            'company_label' => $this->org?->company?->label(),
            'position_name' => $this->org?->position?->name,
            'team_name' => $this->org?->team?->name,
            'employee_type' => $type,
            'employee_type_label' => EmployeeOptions::label(EmployeeOptions::EMPLOYEE_TYPES, $type),
            'start_date' => $this->org?->start_date?->format('Y-m-d'),
            'status' => $this->status,
            'account_status' => self::accountStatus($this->resource),
        ];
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
