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
    public const LOGO_TYPE_MESSAGE = 'รองรับเฉพาะไฟล์ PNG หรือ JPG เท่านั้น';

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
            // แบรนด์ในอีเมล (23 ธ.ค. 2569) · สีถูกใส่ใน style ของอีเมล จึงรับเฉพาะ #RRGGBB
            'email_primary_color' => ['nullable', 'string', 'regex:/^#[0-9A-Fa-f]{6}\z/'],
            // จำกัดขนาดด้าน กันไฟล์เล็กที่คลายออกแล้วกินหน่วยความจำมาก (5000 พิกเซลล้มที่ memory_limit 128M)
            'logo' => ['bail', 'nullable', 'file', 'max:2048', 'mimes:jpg,jpeg,png', 'dimensions:max_width=3000,max_height=3000'],
            'remove_logo' => ['sometimes', 'boolean'],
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
            'email_primary_color.*' => 'รูปแบบสีไม่ถูกต้อง กรุณาระบุเป็น #RRGGBB เช่น #F11712',
            // logo.uploaded = ไฟล์ใหญ่เกินที่ PHP รับ (upload_max_filesize)
            'logo.max' => 'ขนาดไฟล์โลโก้ต้องไม่เกิน 2 MB',
            'logo.uploaded' => 'ขนาดไฟล์โลโก้ต้องไม่เกิน 2 MB',
            // กฎ dimensions ไม่ผ่านได้ทั้งเมื่อรูปใหญ่เกินและเมื่อไฟล์เสียจนอ่านขนาดไม่ได้
            'logo.dimensions' => 'โลโก้ต้องเป็นรูปที่เปิดอ่านได้ และกว้างและสูงไม่เกิน 3,000 พิกเซล',
            'logo.*' => self::LOGO_TYPE_MESSAGE,
            '*.max' => 'ข้อความยาวเกินกำหนด',
        ];
    }
}
