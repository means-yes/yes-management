<?php

namespace App\Support\Holidays;

use App\Models\Company;
use App\Models\CompanyThaiHoliday;
use App\Models\ThaiHoliday;

/**
 * รายการวันสำคัญของไทยและการเลือกของบริษัท (ADR-0007)
 * วันหยุดชดเชยผูกกับวันหลัก: บริษัทที่หยุด "วันมาฆบูชา" จะหยุด "วันหยุดชดเชยวันมาฆบูชา" ด้วย
 */
class ThaiHolidayCatalog
{
    /** feed ใช้ทั้งสองแบบ เช่น "ชดเชยวันรัฐธรรมนูญ" ของปี 2022, 2023 และ 2028 */
    public const SUBSTITUTE_PREFIXES = ['วันหยุดชดเชย', 'ชดเชย'];

    /** @return array{0: string, 1: bool} [ชื่อวันหลัก, เป็นวันหยุดชดเชยหรือไม่] */
    public static function baseName(string $name): array
    {
        foreach (self::SUBSTITUTE_PREFIXES as $prefix) {
            if (str_starts_with($name, $prefix)) {
                return [trim(substr($name, strlen($prefix))), true];
            }
        }

        return [$name, false];
    }

    /**
     * เพิ่มชื่อวันที่ยังไม่เคยพบ แล้วสร้างค่าตั้งต้นของทุกบริษัท (วันหยุดนักขัตฤกษ์ = หยุด, วันสำคัญ = ไม่หยุด)
     *
     * @param  list<array{date: string, name: string, kind: string}>  $events
     * @return array<string, ThaiHoliday> key = ชื่อวันหลัก
     */
    public static function sync(array $events): array
    {
        // ชื่อวันชดเชยที่เคยถูกเก็บเป็นวันหลักก่อนรู้จักคำนำหน้า "ชดเชย" (แก้ 28 ธ.ค. 2569)
        ThaiHoliday::where('name', 'like', 'ชดเชย%')->delete();

        $catalog = [];
        foreach ($events as $event) {
            [$base, $isSubstitute] = self::baseName($event['name']);
            if (isset($catalog[$base]) && ! $isSubstitute) {
                continue;
            }
            $catalog[$base] ??= ThaiHoliday::firstOrCreate(['name' => $base], ['kind' => $event['kind']]);
        }

        foreach (Company::pluck('id') as $companyId) {
            self::ensurePreferences($companyId);
        }

        return $catalog;
    }

    public static function ensurePreferences(int $companyId): void
    {
        $existing = CompanyThaiHoliday::where('company_id', $companyId)->pluck('thai_holiday_id')->flip();
        foreach (ThaiHoliday::all() as $holiday) {
            if (! $existing->has($holiday->id)) {
                CompanyThaiHoliday::create([
                    'company_id' => $companyId,
                    'thai_holiday_id' => $holiday->id,
                    'observed' => $holiday->kind === ThaiHoliday::PUBLIC,
                ]);
            }
        }
    }

    /** @return array<int, true> thai_holiday_id ที่บริษัทหยุด */
    public static function observedIds(int $companyId): array
    {
        return CompanyThaiHoliday::where('company_id', $companyId)->where('observed', true)
            ->pluck('thai_holiday_id')->mapWithKeys(fn ($id) => [$id => true])->all();
    }
}
