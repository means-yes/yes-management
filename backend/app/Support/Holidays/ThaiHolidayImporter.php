<?php

namespace App\Support\Holidays;

use App\Exceptions\ApiException;
use App\Models\Holiday;
use App\Models\HolidayCalendar;
use App\Models\User;
use App\Support\AuditTrail;
use Illuminate\Support\Facades\DB;

/**
 * นำเข้าวันหยุดไทยของปีปฏิทินลงปฏิทินของบริษัท เฉพาะวันที่บริษัทเลือกหยุด (ADR-0007)
 * นำเข้าซ้ำได้: แทนที่เฉพาะแถว source = google ส่วนวันที่ HR เพิ่มเองคงอยู่และไม่ถูกทับ
 */
class ThaiHolidayImporter
{
    public function __construct(private readonly ThaiHolidayFeed $feed) {}

    /** @return array{imported: int, skipped: int} skipped = วันที่ชนกับวันหยุดที่ HR เพิ่มเอง */
    public function import(HolidayCalendar $calendar, ?User $actor = null): array
    {
        if ($calendar->status === HolidayCalendar::ARCHIVED) {
            throw new ApiException(409, 'CALENDAR_ARCHIVED', 'ปฏิทินที่เก็บถาวรแล้วแก้ไขไม่ได้');
        }

        $events = array_values(array_filter($this->feed->fetch(), fn ($e) => str_starts_with($e['date'], $calendar->year.'-')));
        if ($events === []) {
            throw new ApiException(422, 'HOLIDAY_FEED_NO_DATA', "แหล่งวันหยุดยังไม่มีข้อมูลของปี {$calendar->year}");
        }
        $catalog = ThaiHolidayCatalog::sync($events);
        $observed = ThaiHolidayCatalog::observedIds($calendar->company_id);

        return DB::transaction(function () use ($calendar, $events, $catalog, $observed, $actor) {
            $calendar->holidays()->where('source', Holiday::SOURCE_GOOGLE)->delete();
            $taken = $calendar->holidays()->toBase()->pluck('holiday_date')->map(fn ($d) => substr((string) $d, 0, 10))->flip();
            $imported = 0;
            $skipped = 0;

            foreach ($events as $event) {
                [$base, $isSubstitute] = ThaiHolidayCatalog::baseName($event['name']);
                $thai = $catalog[$base];
                if (! isset($observed[$thai->id])) {
                    continue;
                }
                if ($taken->has($event['date'])) {
                    $skipped++;

                    continue;
                }
                $calendar->holidays()->create([
                    'holiday_date' => $event['date'],
                    'name' => $event['name'],
                    'type' => $isSubstitute ? 'substitute' : 'public',
                    'source' => Holiday::SOURCE_GOOGLE,
                    'thai_holiday_id' => $thai->id,
                ]);
                $taken[$event['date']] = true;
                $imported++;
            }

            AuditTrail::record($actor, AuditTrail::UPDATE, 'HOLIDAY_CALENDAR', $calendar->id, null,
                ['name' => $calendar->name, 'year' => $calendar->year, 'imported_thai_holidays' => $imported],
                $calendar->company_id, 'นำเข้าวันหยุดราชการไทย');

            return ['imported' => $imported, 'skipped' => $skipped];
        });
    }
}
