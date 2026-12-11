<?php

namespace App\Support\LeaveQuota;

use App\Models\LeaveQuota;
use App\Models\LeaveRequest;
use App\Support\Leave\LeaveService;

/**
 * ข้อมูลแสดงผลโควตาวันลาที่ทุกหน้าใช้ร่วมกัน (Feature 6 · ทีมตกลง 11 ธ.ค. 2569)
 * LEAVE_QUOTA เก็บเฉพาะวันรับค่าจ้าง (entitled_days, used_days) ส่วนลาไม่รับค่าจ้างรวมจาก LEAVE_REQUEST.unpaid_days ของใบที่อนุมัติแล้ว
 * วันลาสูงสุดต่อปีใช้ LeaveService::yearCap ตัวเดียวกับตอนยื่นและอนุมัติ หน้าจอจึงแสดงตรงกับที่ระบบตรวจจริง
 */
class QuotaView
{
    /**
     * วันลาไม่รับค่าจ้างที่อนุมัติแล้ว แยกตามพนักงานและประเภทลา (query เดียวสำหรับหลายคน)
     *
     * @param  list<int>  $employeeIds
     * @return array<int, array<int, float>> [employee_id][leave_type_id] => วัน
     */
    public static function unpaidUsed(array $employeeIds, int $year): array
    {
        $map = [];
        LeaveRequest::query()
            ->whereIn('employee_id', $employeeIds)->where('status', LeaveRequest::APPROVED)
            ->whereYear('start_date', $year)->where('unpaid_days', '>', 0)
            ->selectRaw('employee_id, leave_type_id, SUM(unpaid_days) AS days')
            ->groupBy('employee_id', 'leave_type_id')
            ->get()
            ->each(function ($row) use (&$map) {
                $map[(int) $row->employee_id][(int) $row->leave_type_id] = round((float) $row->days, 3);
            });

        return $map;
    }

    /**
     * ค่าที่เพิ่มจากยอดรับค่าจ้าง: วันสูงสุดต่อปี วันไม่รับค่าจ้างที่ใช้ ยอดใช้รวม และคงเหลือที่ลาได้อีกทั้งหมด
     *
     * @param  array<int, array<int, float>>  $unpaidUsed  ผลจาก unpaidUsed()
     * @return array{max_days: float|null, allows_unpaid: bool, unpaid_used_days: float, total_used_days: float, max_remaining_days: float|null}
     */
    public static function fields(LeaveQuota $quota, array $unpaidUsed): array
    {
        $type = $quota->leaveType;
        $unpaid = $unpaidUsed[$quota->employee_id][$quota->leave_type_id] ?? 0.0;
        $cap = $type !== null ? LeaveService::yearCap($type, $quota) : $quota->entitled_days + $quota->carried_days;
        $totalUsed = round($quota->used_days + $unpaid, 3);

        return [
            // null = ไม่จำกัด · ยังไม่มีสิทธิ์ประเภทนี้ = 0
            'max_days' => $cap,
            'allows_unpaid' => $type !== null && LeaveService::allowsUnpaid($type) && ($cap === null || $cap > 0),
            'unpaid_used_days' => $unpaid,
            'total_used_days' => $totalUsed,
            'max_remaining_days' => $cap === null ? null : max(0.0, round($cap - $totalUsed, 3)),
        ];
    }
}
