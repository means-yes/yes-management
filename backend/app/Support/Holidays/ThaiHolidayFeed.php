<?php

namespace App\Support\Holidays;

use App\Exceptions\ApiException;
use App\Models\ThaiHoliday;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * อ่านวันหยุดไทยจากไฟล์ iCal ของปฏิทินสาธารณะ (ADR-0007)
 * DESCRIPTION บรรทัดแรกบอกประเภท: "วันหยุดนักขัตฤกษ์" = public นอกนั้นเป็น observance
 */
class ThaiHolidayFeed
{
    private const PUBLIC_LABEL = 'วันหยุดนักขัตฤกษ์';

    /** @return list<array{date: string, name: string, kind: string}> เรียงตามวันที่ งานหลายวันแตกเป็นวันละแถว */
    public function fetch(): array
    {
        try {
            $response = Http::timeout((int) config('holidays.timeout_seconds'))->get((string) config('holidays.feed_url'));
        } catch (ConnectionException $e) {
            // เช่น cURL error 60 เมื่อ PHP ไม่มี CA bundle (curl.cainfo ใน php.ini) จึงบันทึกสาเหตุจริงไว้ให้ผู้ดูแลระบบ
            Log::warning('holiday feed connection failed', ['error' => $e->getMessage()]);
            $response = null;
        }
        if ($response !== null && (! $response->successful() || ! str_contains($response->body(), 'BEGIN:VCALENDAR'))) {
            Log::warning('holiday feed returned unexpected response', ['status' => $response->status()]);
        }
        if ($response === null || ! $response->successful() || ! str_contains($response->body(), 'BEGIN:VCALENDAR')) {
            throw new ApiException(502, 'HOLIDAY_FEED_UNAVAILABLE', 'ดึงวันหยุดราชการไทยไม่สำเร็จ กรุณาลองใหม่ภายหลัง หรือเพิ่มวันหยุดเอง');
        }

        return self::parse($response->body());
    }

    /** @return list<array{date: string, name: string, kind: string}> */
    public static function parse(string $ics): array
    {
        // บรรทัดที่ยาวถูกตัดต่อด้วยขึ้นบรรทัดใหม่ตามด้วยช่องว่าง (RFC 5545 line folding)
        $text = preg_replace("/\r?\n[ \t]/", '', $ics) ?? '';
        $events = [];
        foreach (array_slice(explode('BEGIN:VEVENT', $text), 1) as $block) {
            if (! preg_match('/^DTSTART;VALUE=DATE:(\d{8})/m', $block, $start) || ! preg_match('/^SUMMARY:(.*)$/m', $block, $summary)) {
                continue;
            }
            $end = preg_match('/^DTEND;VALUE=DATE:(\d{8})/m', $block, $m) ? $m[1] : null;
            preg_match('/^DESCRIPTION:(.*)$/m', $block, $description);
            $kind = str_starts_with(self::unescape($description[1] ?? ''), self::PUBLIC_LABEL) ? ThaiHoliday::PUBLIC : ThaiHoliday::OBSERVANCE;
            $name = self::cleanName(self::unescape($summary[1]));

            // DTEND ไม่นับรวม (exclusive) งาน 1 วันจึงมี DTEND = DTSTART + 1
            $day = Carbon::createFromFormat('Ymd', $start[1])->startOfDay();
            $last = $end ? Carbon::createFromFormat('Ymd', $end)->startOfDay()->subDay() : $day->copy();
            for (; $day->lte($last); $day->addDay()) {
                $events[] = ['date' => $day->format('Y-m-d'), 'name' => $name, 'kind' => $kind];
            }
        }
        usort($events, fn ($a, $b) => [$a['date'], $a['name']] <=> [$b['date'], $b['name']]);

        return $events;
    }

    /** ตัดอักขระที่มองไม่เห็น (เช่น zero-width space ที่ติดมากับ "วันรัฐธรรมนูญ") เพื่อไม่ให้ชื่อเดียวกันกลายเป็น 2 รายการ */
    public static function cleanName(string $name): string
    {
        return trim((string) preg_replace('/[\x{200B}-\x{200D}\x{FEFF}]/u', '', $name));
    }

    private static function unescape(string $value): string
    {
        return str_replace(['\\n', '\\N', '\\,', '\;', '\\\\'], ["\n", "\n", ',', ';', '\\'], trim($value));
    }
}
