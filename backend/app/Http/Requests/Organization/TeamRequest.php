<?php

namespace App\Http\Requests\Organization;

use App\Models\Team;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * เพิ่มและแก้ทีมพร้อม Lead (Feature 2) · ชื่อทีมห้ามซ้ำภายในบริษัทเดียวกัน
 * ตอนแก้ส่งเฉพาะ field ที่ต้องการเปลี่ยนได้ เพราะหน้าองค์กรเปลี่ยน Lead จากตารางโดยส่งแค่ lead_employee_id
 * การตรวจว่า Lead อยู่บริษัทเดียวกับทีมทำใน TeamController เพราะต้องรู้บริษัทสุดท้ายของทีม
 */
class TeamRequest extends FormRequest
{
    public function rules(): array
    {
        $teamId = $this->route('team');
        $presence = $teamId === null ? 'required' : 'sometimes';

        // ตอนแก้โดยไม่ส่ง company_id ให้ตรวจชื่อซ้ำกับบริษัทเดิมของทีม
        $companyId = $this->input('company_id') ?? ($teamId !== null ? Team::whereKey($teamId)->value('company_id') : null);

        return [
            'company_id' => [$presence, 'integer', 'exists:companies,id'],
            'name' => [
                $presence, 'string', 'max:255',
                Rule::unique('teams', 'name')->where('company_id', (int) $companyId)->ignore($teamId),
            ],
            'lead_employee_id' => ['nullable', 'integer', 'exists:employees,id'],
        ];
    }

    public function messages(): array
    {
        return [
            'company_id.required' => 'กรุณาเลือกบริษัท',
            'company_id.exists' => 'ไม่พบบริษัทที่เลือก',
            'name.required' => 'กรุณาระบุชื่อทีม',
            'name.unique' => 'ชื่อทีมนี้มีอยู่แล้วในบริษัทเดียวกัน',
            'name.max' => 'ชื่อทีมยาวได้ไม่เกิน 255 ตัวอักษร',
            'lead_employee_id.exists' => 'ไม่พบพนักงานที่เลือกเป็นหัวหน้าทีม',
        ];
    }
}
