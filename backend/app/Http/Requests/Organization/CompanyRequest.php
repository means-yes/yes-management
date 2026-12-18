<?php

namespace App\Http\Requests\Organization;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * เพิ่มและแก้บริษัท / branch (Feature 2)
 * ที่อยู่และเบอร์บังคับกรอก เพราะระบบนำไปกรอกข้อมูลติดต่อที่ทำงานในฟอร์มพนักงานให้ทันที
 */
class CompanyRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:255'],
            'branch' => [
                'required', 'string', 'max:255',
                // ชื่อบริษัทซ้ำได้ (หลาย branch) แต่คู่ ชื่อบริษัท + branch ห้ามซ้ำ
                Rule::unique('companies', 'branch')
                    ->where('name', trim((string) $this->input('name')))
                    ->ignore($this->route('company')),
            ],
            'address' => ['required', 'string', 'max:1000'],
            'phone' => ['required', 'string', 'max:50'],
            // อีเมลบริษัทไม่บังคับกรอก (18 ธ.ค. 2569) · กรอกแล้วต้องเป็นรูปแบบอีเมล
            'email' => ['nullable', 'email', 'max:255'],
        ];
    }

    public function messages(): array
    {
        return [
            'name.required' => 'กรุณาระบุชื่อบริษัท',
            'branch.required' => 'กรุณาระบุชื่อสาขา',
            'branch.unique' => 'บริษัทนี้มีสาขาชื่อนี้อยู่แล้ว',
            'address.required' => 'กรุณาระบุที่อยู่บริษัทหรือสาขา',
            'phone.required' => 'กรุณาระบุเบอร์ติดต่อที่ทำงาน',
            'email.email' => 'รูปแบบอีเมลบริษัทไม่ถูกต้อง',
            '*.max' => 'ข้อความยาวเกินกำหนด',
        ];
    }
}
