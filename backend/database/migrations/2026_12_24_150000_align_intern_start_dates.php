<?php

use App\Support\Employees\InternshipPeriod;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * ปรับวันเริ่มฝึกงานของนักศึกษาฝึกงานเดิมให้ตรงกับวันเริ่มงาน (ผู้ใช้สั่ง 24 ธ.ค. 2569 · test-plan IN39)
 * เดิมการแปลงประเภทบันทึกวันเริ่มฝึกงานเป็นวันที่แปลงโดยไม่แตะวันเริ่มงาน สองวันจึงไม่ตรงกัน
 *
 * - ยึดวันเริ่มงาน (EMPLOYEE_ORG.start_date) เฉพาะพนักงานที่ยังทำงานอยู่
 * - auto: คำนวณวันสิ้นสุดใหม่จาก internship_days ของบริษัท · custom: คงวันสิ้นสุดที่ HR เลือก
 * - ข้ามแถวที่วันสิ้นสุดจะอยู่ก่อนวันเริ่มงาน (ข้อมูลขัดกัน ให้ HR แก้เอง)
 * - ทุกแถวที่ปรับบันทึก AUDIT_LOG พร้อมค่าเดิม · รันซ้ำไม่มีผล
 */
return new class extends Migration
{
    public function up(): void
    {
        $rows = DB::table('employments')
            ->join('employees', 'employees.id', '=', 'employments.employee_id')
            ->join('employee_orgs', 'employee_orgs.employee_id', '=', 'employments.employee_id')
            ->leftJoin('system_settings', 'system_settings.company_id', '=', 'employee_orgs.company_id')
            ->where('employments.employee_type', 'intern')
            ->where('employees.status', 'active')
            ->whereNotNull('employee_orgs.start_date')
            ->whereNotNull('employments.internship_start_date')
            ->whereColumn('employments.internship_start_date', '!=', 'employee_orgs.start_date')
            ->get([
                'employments.employee_id', 'employees.employee_code', 'employee_orgs.company_id', 'employee_orgs.start_date',
                'employments.internship_start_date', 'employments.internship_end_date', 'employments.internship_end_mode',
                'system_settings.internship_days',
            ]);

        foreach ($rows as $row) {
            $start = substr((string) $row->start_date, 0, 10);
            $oldEnd = $row->internship_end_date !== null ? substr((string) $row->internship_end_date, 0, 10) : null;
            // วันสิ้นสุดว่างคงว่างไว้: auto = ระบบคำนวณตอนแสดงผล · custom = ยังไม่ทราบ
            $end = $row->internship_end_mode !== 'custom' && $oldEnd !== null && $row->internship_days !== null
                ? InternshipPeriod::window($start, (int) $row->internship_days, 0)['end_date']
                : $oldEnd;
            if ($end !== null && $end < $start) {
                continue;
            }

            DB::transaction(function () use ($row, $start, $oldEnd, $end) {
                DB::table('employments')->where('employee_id', $row->employee_id)->update([
                    'internship_start_date' => $start,
                    'internship_end_date' => $end,
                    'updated_at' => now(),
                ] + ($end !== $oldEnd ? ['internship_alerted_at' => null] : []));

                DB::table('audit_logs')->insert([
                    'user_id' => null,
                    'company_id' => $row->company_id,
                    'action' => 'update',
                    'target_table' => 'EMPLOYEE',
                    'target_id' => $row->employee_id,
                    'old_values' => json_encode([
                        'employee_code' => $row->employee_code,
                        'internship_start_date' => substr((string) $row->internship_start_date, 0, 10),
                        'internship_end_date' => $oldEnd,
                    ]),
                    'new_values' => json_encode([
                        'employee_code' => $row->employee_code,
                        'internship_start_date' => $start,
                        'internship_end_date' => $end,
                    ]),
                    'reason' => 'ปรับวันเริ่มฝึกงานให้ตรงกับวันเริ่มงาน (ปรับปรุงระบบ)',
                    'acted_at' => now(),
                ]);
            });
        }
    }

    /** ไม่ย้อนค่า: ค่าเดิมของแต่ละแถวอยู่ใน AUDIT_LOG */
    public function down(): void {}
};
