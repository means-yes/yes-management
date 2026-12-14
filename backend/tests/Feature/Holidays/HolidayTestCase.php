<?php

namespace Tests\Feature\Holidays;

use App\Models\HolidayCalendar;
use Illuminate\Support\Facades\Http;
use Tests\Feature\Organization\OrganizationTestCase;

/** ฐานของเทสต์ Feature 9 · feed วันหยุดเป็นข้อมูลจำลองตามรูปแบบจริงของ Google ไม่เรียกอินเทอร์เน็ต */
abstract class HolidayTestCase extends OrganizationTestCase
{
    private string $feedBody = '';

    private int $feedStatus = 200;

    protected function setUp(): void
    {
        parent::setUp();
        $this->fakeFeed();
        // ลงทะเบียนครั้งเดียว เพราะ Http::fake ที่ลงทะเบียนก่อนจะถูกใช้ก่อน การเปลี่ยน feed ระหว่างเทสต์จึงเปลี่ยนที่ property
        Http::preventStrayRequests();
        Http::fake(['*' => fn () => Http::response($this->feedBody, $this->feedStatus)]);
    }

    protected function fakeFeed(?string $body = null, int $status = 200): void
    {
        $this->feedBody = $body ?? self::ics();
        $this->feedStatus = $status;
    }

    /** ตัวอย่างจากรูปแบบจริง: มี line folding, zero-width space, วันหยุดชดเชย และงานหลายวัน */
    public static function ics(): string
    {
        $event = fn (string $start, string $end, string $kind, string $name) => "BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:{$start}\r\nDTEND;VALUE=DATE:{$end}\r\nDESCRIPTION:{$kind}\\nหากต้องการซ่อนวันสำคัญ ให้ไปที่การตั้งค่า Google ปฏิท\r\n ิน\r\nSUMMARY:{$name}\r\nEND:VEVENT\r\n";
        $public = 'วันหยุดนักขัตฤกษ์';

        return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"
            .$event('20270101', '20270102', $public, 'วันขึ้นปีใหม่')
            .$event('20270214', '20270215', 'วันสำคัญ', 'วันวาเลนไทน์')
            .$event('20270221', '20270222', $public, 'วันมาฆบูชา')
            .$event('20270222', '20270223', $public, 'วันหยุดชดเชยวันมาฆบูชา')
            .$event('20270413', '20270416', $public, 'วันสงกรานต์')
            .$event('20271210', '20271211', $public, "\u{200B}วันรัฐธรรมนูญ")
            .$event('20281210', '20281211', $public, 'วันรัฐธรรมนูญ')
            ."END:VCALENDAR\r\n";
    }

    protected function calendar(array $overrides = []): HolidayCalendar
    {
        return HolidayCalendar::create(array_merge(['company_id' => $this->companyA->id, 'name' => 'ปฏิทินสำนักงาน', 'year' => 2027, 'status' => HolidayCalendar::DRAFT], $overrides));
    }
}
