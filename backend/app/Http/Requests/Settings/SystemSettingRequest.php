<?php

namespace App\Http\Requests\Settings;

use Illuminate\Foundation\Http\FormRequest;

/**
 * แก้กติกาทั้งบริษัท (Feature 14) · ต้องส่งครบทุกค่า เพราะบริษัทใหม่ยังไม่มีชุดค่าและระบบห้ามเติมค่าเริ่มต้นเอง
 * ลำดับเวลาต้องเป็น เปิดรับ check in < เข้างาน < ขาดครึ่งเช้า และ เข้างาน < แบ่งครึ่งวัน < เลิกงาน
 * มิฉะนั้นการคำนวณสายและครึ่งวันใน Feature 4 และ 5 จะไม่มีช่วงเวลาที่ถูกต้อง
 */
class SystemSettingRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'checkin_open_time' => ['required', 'date_format:H:i', 'before:work_start'],
            'work_start' => ['required', 'date_format:H:i'],
            'late_threshold' => ['required', 'date_format:H:i', 'after:work_start'],
            'half_day_split' => ['required', 'date_format:H:i', 'after:work_start', 'before:work_end'],
            'work_end' => ['required', 'date_format:H:i', 'after:work_start'],
            'late_count_limit' => ['required', 'integer', 'between:1,31'],
            'reminder_minutes' => ['required', 'integer', 'between:0,120'],
            'approval_deadline_days' => ['required', 'integer', 'between:0,28'],
            'leave_hours_per_day' => ['required', 'numeric', 'between:1,24', 'multiple_of:0.5'],
            // Feature 8: วันแจ้งเตือนต้องน้อยกว่าจำนวนวันทดลองงาน มิฉะนั้นวันแจ้งเตือนจะอยู่ก่อนวันเริ่มงาน
            'pre_probation_days' => ['required', 'integer', 'between:1,365'],
            'pre_probation_alert_days' => ['required', 'integer', 'min:0', 'lt:pre_probation_days'],
            'probation_days' => ['required', 'integer', 'between:1,365'],
            'probation_alert_days' => ['required', 'integer', 'min:0', 'lt:probation_days'],
            // Feature 9 · 0 = แจ้งเฉพาะเหตุการณ์ของวันนี้
            'upcoming_alert_days' => ['required', 'integer', 'between:0,60'],
            // นักศึกษาฝึกงาน (21 ธ.ค. 2569) · ไม่ส่งมา = คงค่าเดิม เพื่อให้หน้าจอรุ่นที่ยังไม่มีช่องนี้บันทึกได้
            'internship_months' => ['sometimes', 'required', 'integer', 'between:1,24'],
        ];
    }

    public function messages(): array
    {
        return [
            '*.required' => 'กรุณาระบุค่านี้',
            '*.date_format' => 'กรุณาระบุเวลาในรูปแบบ ชั่วโมง:นาที เช่น 09:30',
            'checkin_open_time.before' => 'เวลาเปิดรับ check in ต้องก่อนเวลาเข้างาน',
            'late_threshold.after' => 'เวลานับขาดครึ่งเช้าต้องหลังเวลาเข้างาน',
            'half_day_split.after' => 'เวลาแบ่งครึ่งวันต้องหลังเวลาเข้างาน',
            'half_day_split.before' => 'เวลาแบ่งครึ่งวันต้องก่อนเวลาเลิกงาน',
            'work_end.after' => 'เวลาเลิกงานต้องหลังเวลาเข้างาน',
            'late_count_limit.*' => 'กรุณาระบุจำนวนครั้งเป็นจำนวนเต็มระหว่าง 1 ถึง 31',
            'reminder_minutes.*' => 'กรุณาระบุจำนวนนาทีเป็นจำนวนเต็มระหว่าง 0 ถึง 120',
            'approval_deadline_days.*' => 'กรุณาระบุจำนวนวันเป็นจำนวนเต็มระหว่าง 0 ถึง 28',
            'leave_hours_per_day.*' => 'กรุณาระบุชั่วโมงทำงานต่อวันระหว่าง 1 ถึง 24 ชั่วโมง ทีละครึ่งชั่วโมง',
            'pre_probation_days.*' => 'กรุณาระบุจำนวนวันทดลองช่วงแรกเป็นจำนวนเต็มระหว่าง 1 ถึง 365',
            'probation_days.*' => 'กรุณาระบุจำนวนวันทดลองงานเป็นจำนวนเต็มระหว่าง 1 ถึง 365',
            'pre_probation_alert_days.*' => 'วันแจ้งเตือนล่วงหน้าต้องเป็นจำนวนเต็มและน้อยกว่าจำนวนวันทดลองช่วงแรก',
            'probation_alert_days.*' => 'วันแจ้งเตือนล่วงหน้าต้องเป็นจำนวนเต็มและน้อยกว่าจำนวนวันทดลองงาน',
            'upcoming_alert_days.*' => 'กรุณาระบุจำนวนวันแจ้งเตือนเหตุการณ์ใกล้ถึงเป็นจำนวนเต็มระหว่าง 0 ถึง 60',
            'internship_months.*' => 'กรุณาระบุระยะเวลาฝึกงานขั้นต่ำเป็นจำนวนเต็มระหว่าง 1 ถึง 24 เดือน',
        ];
    }
}
