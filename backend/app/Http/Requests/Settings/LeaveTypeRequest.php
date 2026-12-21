<?php

namespace App\Http\Requests\Settings;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** เพิ่มและแก้ประเภทลา (Feature 14) · ชื่อห้ามซ้ำ เพราะประเภทลาใช้ร่วมกันทุกบริษัท */
class LeaveTypeRequest extends FormRequest
{
    /** ค่าสูงสุดที่คอลัมน์ decimal(5,1) ของ leave_types / leave_quotas เก็บได้ (9999.9) ปัดลงเป็นหน่วยครึ่งวัน */
    private const MAX_DAYS = 9999.5;

    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:100', Rule::unique('leave_types', 'name')->ignore($this->route('leave_type'))],
            // ชื่อภาษาอังกฤษ (ไม่บังคับ) ใช้แสดงในโหมด EN · เว้นว่าง = ใช้ชื่อมาตรฐานหรือชื่อไทย
            'name_en' => ['nullable', 'string', 'max:100'],
            // ไม่มีเพดานรายปี (ผู้ใช้สั่ง 21 ธ.ค. 2569) · เพดาน MAX_DAYS มาจากขนาดคอลัมน์ decimal(5,1) เท่านั้น · ทีละครึ่งวันเพราะใบลานับเป็นครึ่งวัน
            'default_days' => ['required', 'numeric', 'between:0,'.self::MAX_DAYS, 'multiple_of:0.5'],
            // วันลาสูงสุดรวมลาไม่รับค่าจ้าง · เว้นว่าง = ไม่จำกัด · ต้องไม่น้อยกว่าวันรับค่าจ้าง
            'max_days' => ['nullable', 'numeric', 'between:0,'.self::MAX_DAYS, 'multiple_of:0.5', 'gte:default_days'],
            'cert_required_days' => ['nullable', 'integer', 'between:1,365'],
            'team_overlap_ok' => ['required', 'boolean'],
            'probation_exempt' => ['required', 'boolean'],
            'counts_holidays' => ['required', 'boolean'],
            // ประเภทสำหรับนักศึกษาฝึกงาน (21 ธ.ค. 2569) · ไม่ส่งมา = คงค่าเดิม (ประเภทใหม่เป็น false) เพื่อให้หน้าจอรุ่นที่ยังไม่มีช่องนี้บันทึกได้
            'intern_only' => ['sometimes', 'boolean'],
        ];
    }

    public function messages(): array
    {
        return [
            'name.required' => 'กรุณาระบุชื่อประเภทลา',
            'name.unique' => 'ชื่อประเภทลานี้มีอยู่แล้ว',
            'name.max' => 'ชื่อประเภทลายาวได้ไม่เกิน 100 ตัวอักษร',
            'name_en.max' => 'ชื่อภาษาอังกฤษยาวได้ไม่เกิน 100 ตัวอักษร',
            'default_days.*' => 'กรุณาระบุวันลาที่ได้รับค่าจ้างต่อปีเป็นตัวเลขตั้งแต่ 0 ขึ้นไป ทีละครึ่งวัน (ไม่เกิน 9,999.5 วัน)',
            'max_days.gte' => 'วันลาสูงสุดต่อปีต้องไม่น้อยกว่าวันลาที่ได้รับค่าจ้าง',
            'max_days.*' => 'กรุณาระบุวันลาสูงสุดต่อปีเป็นตัวเลขตั้งแต่ 0 ขึ้นไป ทีละครึ่งวัน (ไม่เกิน 9,999.5 วัน) หรือเว้นว่างหากไม่จำกัด',
            'cert_required_days.*' => 'กรุณาระบุจำนวนวันเป็นจำนวนเต็มระหว่าง 1 ถึง 365 หรือเว้นว่างหากไม่ต้องแนบใบรับรองแพทย์',
            '*.required' => 'กรุณาระบุค่านี้',
            '*.boolean' => 'กรุณาเลือก ใช่ หรือ ไม่ใช่',
        ];
    }
}
