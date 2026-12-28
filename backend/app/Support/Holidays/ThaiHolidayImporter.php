<?php

namespace App\Support\Holidays;

use App\Exceptions\ApiException;
use App\Models\Holiday;
use App\Models\HolidayCalendar;
use App\Models\ThaiHoliday;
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
        $this->ensureEditable($calendar);

        return $this->importEvents($calendar, $this->feed->fetch(), $actor, 'นำเข้าวันหยุดราชการไทย');
    }

    /**
     * นำเข้าจากไฟล์ .ics ที่ HR ดาวน์โหลดจากปฏิทินสาธารณะเองแล้วอัปโหลด
     * ใช้เมื่อเซิร์ฟเวอร์ดึง feed ไม่ได้ (เช่น ออกอินเทอร์เน็ตไม่ได้) ผลลัพธ์และกติกาเหมือนการนำเข้าอัตโนมัติทุกอย่าง
     *
     * @return array{imported: int, skipped: int}
     */
    public function importFile(HolidayCalendar $calendar, string $ics, string $fileName, ?User $actor = null): array
    {
        $this->ensureEditable($calendar);
        $events = str_contains($ics, 'BEGIN:VCALENDAR') ? ThaiHolidayFeed::parse($ics) : [];
        if ($events === []) {
            throw new ApiException(422, 'HOLIDAY_FILE_INVALID', 'ไฟล์นี้ไม่ใช่ไฟล์ปฏิทิน .ics หรือไม่มีวันหยุดอยู่ในไฟล์', [
                'file' => ['กรุณาเลือกไฟล์ .ics ที่ดาวน์โหลดจากปฏิทินวันหยุดไทย'],
            ]);
        }

        $result = $this->importEvents($calendar, $events, $actor, "นำเข้าวันหยุดราชการไทยจากไฟล์ {$fileName}");
        $calendar->update(['source_file' => $fileName]);

        return $result;
    }

    /**
     * เพิ่มวันหยุดจากไฟล์ Excel หรือ CSV ที่ HR จัดทำ · ใส่ทุกวันในไฟล์โดยไม่กรองตามวันสำคัญที่บริษัทเลือก
     * ไม่ลบวันหยุดที่ไม่อยู่ในไฟล์ เพราะไฟล์อาจมีเฉพาะวันหยุดของบริษัท · แถวเป็น manual การนำเข้าวันหยุดไทยซ้ำจึงไม่ทับ
     *
     * @return array{imported: int, skipped: int}
     */
    public function importSheet(HolidayCalendar $calendar, string $path, string $extension, string $fileName, ?User $actor = null): array
    {
        $this->ensureEditable($calendar);
        $rows = array_filter(HolidaySheetReader::read($path, $extension), fn ($r) => str_starts_with($r['date'], $calendar->year.'-'));
        if ($rows === []) {
            throw new ApiException(422, 'HOLIDAY_FEED_NO_DATA', "ไฟล์นี้ไม่มีวันหยุดของปี {$calendar->year}");
        }
        $thaiNames = ThaiHoliday::pluck('name')->flip();

        return DB::transaction(function () use ($calendar, $rows, $thaiNames, $fileName, $actor) {
            $existing = $calendar->holidays()->get()->keyBy(fn (Holiday $h) => $h->holiday_date->format('Y-m-d'));
            $imported = 0;
            $skipped = 0;

            foreach ($rows as $row) {
                $current = $existing->get($row['date']);
                if ($current?->source === Holiday::SOURCE_MANUAL) {
                    $skipped++;

                    continue;
                }
                [$base, $isSubstitute] = ThaiHolidayCatalog::baseName($row['name']);
                $type = $row['type'] ?? ($isSubstitute ? 'substitute' : ($thaiNames->has($base) ? 'public' : 'company'));
                $holiday = $current ?? $calendar->holidays()->make(['holiday_date' => $row['date']]);
                $holiday->fill(['name' => $row['name'], 'type' => $type, 'source' => Holiday::SOURCE_MANUAL, 'thai_holiday_id' => null])->save();
                $existing->put($row['date'], $holiday);
                $imported++;
            }

            $calendar->update(['source_file' => $fileName]);
            AuditTrail::record($actor, AuditTrail::UPDATE, 'HOLIDAY_CALENDAR', $calendar->id, null,
                ['name' => $calendar->name, 'year' => $calendar->year, 'imported_holidays' => $imported],
                $calendar->company_id, "นำเข้าวันหยุดจากไฟล์ {$fileName}");

            return ['imported' => $imported, 'skipped' => $skipped];
        });
    }

    private function ensureEditable(HolidayCalendar $calendar): void
    {
        if ($calendar->status === HolidayCalendar::ARCHIVED) {
            throw new ApiException(409, 'CALENDAR_ARCHIVED', 'ปฏิทินนี้ปิดการแก้ไขแล้ว');
        }
    }

    /**
     * @param  list<array{date: string, name: string, kind: string}>  $allEvents
     * @return array{imported: int, skipped: int}
     */
    private function importEvents(HolidayCalendar $calendar, array $allEvents, ?User $actor, string $reason): array
    {
        $events = array_values(array_filter($allEvents, fn ($e) => str_starts_with($e['date'], $calendar->year.'-')));
        if ($events === []) {
            throw new ApiException(422, 'HOLIDAY_FEED_NO_DATA', "แหล่งวันหยุดยังไม่มีข้อมูลของปี {$calendar->year}");
        }
        $catalog = ThaiHolidayCatalog::sync($events);
        $observed = ThaiHolidayCatalog::observedIds($calendar->company_id);

        return DB::transaction(function () use ($calendar, $events, $catalog, $observed, $actor, $reason) {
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
                $calendar->company_id, $reason);

            return ['imported' => $imported, 'skipped' => $skipped];
        });
    }
}
