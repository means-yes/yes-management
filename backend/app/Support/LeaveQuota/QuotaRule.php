<?php

namespace App\Support\LeaveQuota;

use App\Models\Employee;
use App\Models\LeaveType;

/**
 * กฎคำนวณสิทธิ์วันลาต่อปี (Feature 6 · test-plan Q1–Q3, E6) ไม่ใช้ฐานข้อมูล ค่าจำนวนวันส่งเข้ามาจาก LEAVE_TYPE
 *
 * ผ่านทดลองงานแล้วได้สิทธิ์เต็มจำนวนของทุกประเภททันที รวมพักร้อน (ผู้ดูแลโครงการเปลี่ยนกติกา 18 ธ.ค. 2569
 * จากเดิมที่พักร้อนต้องทำงานครบ 1 ปี) ปรับจำนวนวันได้ที่หน้าตั้งค่าประเภทการลา หรือปรับโควตารายคน
 */
class QuotaRule
{
    /** ลาคลอดใช้ได้เฉพาะพนักงานหญิง ระบุด้วยชื่อประเภท เพราะ LEAVE_TYPE ยังไม่มีคอลัมน์บอกเพศ */
    public const MATERNITY_NAME = 'ลาคลอด';

    /** ประเภทลานี้ใช้กับพนักงานเพศนี้ได้หรือไม่ (ลาคลอดเฉพาะ female) */
    public static function allowsGender(?string $typeName, ?string $gender): bool
    {
        return $typeName !== self::MATERNITY_NAME || $gender === 'female';
    }

    /** ประเภทลาสำหรับ Intern ใช้ได้เฉพาะ Intern และ Intern ใช้ได้เฉพาะประเภทนี้ (ผู้ใช้สั่ง 21 ธ.ค. 2569) */
    public static function allowsIntern(bool $internOnly, bool $isIntern): bool
    {
        return $internOnly === $isIntern;
    }

    /**
     * พนักงานคนนี้ใช้ประเภทลานี้ได้หรือไม่ (เพศ + Intern) · ใช้ทุกที่ที่แสดงหรือรับใบลา เพื่อให้หน้าจอกับการยื่นตรงกัน
     * ไม่ส่งพนักงาน (บัญชีที่ไม่มีข้อมูลพนักงาน) = ถือเป็นพนักงานทั่วไปที่ไม่ระบุเพศ
     */
    public static function allows(?LeaveType $type, ?Employee $employee): bool
    {
        if ($type === null) {
            return false;
        }

        return self::allowsGender($type->name, $employee?->profile?->gender)
            && self::allowsIntern((bool) $type->intern_only, (bool) $employee?->isIntern());
    }

    public static function entitled(float $defaultDays, bool $probationExempt, bool $inProbation): float
    {
        // Q1: ระหว่างทดลองงานทุกประเภทเป็น 0 ยกเว้นประเภทที่ไม่ต้องผ่านทดลองงาน (ลาคลอด)
        if ($inProbation && ! $probationExempt) {
            return 0.0;
        }

        // Q2, Q3: ไม่ได้อยู่ระหว่างทดลองงาน ได้สิทธิ์เต็มจำนวนตามที่ตั้งใน LEAVE_TYPE ทันที
        return $defaultDays;
    }
}
