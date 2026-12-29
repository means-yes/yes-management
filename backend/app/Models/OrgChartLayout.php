<?php

namespace App\Models;

use App\Models\Concerns\BelongsToCompany;
use Illuminate\Database\Eloquent\Model;

/**
 * ER: ORG_CHART_LAYOUT · การจัดแผนผังองค์กรเองของบริษัท (Feature 2 · ผู้ใช้สั่ง 30 ธ.ค. 2569)
 * ใช้แสดงผลเท่านั้น · รหัสพนักงานหรือทีมที่ไม่มีอยู่แล้วถูกข้ามตอนอ่าน (App\Support\Organization\OrgChart)
 *
 * โครงสร้างของ layout
 * - pins: [employee_id => ตำแหน่งที่ย้ายไป] เฉพาะคนที่อยู่ต่างจากตำแหน่งอัตโนมัติ
 *   ค่าที่ใช้: executives, unassigned, hidden, lead:<key>, member:<key>
 * - names: [key => ชื่อที่แสดง] ของทีมจริงที่เปลี่ยนชื่อในแผนผัง · hidden: [key] กลุ่มที่ซ่อน
 * - custom: [key => ชื่อ] กลุ่มที่สร้างเอง · next_custom: เลขถัดไปของกลุ่มที่สร้างเอง ไม่ใช้ซ้ำแม้คืนค่าอัตโนมัติ
 * - orders: ลำดับที่บันทึก [groups => [key], executives / unassigned / hidden / <key> => [employee_id]]
 */
class OrgChartLayout extends Model
{
    use BelongsToCompany;

    protected $fillable = ['company_id', 'layout', 'version', 'updated_by'];

    protected function casts(): array
    {
        return ['layout' => 'array', 'version' => 'integer'];
    }

    /** @return array<string, mixed> แผนผังอัตโนมัติ (ไม่มีการจัดเอง) */
    public static function blank(int $nextCustom = 1): array
    {
        return ['pins' => [], 'names' => [], 'hidden' => [], 'custom' => [], 'orders' => [], 'next_custom' => $nextCustom];
    }

    /** @param array<string, mixed> $layout */
    public static function isCustomized(array $layout): bool
    {
        unset($layout['next_custom']);

        return array_filter($layout) !== [];
    }
}
