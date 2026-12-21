<?php

namespace App\Http\Requests\Settings;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** เพิ่มและแก้ประเภทลา (Feature 14) · ชื่อห้ามซ้ำ เพราะประเภทลาใช้ร่วมกันทุกบริษัท */
class LeaveTypeRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:100', Rule::unique('leave_types', 'name')->ignore($this->route('leave_type'))],
            // ชื่อภาษาอังกฤษ (ไม่บังคับ) ใช้แสดงในโหมด EN · เว้นว่าง = ใช้ชื่อมาตรฐานหรือชื่อไทย
            'name_en' => ['nullable', 'string', 'max:100'],
            'default_days' => ['required', 'numeric', 'between:0,365', 'multiple_of:0.5'],
            // วันลาสูงสุดรวมลาไม่รับค่าจ้าง · เว้นว่าง = ไม่จำกัด · ต้องไม่น้อยกว่าวันรับค่าจ้าง
            'max_days' => ['nullable', 'numeric', 'between:0,366', 'multiple_of:0.5', 'gte:default_days'],
            'cert_required_days' => ['nullable', 'integer', 'between:1,365'],
            'team_overlap_ok' => ['required', 'boolean'],
            'probation_exempt' => ['required', 'boolean'],
            'counts_holidays' => ['required', 'boolean'],
        ];
    }

    public function messages(): array
    {
        return [
            'name.required' => 'กรุณาระบุชื่อประเภทลา',
            'name.unique' => 'ชื่อประเภทลานี้มีอยู่แล้ว',
            'name.max' => 'ชื่อประเภทลายาวได้ไม่เกิน 100 ตัวอักษร',
            'name_en.max' => 'ชื่อภาษาอังกฤษยาวได้ไม่เกิน 100 ตัวอักษร',
            'default_days.*' => 'กรุณาระบุวันลาที่ได้รับค่าจ้างต่อปีระหว่าง 0 ถึง 365 วัน ทีละครึ่งวัน',
            'max_days.gte' => 'วันลาสูงสุดต่อปีต้องไม่น้อยกว่าวันลาที่ได้รับค่าจ้าง',
            'max_days.*' => 'กรุณาระบุวันลาสูงสุดต่อปีระหว่าง 0 ถึง 366 วัน ทีละครึ่งวัน หรือเว้นว่างหากไม่จำกัด',
            'cert_required_days.*' => 'กรุณาระบุจำนวนวันเป็นจำนวนเต็มระหว่าง 1 ถึง 365 หรือเว้นว่างหากไม่ต้องแนบใบรับรองแพทย์',
            '*.required' => 'กรุณาระบุค่านี้',
            '*.boolean' => 'กรุณาเลือก ใช่ หรือ ไม่ใช่',
        ];
    }
}
