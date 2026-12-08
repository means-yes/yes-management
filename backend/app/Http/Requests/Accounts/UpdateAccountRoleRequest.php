<?php

namespace App\Http\Requests\Accounts;

use App\Models\Role;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateAccountRoleRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'role_code' => ['required', 'string', Rule::in([Role::SUPER_ADMIN, Role::ADMIN, Role::HR, Role::LEAD, Role::EMPLOYEE])],
            // บังคับเมื่อแต่งตั้งหรือถอด Admin / Super admin (ตรวจใน AccountController เพราะต้องรู้ role เดิม)
            'reason' => ['nullable', 'string', 'max:500'],
        ];
    }

    public function messages(): array
    {
        return [
            'role_code.required' => 'กรุณาเลือก role',
            'role_code.in' => 'role ที่เลือกไม่ถูกต้อง',
            'reason.max' => 'เหตุผลยาวได้ไม่เกิน 500 ตัวอักษร',
        ];
    }
}
