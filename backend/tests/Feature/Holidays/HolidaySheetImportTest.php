<?php

namespace Tests\Feature\Holidays;

use App\Models\Holiday;
use App\Models\HolidayCalendar;
use App\Support\Holidays\HolidaySheetReader;
use Illuminate\Http\UploadedFile;
use Illuminate\Testing\TestResponse;
use PhpOffice\PhpSpreadsheet\Shared\Date;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Writer\Xls;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;

/** Feature 9 · นำเข้าวันหยุดจากไฟล์ Excel และ CSV (test-plan H8–H11) */
class HolidaySheetImportTest extends HolidayTestCase
{
    /** @param  list<list<mixed>>  $rows */
    private static function workbook(string $extension, array $rows): string
    {
        $book = new Spreadsheet;
        $book->getActiveSheet()->fromArray($rows);
        $path = tempnam(sys_get_temp_dir(), 'hol');
        ($extension === 'xlsx' ? new Xlsx($book) : new Xls($book))->save($path);
        $content = (string) file_get_contents($path);
        unlink($path);

        return $content;
    }

    private function upload(HolidayCalendar $calendar, string $name, string $content): TestResponse
    {
        return $this->as('hr')->post("/api/v1/holiday-calendars/{$calendar->id}/import-thai-file",
            ['file' => UploadedFile::fake()->createWithContent($name, $content)], ['Accept' => 'application/json']);
    }

    /** @return array<string, array{0: string, 1: string, 2: string}> */
    private function saved(HolidayCalendar $calendar): array
    {
        return $calendar->holidays()->get()->mapWithKeys(fn (Holiday $h) => [$h->holiday_date->format('Y-m-d') => [$h->name, $h->type, $h->source]])->all();
    }

    public function test_h8_excel_files_are_imported_with_title_row_and_real_date_cells(): void
    {
        $rows = [
            ['ประกาศวันหยุดบริษัท ประจำปี 2570'],
            [],
            ['ลำดับ', 'วันที่', 'ชื่อวันหยุด', 'ประเภท'],
            [1, Date::formattedPHPToExcel(2027, 1, 1), 'วันขึ้นปีใหม่', 'วันหยุดราชการ'],
            [2, '22/02/2570', 'วันหยุดชดเชยวันมาฆบูชา', null],
            [3, '2027-06-01', 'วันก่อตั้งบริษัท', 'วันหยุดบริษัท'],
            [4, '2028-01-01', 'วันของปีอื่น', null],
            ['หมายเหตุ: อาจเปลี่ยนแปลงได้'],
        ];
        foreach (['xlsx', 'xls'] as $i => $extension) {
            $calendar = $this->calendar(['name' => "ปฏิทิน {$i}"]);
            $this->upload($calendar, "holidays.{$extension}", self::workbook($extension, $rows))
                ->assertOk()->assertJsonPath('meta.imported', 3)->assertJsonPath('meta.skipped', 0);
            $this->assertSame([
                '2027-01-01' => ['วันขึ้นปีใหม่', 'public', 'manual'],
                '2027-02-22' => ['วันหยุดชดเชยวันมาฆบูชา', 'substitute', 'manual'],
                '2027-06-01' => ['วันก่อตั้งบริษัท', 'company', 'manual'],
            ], $this->saved($calendar));
            $this->assertSame("holidays.{$extension}", $calendar->fresh()->source_file);
        }
    }

    public function test_h8_shipped_template_can_be_filled_and_uploaded(): void
    {
        $template = base_path('../frontend/public/templates/holiday-template.xlsx');
        $this->assertFileExists($template);
        $calendar = $this->calendar();

        // แม่แบบเปล่ามีเฉพาะหัวตาราง ต้องแจ้งว่าไม่พบวันหยุด ไม่ใช่เปิดไฟล์ไม่ได้
        $this->upload($calendar, 'holiday-template.xlsx', (string) file_get_contents($template))
            ->assertStatus(422)->assertJsonPath('message', 'ไม่พบวันหยุดในไฟล์ กรุณาใช้ไฟล์ที่มีคอลัมน์วันที่และชื่อวันหยุด');
    }

    public function test_h9_csv_in_utf8_and_thai_windows_encoding_with_or_without_header(): void
    {
        $csv = "วันที่,ชื่อวันหยุด\r\n13 เมษายน 2570,วันสงกรานต์\r\n14/4/2027,วันสงกรานต์\r\n";
        $files = [
            "\u{FEFF}".$csv,
            (string) iconv('UTF-8', 'CP874', $csv),
            str_replace([',', "วันที่;ชื่อวันหยุด\r\n"], [';', ''], $csv),
        ];
        foreach ($files as $i => $content) {
            $calendar = $this->calendar(['name' => "ปฏิทิน {$i}"]);
            $this->upload($calendar, 'holidays.CSV', $content)->assertOk()->assertJsonPath('meta.imported', 2);
            $this->assertSame(['2027-04-13', '2027-04-14'], array_keys($this->saved($calendar)));
            $this->assertSame('วันสงกรานต์', $this->saved($calendar)['2027-04-13'][0]);
        }
    }

    public function test_h9_date_formats(): void
    {
        foreach ([
            '2027-04-13', '2570-04-13', '20270413', '13/04/2027', '13-4-2570', '13.04.2027', '2027-04-13 00:00:00', '๑๓/๐๔/๒๕๗๐',
            '13 เมษายน 2570', '13 เม.ย. 2570', '13 เมษายน พ.ศ. 2570', 'วันอังคารที่ 13 เมษายน 2570', '13 April 2027', '13-Apr-2027', 'April 13, 2027',
            (string) Date::formattedPHPToExcel(2027, 4, 13), (string) Date::formattedPHPToExcel(2570, 4, 13),
        ] as $text) {
            $this->assertSame('2027-04-13', HolidaySheetReader::date($text), $text);
        }
        foreach (['', '13-15 เมษายน 2570', '04/13/2027', '31/02/2027', '13/04/70', '13 ไม่ใช่เดือน 2570', '12', 'หมายเหตุ'] as $text) {
            $this->assertNull(HolidaySheetReader::date($text), $text);
        }
    }

    public function test_h10_invalid_rows_and_files_import_nothing(): void
    {
        $calendar = $this->calendar();
        $this->upload($calendar, 'h.csv', "วันที่,ชื่อวันหยุด\n01/01/2027,วันขึ้นปีใหม่\n13-15 เมษายน 2570,วันสงกรานต์\n,วันแรงงาน\n04/05/2027,\n")
            ->assertStatus(422)->assertJsonPath('code', 'HOLIDAY_FILE_INVALID')
            ->assertJsonPath('errors.file.0', 'แถวที่ 3, 4, 5 ไม่มีชื่อวันหยุดหรือวันที่ไม่ถูกต้อง กรุณาใช้วันที่รูปแบบ วัน/เดือน/ปี เช่น 13/04/2027');
        foreach (['fake.xlsx' => 'not excel', 'fake.xls' => 'not excel', 'none.csv' => "a,b\nc,d\n"] as $name => $content) {
            $this->upload($calendar, $name, $content)->assertStatus(422)->assertJsonPath('code', 'HOLIDAY_FILE_INVALID');
        }
        $this->upload($calendar, 'other-year.csv', "date,name\n2026-01-01,New Year\n")->assertStatus(422)->assertJsonPath('code', 'HOLIDAY_FEED_NO_DATA');
        $this->upload($calendar, 'h.pdf', 'x')->assertStatus(422)->assertJsonValidationErrors(['file']);
        $this->assertSame([], $this->saved($calendar));

        $archived = $this->calendar(['name' => 'เก่า', 'status' => HolidayCalendar::ARCHIVED]);
        $this->upload($archived, 'h.csv', "date,name\n2027-01-01,New Year\n")->assertStatus(409);
    }

    public function test_h11_file_wins_over_auto_days_but_not_over_days_added_by_hr(): void
    {
        $calendar = $this->calendar();
        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$calendar->id}/import-thai")->assertOk();
        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$calendar->id}/holidays", ['holiday_date' => '2027-06-01', 'name' => 'HR เพิ่มเอง', 'type' => 'company'])->assertCreated();

        $this->upload($calendar, 'h.csv', "date,name\n2027-01-01,ปีใหม่จากไฟล์\n2027-06-01,ชื่อจากไฟล์\n2027-07-01,วันหยุดพิเศษ\n2027-07-01,ซ้ำในไฟล์\n")
            ->assertOk()->assertJsonPath('meta.imported', 2)->assertJsonPath('meta.skipped', 2);
        // วันที่ไม่อยู่ในไฟล์ยังอยู่ และการนำเข้าวันหยุดไทยซ้ำไม่ทับวันจากไฟล์
        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$calendar->id}/import-thai")->assertOk();
        $saved = $this->saved($calendar);
        $this->assertCount(9, $saved);
        $this->assertSame(['ปีใหม่จากไฟล์', 'HR เพิ่มเอง', 'วันหยุดพิเศษ'], [$saved['2027-01-01'][0], $saved['2027-06-01'][0], $saved['2027-07-01'][0]]);
        $this->assertSame('google', $saved['2027-12-10'][2]);
    }
}
