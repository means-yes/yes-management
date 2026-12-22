<?php

namespace App\Http\Resources;

use App\Models\Employee;
use App\Support\RoleCatalog;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Facades\Gate;

/**
 * บัญชีผู้ใช้ในหน้าบัญชีผู้ใช้และ Role (Feature 1)
 * can และ assignable_roles คำนวณจาก Policy เดียวกับที่ Backend ใช้ตรวจ หน้าจอจึงซ่อนปุ่มได้ตรงกับสิทธิ์จริง
 */
class AccountResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $actor = $request->user();
        $canManage = Gate::forUser($actor)->allows('manage', $this->resource);

        return [
            'id' => $this->id,
            'email' => $this->email,
            'status' => match (true) {
                ! $this->is_active => 'disabled',
                $this->password === null => 'pending_setup',
                default => 'active',
            },
            'is_active' => $this->is_active,
            'email_verified_at' => $this->email_verified_at?->toIso8601String(),
            'role' => ['code' => $this->role?->code, 'name' => $this->role?->name],
            'employee' => ['id' => $this->employee?->id, 'employee_code' => $this->employee?->employee_code],
            // ชื่อ-นามสกุลภาษาไทย (ไม่มีคำนำหน้า) ให้หน้าจอแสดงและค้นหาคนได้ · ยังไม่มีข้อมูลหน้า 1 = null หน้าจอใช้อีเมลแทน
            'full_name' => $this->fullName(),
            // หน้าต่างกำหนด Role ระดับสูงกรองรายชื่อที่หน้าจอ ค้นได้ทั้งชื่อไทยและอังกฤษ (test-plan NS2)
            'search_names' => $this->employee?->searchNames() ?? [],
            'company' => [
                'id' => $this->employee?->org?->company?->id,
                'name' => $this->employee?->org?->company?->name,
            ],
            'can' => [
                'change_role' => $canManage,
                'toggle_active' => $canManage,
                'resend_setup' => $canManage && $this->is_active && $this->password === null,
            ],
            'assignable_roles' => $canManage ? RoleCatalog::assignableBy($actor->roleCode()) : [],
        ];
    }

    private function fullName(): ?string
    {
        $profile = $this->employee?->profile;
        $name = trim(($profile->first_name_th ?? '').' '.($profile->last_name_th ?? ''));

        // ต่อชื่อเล่นในวงเล็บ (22 ธ.ค. 2569 · test-plan NK1)
        return $name === '' ? null : Employee::withNickname($name, $profile);
    }
}
