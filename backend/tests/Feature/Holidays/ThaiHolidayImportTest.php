<?php

namespace Tests\Feature\Holidays;

use App\Models\AuditLog;
use App\Models\Holiday;
use App\Models\ThaiHoliday;
use App\Support\Holidays\ThaiHolidayFeed;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;

/** Feature 9 · นำเข้าวันหยุดราชการไทยและการเลือกวันที่บริษัทหยุด (ADR-0007) */
class ThaiHolidayImportTest extends HolidayTestCase
{
    public function test_feed_is_parsed_with_folding_ranges_and_hidden_characters(): void
    {
        $events = ThaiHolidayFeed::parse(self::ics());

        $this->assertCount(9, $events); // สงกรานต์ 3 วันแตกเป็น 3 แถว
        $this->assertSame(['date' => '2027-12-10', 'name' => 'วันรัฐธรรมนูญ', 'kind' => 'public'], $events[7]);
        $this->assertSame('observance', $events[1]['kind']);
        $this->assertSame(['2027-04-13', '2027-04-14', '2027-04-15'], array_column(array_slice($events, 4, 3), 'date'));
    }

    public function test_import_adds_only_observed_days_and_substitute_follows_main_day(): void
    {
        $calendar = $this->calendar();

        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$calendar->id}/import-thai")->assertOk()
            ->assertJsonPath('meta.imported', 7)
            ->assertJsonCount(7, 'data.holidays');
        // วันสำคัญ (วาเลนไทน์) ตั้งต้นเป็นไม่หยุด · วันหยุดชดเชยมี type = substitute
        $this->assertFalse($calendar->holidays()->where('name', 'วันวาเลนไทน์')->exists());
        $this->assertSame('substitute', $calendar->holidays()->where('holiday_date', '2027-02-22')->value('type'));
        $this->assertSame(1, ThaiHoliday::where('name', 'วันรัฐธรรมนูญ')->count());

        // บริษัทเลือกไม่หยุดมาฆบูชา แต่หยุดวาเลนไทน์ แล้วนำเข้าใหม่
        $ids = ThaiHoliday::whereNotIn('name', ['วันมาฆบูชา'])->pluck('id')->all();
        $this->as('hr')->putJson('/api/v1/thai-holidays/preferences', ['observed_ids' => $ids])->assertOk();
        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$calendar->id}/import-thai")->assertOk()->assertJsonPath('meta.imported', 6);
        $this->assertFalse($calendar->holidays()->whereIn('holiday_date', ['2027-02-21', '2027-02-22'])->exists());
        $this->assertTrue($calendar->holidays()->where('name', 'วันวาเลนไทน์')->exists());
    }

    public function test_reimport_keeps_days_added_by_hr(): void
    {
        $calendar = $this->calendar();
        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$calendar->id}/holidays", ['holiday_date' => '2027-01-01', 'name' => 'หยุดปีใหม่บริษัท', 'type' => 'company'])->assertCreated();
        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$calendar->id}/holidays", ['holiday_date' => '2027-06-01', 'name' => 'วันก่อตั้งบริษัท', 'type' => 'company'])->assertCreated();

        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$calendar->id}/import-thai")->assertOk()->assertJsonPath('meta.skipped', 1);
        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$calendar->id}/import-thai")->assertOk();

        $this->assertSame(2, $calendar->holidays()->where('source', Holiday::SOURCE_MANUAL)->count());
        $this->assertSame('หยุดปีใหม่บริษัท', $calendar->holidays()->where('holiday_date', '2027-01-01')->value('name'));
        $this->assertSame(6, $calendar->holidays()->where('source', Holiday::SOURCE_GOOGLE)->count());
    }

    public function test_preferences_are_per_company_and_hr_cannot_touch_other_company(): void
    {
        $this->as('hr')->postJson('/api/v1/thai-holidays/sync')->assertOk()->assertJsonPath('meta.added', 5);

        $this->as('hr')->putJson('/api/v1/thai-holidays/preferences', ['observed_ids' => []])->assertOk();
        $observed = fn ($response) => collect($response->json('data'))->pluck('observed', 'name')->all();
        $this->assertFalse($observed($this->as('hr')->getJson('/api/v1/thai-holidays')->assertOk())['วันขึ้นปีใหม่']);
        $companyB = $this->as('hrB')->getJson('/api/v1/thai-holidays')->assertOk()->assertJsonPath('meta.company_id', $this->companyB->id);
        // บริษัทอื่นยังเป็นค่าตั้งต้น: วันหยุดนักขัตฤกษ์ = หยุด, วันสำคัญ = ไม่หยุด
        $this->assertEquals(['วันขึ้นปีใหม่' => true, 'วันวาเลนไทน์' => false], array_intersect_key($observed($companyB), ['วันขึ้นปีใหม่' => 1, 'วันวาเลนไทน์' => 1]));

        $this->as('hr')->getJson("/api/v1/thai-holidays?company_id={$this->companyB->id}")->assertNotFound();
        $this->as('sa')->getJson('/api/v1/thai-holidays')->assertStatus(422);
        $this->as('emp')->getJson('/api/v1/thai-holidays')->assertForbidden();
    }

    public function test_hr_imports_from_uploaded_ics_file_without_server_internet(): void
    {
        $calendar = $this->calendar();
        $this->fakeFeed('down', 503); // ไฟล์ที่อัปโหลดต้องใช้ได้แม้เซิร์ฟเวอร์ดึง feed ไม่ได้

        $this->as('hr')->post("/api/v1/holiday-calendars/{$calendar->id}/import-thai-file", [
            'file' => UploadedFile::fake()->createWithContent('basic.ics', self::ics()),
        ])->assertOk()->assertJsonPath('meta.imported', 7)->assertJsonCount(7, 'data.holidays');

        $this->assertSame('basic.ics', $calendar->fresh()->source_file);
        $this->assertSame('นำเข้าวันหยุดราชการไทยจากไฟล์ basic.ics', AuditLog::where('target_table', 'HOLIDAY_CALENDAR')->latest('id')->value('reason'));
        Http::assertNothingSent();
    }

    public function test_uploaded_file_must_be_a_holiday_ics(): void
    {
        $calendar = $this->calendar();
        $url = "/api/v1/holiday-calendars/{$calendar->id}/import-thai-file";

        $this->as('hr')->post($url, ['file' => UploadedFile::fake()->createWithContent('holidays.txt', self::ics())])
            ->assertStatus(422)->assertJsonValidationErrors(['file']);
        $this->as('hr')->post($url, ['file' => UploadedFile::fake()->createWithContent('fake.ics', 'not a calendar')])
            ->assertStatus(422)->assertJsonPath('code', 'HOLIDAY_FILE_INVALID');
        $this->as('hr')->post($url, [])->assertStatus(422)->assertJsonValidationErrors(['file']);
        $this->as('emp')->post($url, ['file' => UploadedFile::fake()->createWithContent('basic.ics', self::ics())])->assertForbidden();
        $this->assertSame(0, $calendar->holidays()->count());
    }

    public function test_calendar_detail_gives_feed_url_for_download_link(): void
    {
        $calendar = $this->calendar();

        $this->as('hr')->getJson("/api/v1/holiday-calendars/{$calendar->id}")->assertOk()
            ->assertJsonPath('meta.feed_url', config('holidays.feed_url'));
    }

    public function test_feed_failure_and_missing_year_are_reported(): void
    {
        $calendar = $this->calendar();
        $this->fakeFeed('error', 500);
        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$calendar->id}/import-thai")
            ->assertStatus(502)->assertJsonPath('code', 'HOLIDAY_FEED_UNAVAILABLE');

        $this->fakeFeed();
        $old = $this->calendar(['year' => 2026]);
        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$old->id}/import-thai")
            ->assertStatus(422)->assertJsonPath('code', 'HOLIDAY_FEED_NO_DATA');
    }
}
