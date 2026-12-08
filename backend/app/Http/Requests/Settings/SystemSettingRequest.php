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
        ];
    }
}
