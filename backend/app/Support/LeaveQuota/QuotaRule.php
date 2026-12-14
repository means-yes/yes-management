<?php

namespace App\Support\LeaveQuota;

use Carbon\CarbonInterface;

/**
 * กฎคำนวณสิทธิ์วันลาต่อปี (Feature 6 · test-plan Q1–Q3, E6) ไม่ใช้ฐานข้อมูล ค่าจำนวนวันส่งเข้ามาจาก LEAVE_TYPE
 *
 * ประเภทที่ต้องทำงานครบ 1 ปีก่อน (พักร้อน) ระบุด้วยชื่อใน VACATION_NAME เพราะ LEAVE_TYPE ยังไม่มีคอลัมน์บอกอายุงานขั้นต่ำ
 * หากเพิ่มคอลัมน์ได้ (ต้องเสนอใน er-diagram.md ก่อน) ให้เปลี่ยนมาอ่านจากคอลัมน์แทน
 */
class QuotaRule
{
    public const VACATION_NAME = 'พักร้อน';

    /** ลาคลอดใช้ได้เฉพาะพนักงานหญิง ระบุด้วยชื่อเหตุผลเดียวกับ VACATION_NAME */
    public const MATERNITY_NAME = 'ลาคลอด';

    /** ประเภทลานี้ใช้กับพนักงานเพศนี้ได้หรือไม่ (ลาคลอดเฉพาะ female) */
    public static function allowsGender(?string $typeName, ?string $gender): bool
    {
        return $typeName !== self::MATERNITY_NAME || $gender === 'female';
    }

    /**
     * @param  CarbonInterface|null  $periodStart  วันเริ่มรอบการจ้างปัจจุบัน (ผู้กลับมาร่วมงานนับรอบใหม่ · E6)
     * @param  CarbonInterface  $asOf  วันที่ใช้ตัดสินอายุงาน (ปีปัจจุบัน = วันนี้ · ปีก่อน = 31 ธ.ค. ของปีนั้น)
     */
    public static function entitled(
        float $defaultDays,
        bool $probationExempt,
        bool $requiresOneYear,
        bool $inProbation,
        ?CarbonInterface $periodStart,
        CarbonInterface $asOf,
    ): float {
        // Q1: ระหว่างทดลองงานทุกประเภทเป็น 0 ยกเว้นประเภทที่ไม่ต้องผ่านทดลองงาน (ลาคลอด)
        if ($inProbation && ! $probationExempt) {
            return 0.0;
        }

        // Q2, Q3, E6: พักร้อนได้เมื่อรอบการจ้างปัจจุบันครบ 1 ปี
        if ($requiresOneYear && ! self::completedOneYear($periodStart, $asOf)) {
            return 0.0;
        }

        return $defaultDays;
    }

    public static function completedOneYear(?CarbonInterface $periodStart, CarbonInterface $asOf): bool
    {
        return $periodStart !== null && $periodStart->copy()->addYear()->startOfDay()->lessThanOrEqualTo($asOf->copy()->startOfDay());
    }
}
