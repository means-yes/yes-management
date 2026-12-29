<?php

namespace App\Http\Requests\Settings;

use App\Models\SystemSetting;
use App\Support\Attendance\LateRule;
use Illuminate\Foundation\Http\FormRequest;

/**
 * แก้กติกาทั้งบริษัท (Feature 14) · ต้องส่งครบทุกค่า เพราะบริษัทใหม่ยังไม่มีชุดค่าและระบบห้ามเติมค่าเริ่มต้นเอง
 * ลำดับเวลาต้องเป็น เปิดรับ check in < เข้างาน < ขาดครึ่งเช้า และ เข้างาน < แบ่งครึ่งวัน < เลิกงาน
 * มิฉะนั้นการคำนวณสายและครึ่งวันใน Feature 4 และ 5 จะไม่มีช่วงเวลาที่ถูกต้อง
 */
class SystemSettingRequest extends FormRequest
{
    /**
     * ไม่ส่งเวลาเปิดรับ check in มา = คำนวณเอง (ผู้ใช้สั่ง 21 ธ.ค. 2569 · หน้าจอไม่มีช่องนี้แล้ว)
     * work_start ก่อน 01:00 คำนวณได้ 00:00 และไม่ผ่านกฎ before:work_start ตามปกติ จึงแจ้งผู้ใช้ให้แก้เวลาเข้างาน
     */
    protected function prepareForValidation(): void
    {
        $start = $this->input('work_start');
        if (blank($this->input('checkin_open_time')) && is_string($start) && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $start) === 1) {
            $minutes = max(0, ((int) substr($start, 0, 2)) * 60 + (int) substr($start, 3, 2) - SystemSetting::CHECKIN_OPEN_LEAD_MINUTES);
            $this->merge(['checkin_open_time' => sprintf('%02d:%02d', intdiv($minutes, 60), $minutes % 60)]);
        }
    }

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
            // นักศึกษาฝึกงาน (21 ธ.ค. 2569) นับเป็นจำนวนวันเหมือนทดลองงาน · ไม่ส่งมา = คงค่าเดิม เพื่อให้หน้าจอรุ่นที่ยังไม่มีช่องนี้บันทึกได้
            // วันแจ้งเตือนต้องน้อยกว่าจำนวนวันฝึกงาน มิฉะนั้นวันแจ้งเตือนจะอยู่ก่อนวันเริ่มฝึกงาน
            'internship_days' => ['sometimes', 'required', 'integer', 'between:1,365'],
            'internship_alert_days' => ['sometimes', 'required', 'integer', 'min:0', 'lt:internship_days'],
            // ช่วงผ่อนผันก่อนนับสาย (22 ธ.ค. 2569 · test-plan S4) 0–600 วินาที · ไม่ส่งมา = คงค่าเดิม
            'late_grace_seconds' => ['sometimes', 'required', 'integer', 'between:0,600'],
            // เวลาเริ่มแจ้งเตือน Wi-Fi (24 ธ.ค. 2569 · test-plan S6) สิ้นสุดที่ work_start จึงต้องมาก่อน · ไม่ส่งมา = คงค่าเดิม
            'wifi_alert_from' => ['sometimes', 'required', 'date_format:H:i', 'before:work_start'],
            // คะแนน Performance ของรายงานรายเดือน (28 ธ.ค. 2569 · test-plan MR16) · ไม่ส่งมา = คงค่าเดิม ส่งต้องส่งครบชุด (ตรวจใน after)
            'performance_weight_on_time' => ['sometimes', 'required', 'integer', 'between:0,100'],
            'performance_weight_presence' => ['sometimes', 'required', 'integer', 'between:0,100'],
            'performance_weight_punch' => ['sometimes', 'required', 'integer', 'between:0,100'],
            'performance_level_excellent' => ['sometimes', 'required', 'numeric', 'between:0,100', 'decimal:0,1'],
            'performance_level_good' => ['sometimes', 'required', 'numeric', 'between:0,100', 'decimal:0,1'],
        ];
    }

    /**
     * work_start + ช่วงผ่อนผัน ต้องก่อน late_threshold มิฉะนั้นจะไม่มีช่วงเวลาที่นับเป็นสาย
     * คะแนน Performance: ส่งครบทั้งชุด น้ำหนักรวมกัน 100 และระดับดีต่ำกว่าดีเยี่ยม
     */
    public function after(): array
    {
        return [function ($validator) {
            $sent = array_filter(SystemSetting::PERFORMANCE_FIELDS, fn (string $field) => $this->has($field));
            if ($sent === [] || $validator->errors()->hasAny(SystemSetting::PERFORMANCE_FIELDS)) {
                return;
            }
            $missing = array_diff(SystemSetting::PERFORMANCE_FIELDS, $sent);
            if ($missing !== []) {
                foreach ($missing as $field) {
                    $validator->errors()->add($field, 'กรุณาระบุค่านี้');
                }

                return;
            }
            $weights = $this->integer('performance_weight_on_time') + $this->integer('performance_weight_presence') + $this->integer('performance_weight_punch');
            if ($weights !== 100) {
                $validator->errors()->add('performance_weight_on_time', "คะแนนเต็มของทั้ง 3 เกณฑ์ต้องรวมกันได้ 100 (ปัจจุบันรวม {$weights})");
            }
            if ($this->float('performance_level_good') >= $this->float('performance_level_excellent')) {
                $validator->errors()->add('performance_level_good', 'คะแนนขั้นต่ำของระดับดีต้องน้อยกว่าระดับดีเยี่ยม');
            }
        }, function ($validator) {
            $start = $this->input('work_start');
            $threshold = $this->input('late_threshold');
            $grace = $this->input('late_grace_seconds');
            if ($validator->errors()->hasAny(['work_start', 'late_threshold', 'late_grace_seconds']) || ! is_numeric($grace)) {
                return;
            }
            if (LateRule::seconds($start) + (int) $grace >= LateRule::seconds($threshold)) {
                $validator->errors()->add('late_grace_seconds', 'ช่วงผ่อนผันต้องน้อยกว่าระยะห่างระหว่างเวลาเข้างานกับเวลานับขาดครึ่งเช้า');
            }
        }];
    }

    public function messages(): array
    {
        return [
            '*.required' => 'กรุณาระบุค่านี้',
            '*.date_format' => 'กรุณาระบุเวลาในรูปแบบ ชั่วโมง:นาที เช่น 09:30',
            'checkin_open_time.before' => 'เวลาเปิดรับ check in ต้องก่อนเวลาเข้างาน',
            'wifi_alert_from.before' => 'เวลาเริ่มแจ้งเตือน Wi-Fi ต้องก่อนเวลาเข้างาน',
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
            'internship_days.*' => 'กรุณาระบุจำนวนวันฝึกงานเป็นจำนวนเต็มระหว่าง 1 ถึง 365',
            'internship_alert_days.*' => 'วันแจ้งเตือนล่วงหน้าต้องเป็นจำนวนเต็มและน้อยกว่าจำนวนวันฝึกงาน',
            'late_grace_seconds.*' => 'กรุณาระบุช่วงผ่อนผันเป็นจำนวนเต็มระหว่าง 0 ถึง 600 วินาที',
            'performance_weight_on_time.*' => 'กรุณาระบุคะแนนเต็มเป็นจำนวนเต็มระหว่าง 0 ถึง 100',
            'performance_weight_presence.*' => 'กรุณาระบุคะแนนเต็มเป็นจำนวนเต็มระหว่าง 0 ถึง 100',
            'performance_weight_punch.*' => 'กรุณาระบุคะแนนเต็มเป็นจำนวนเต็มระหว่าง 0 ถึง 100',
            'performance_level_excellent.*' => 'กรุณาระบุคะแนนระหว่าง 0 ถึง 100 ทศนิยมไม่เกิน 1 ตำแหน่ง',
            'performance_level_good.*' => 'กรุณาระบุคะแนนระหว่าง 0 ถึง 100 ทศนิยมไม่เกิน 1 ตำแหน่ง',
        ];
    }
}
