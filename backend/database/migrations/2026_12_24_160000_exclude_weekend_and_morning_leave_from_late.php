<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * ปรับแถวการลงเวลาเดิมให้ตรงกับกติกาใหม่ (ผู้ใช้สั่ง 24 ธ.ค. 2569 · test-plan ML4)
 * - เสาร์-อาทิตย์ที่เคยนับสายหรือขาดครึ่งเช้า → on_time (ไม่นับสาย แบบเดียวกับวันหยุด)
 * - วันที่มีใบลาครึ่งเช้าหรือเต็มวันอนุมัติแล้ว → leave_half_morning
 * แตะเฉพาะ status ไม่แตะเวลาเข้าออก · ทุกแถวที่ปรับบันทึก AUDIT_LOG พร้อมค่าเดิม · รันซ้ำไม่มีผล
 */
return new class extends Migration
{
    public function up(): void
    {
        $rows = DB::table('attendances')
            ->leftJoin('employee_orgs', 'employee_orgs.employee_id', '=', 'attendances.employee_id')
            ->whereNotNull('attendances.check_in')
            ->whereIn('attendances.status', ['late', 'absent_half_morning'])
            ->get(['attendances.id', 'attendances.employee_id', 'attendances.work_date', 'attendances.status', 'employee_orgs.company_id']);

        foreach ($rows as $row) {
            $date = substr((string) $row->work_date, 0, 10);
            $status = match (true) {
                Carbon::parse($date)->isWeekend() => 'on_time',
                DB::table('leave_requests')->where('employee_id', $row->employee_id)
                    ->where('status', 'approved')->whereIn('period', ['am', 'full'])
                    ->where('start_date', '<=', $date)->where('end_date', '>=', $date)->exists() => 'leave_half_morning',
                default => null,
            };
            if ($status === null) {
                continue;
            }

            DB::transaction(function () use ($row, $status) {
                DB::table('attendances')->where('id', $row->id)->update(['status' => $status, 'updated_at' => now()]);
                DB::table('audit_logs')->insert([
                    'user_id' => null,
                    'company_id' => $row->company_id,
                    'action' => 'update',
                    'target_table' => 'ATTENDANCE',
                    'target_id' => $row->id,
                    'old_values' => json_encode(['status' => $row->status]),
                    'new_values' => json_encode(['status' => $status]),
                    'reason' => 'ไม่นับสายและขาดในวันเสาร์-อาทิตย์และวันที่ลาครึ่งเช้า (ปรับปรุงระบบ)',
                    'acted_at' => now(),
                ]);
            });
        }
    }

    /** ไม่ย้อนค่า: ค่าเดิมของแต่ละแถวอยู่ใน AUDIT_LOG */
    public function down(): void {}
};
