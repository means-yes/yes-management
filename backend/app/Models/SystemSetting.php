<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * กติกาทั้งบริษัท (Feature 14) · 1 บริษัทมี 1 ชุด
 * Feature อื่นต้องอ่านผ่าน forCompany() ทุกครั้งที่คำนวณ และห้าม cache เพื่อให้ค่าที่ Super admin แก้มีผลทันที (test-plan S1, S2)
 */
class SystemSetting extends Model
{
    public const RULE_FIELDS = [
        'work_start', 'work_end', 'late_threshold', 'late_count_limit', 'reminder_minutes',
        'checkin_open_time', 'half_day_split', 'approval_deadline_days',
        // Feature 5 · ชั่วโมงทำงานต่อวัน ใช้แปลงลารายชั่วโมงเป็นวัน (ตกลง 11 ธ.ค. 2569)
        'leave_hours_per_day',
        // Feature 8 · ทดลองงาน (er-diagram.md จ.1 ข้อ A5)
        'pre_probation_days', 'pre_probation_alert_days', 'probation_days', 'probation_alert_days',
        // Feature 9 · ปฏิทินรวม: แจ้งเตือนวันหยุดและวันเกิดที่ใกล้ถึงล่วงหน้ากี่วัน (ตกลง 14 ธ.ค. 2569)
        'upcoming_alert_days',
        // นักศึกษาฝึกงาน · จำนวนวันฝึกงานและแจ้งเตือนก่อนครบ นับแบบเดียวกับทดลองงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569 แทนจำนวนเดือนเดิม)
        'internship_days', 'internship_alert_days',
        // Feature 4 · ช่วงผ่อนผันก่อนนับสายและขาดครึ่งเช้า (วินาที) ใช้กับทั้ง work_start และ late_threshold (ผู้ใช้กำหนด 22 ธ.ค. 2569)
        'late_grace_seconds',
        // Feature 4 · หน้าลงเวลาแจ้งเตือน Wi-Fi ตั้งแต่เวลานี้ถึง work_start (ผู้ใช้สั่ง 24 ธ.ค. 2569) · null = ไม่เตือนล่วงหน้า
        'wifi_alert_from',
        // Feature 13 · คะแนน Performance ในรายงานรายเดือน (ผู้ใช้กำหนด 28 ธ.ค. 2569) · null = ไม่คำนวณคะแนน
        ...self::PERFORMANCE_FIELDS,
    ];

    /** น้ำหนัก 3 เกณฑ์ (รวม 100) และคะแนนขั้นต่ำของแต่ละระดับ ต้องส่งมาครบชุดเมื่อแก้ */
    public const PERFORMANCE_FIELDS = [
        'performance_weight_on_time', 'performance_weight_presence', 'performance_weight_punch',
        'performance_level_excellent', 'performance_level_good',
    ];

    /**
     * เวลาเปิดรับ check in ไม่ต้องกรอก ระบบคำนวณเองจากเวลาเข้างาน = work_start ก่อนหน้านี้ 60 นาที (ผู้ใช้สั่ง 21 ธ.ค. 2569)
     * เช่น เข้างาน 09:30 → 08:30 · ไม่ล็อกการ check in แล้ว (16 ธ.ค.) ใช้เป็นขอบล่างของช่องเวลาเข้างานรายคนเท่านั้น
     * ค่าที่คำนวณถูกบันทึกลงฐานข้อมูลทุกครั้งที่บันทึกกติกา จึงอ่านจากฐานข้อมูลตอนใช้งานเหมือนค่าอื่น
     */
    public const CHECKIN_OPEN_LEAD_MINUTES = 60;

    protected $fillable = ['company_id', ...self::RULE_FIELDS];

    protected function casts(): array
    {
        return [
            'company_id' => 'integer',
            'late_count_limit' => 'integer',
            'reminder_minutes' => 'integer',
            'approval_deadline_days' => 'integer',
            'pre_probation_days' => 'integer',
            'pre_probation_alert_days' => 'integer',
            'probation_days' => 'integer',
            'probation_alert_days' => 'integer',
            'upcoming_alert_days' => 'integer',
            'internship_days' => 'integer',
            'internship_alert_days' => 'integer',
            'late_grace_seconds' => 'integer',
            'leave_hours_per_day' => 'float',
            'performance_weight_on_time' => 'integer',
            'performance_weight_presence' => 'integer',
            'performance_weight_punch' => 'integer',
            'performance_level_excellent' => 'float',
            'performance_level_good' => 'float',
        ];
    }

    public static function forCompany(int $companyId): ?self
    {
        return static::query()->where('company_id', $companyId)->first();
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }
}
