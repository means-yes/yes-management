<?php

namespace App\Support\Holidays;

use App\Exceptions\ApiException;
use PhpOffice\PhpSpreadsheet\Cell\Cell;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\Reader\Csv;
use PhpOffice\PhpSpreadsheet\Reader\IReader;
use PhpOffice\PhpSpreadsheet\Reader\IReadFilter;
use PhpOffice\PhpSpreadsheet\Reader\Xls;
use PhpOffice\PhpSpreadsheet\Reader\Xlsx;
use PhpOffice\PhpSpreadsheet\RichText\RichText;
use PhpOffice\PhpSpreadsheet\Shared\Date;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;
use ZipArchive;

/**
 * อ่านวันหยุดจากไฟล์ Excel และ CSV ที่ HR จัดทำ (Feature 9 · ADR-0007) ใช้ชีตแรก
 * คอลัมน์ "วันที่" และ "ชื่อวันหยุด" จำเป็น "ประเภท" ไม่บังคับ · ไม่มีแถวหัวตารางใช้คอลัมน์ที่ 1–3 ตามลำดับ
 * มีแถวที่อ่านไม่ได้แม้แถวเดียวไม่นำเข้าทั้งไฟล์ เพื่อไม่ให้วันหยุดขาดหายโดยไม่มีใครทราบ
 */
class HolidaySheetReader
{
    public const EXTENSIONS = ['xlsx', 'xls', 'csv'];

    private const MAX_ROWS = 2000;

    private const MAX_COLUMNS = 20;

    private const MAX_UNZIPPED_BYTES = 30 * 1024 * 1024;

    private const HEADER_SEARCH_ROWS = 20;

    private const THAI_MONTHS = [
        'มกราคม' => 1, 'กุมภาพันธ์' => 2, 'มีนาคม' => 3, 'เมษายน' => 4, 'พฤษภาคม' => 5, 'มิถุนายน' => 6,
        'กรกฎาคม' => 7, 'สิงหาคม' => 8, 'กันยายน' => 9, 'ตุลาคม' => 10, 'พฤศจิกายน' => 11, 'ธันวาคม' => 12,
        'มค' => 1, 'กพ' => 2, 'มีค' => 3, 'เมย' => 4, 'พค' => 5, 'มิย' => 6, 'กค' => 7, 'สค' => 8, 'กย' => 9, 'ตค' => 10, 'พย' => 11, 'ธค' => 12,
    ];

    private const ENGLISH_MONTHS = ['jan' => 1, 'feb' => 2, 'mar' => 3, 'apr' => 4, 'may' => 5, 'jun' => 6, 'jul' => 7, 'aug' => 8, 'sep' => 9, 'oct' => 10, 'nov' => 11, 'dec' => 12];

    /** @return list<array{date: string, name: string, type: string|null}> type = null เมื่อไฟล์ไม่ได้ระบุ */
    public static function read(string $path, string $extension): array
    {
        $rows = self::rows($path, $extension);
        [$firstRow, $dateColumn, $nameColumn, $typeColumn] = self::layout($rows);

        $holidays = [];
        $invalid = [];
        foreach ($rows as $number => $cells) {
            if ($number < $firstRow) {
                continue;
            }
            $rawDate = $cells[$dateColumn] ?? '';
            $name = ThaiHolidayFeed::cleanName($cells[$nameColumn] ?? '');
            $date = self::date($rawDate);
            if ($name === '' && $date === null) {
                continue; // แถวว่างหรือหมายเหตุท้ายตาราง
            }
            if ($name === '' || $date === null || mb_strlen($name) > 255) {
                $invalid[] = $number;

                continue;
            }
            $holidays[] = ['date' => $date, 'name' => $name, 'type' => self::type($typeColumn === null ? '' : ($cells[$typeColumn] ?? ''))];
        }

        if ($invalid !== []) {
            $list = implode(', ', array_slice($invalid, 0, 10)).(count($invalid) > 10 ? ' และแถวอื่น' : '');
            throw self::invalid("แถวที่ {$list} ไม่มีชื่อวันหยุดหรือวันที่ไม่ถูกต้อง กรุณาใช้วันที่รูปแบบ วัน/เดือน/ปี เช่น 13/04/2027");
        }
        if ($holidays === []) {
            throw self::invalid('ไม่พบวันหยุดในไฟล์ กรุณาใช้ไฟล์ที่มีคอลัมน์วันที่และชื่อวันหยุด');
        }

        return $holidays;
    }

    /** วันที่เป็น Y-m-d · รับวันที่ของ Excel, 2027-04-13, 13/04/2027, 13 เมษายน 2570, 13 เม.ย. 2570, 13 Apr 2027 ทั้ง ค.ศ. และ พ.ศ. */
    public static function date(string $value): ?string
    {
        $value = trim(strtr($value, ['๐' => '0', '๑' => '1', '๒' => '2', '๓' => '3', '๔' => '4', '๕' => '5', '๖' => '6', '๗' => '7', '๘' => '8', '๙' => '9']));
        $time = '(?:[ T]+\d{1,2}:\d{2}.*)?$';

        if (preg_match('/^(\d{4})(\d{2})(\d{2})$/', $value, $m)) {
            return self::iso((int) $m[1], (int) $m[2], (int) $m[3]);
        }
        if (is_numeric($value)) {
            // ลำดับวันของ Excel ตั้งแต่ปี ค.ศ. 2000 ถึงราว พ.ศ. 2700 (ผู้ใช้พิมพ์ พ.ศ. ในช่องวันที่ของ Excel)
            $serial = (float) $value;
            if ($serial < 36526 || $serial > 295000) {
                return null;
            }
            $date = Date::excelToDateTimeObject($serial);

            return self::iso((int) $date->format('Y'), (int) $date->format('n'), (int) $date->format('j'));
        }
        if (preg_match('/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})'.$time.'/u', $value, $m)) {
            return self::iso((int) $m[1], (int) $m[2], (int) $m[3]);
        }
        if (preg_match('/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})'.$time.'/u', $value, $m)) {
            return self::iso((int) $m[3], (int) $m[2], (int) $m[1]);
        }
        // ข้อความก่อนวันที่ เช่น "วันศุกร์ที่" ได้ แต่ต้องไม่มีตัวเลข ช่วงวันที่ เช่น "13-15 เมษายน 2570" จึงไม่ผ่าน
        if (preg_match('/^\D*(\d{1,2})[\s-]*(\p{L}[\p{L}\p{M}.]*)[\s,-]*(?:พ\.?ศ\.?|ค\.?ศ\.?)?\s*(\d{4})$/u', $value, $m)) {
            return self::iso((int) $m[3], self::month($m[2]), (int) $m[1]);
        }
        if (preg_match('/^(?:[a-z]+,?\s+)?([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/i', $value, $m)) {
            return self::iso((int) $m[3], self::month($m[1]), (int) $m[2]);
        }

        return null;
    }

    private static function iso(int $year, int $month, int $day): ?string
    {
        $year = $year >= 2400 ? $year - 543 : $year;

        return checkdate($month, $day, $year) ? sprintf('%04d-%02d-%02d', $year, $month, $day) : null;
    }

    /** 0 = ไม่รู้จักชื่อเดือน (checkdate ไม่ผ่าน) */
    private static function month(string $name): int
    {
        $name = str_replace('.', '', $name);

        return self::THAI_MONTHS[$name] ?? self::ENGLISH_MONTHS[strtolower(substr($name, 0, 3))] ?? 0;
    }

    private static function type(string $label): ?string
    {
        $label = mb_strtolower($label);

        return match (true) {
            self::has($label, ['ชดเชย', 'substitute']) => 'substitute',
            self::has($label, ['บริษัท', 'company']) => 'company',
            self::has($label, ['ราชการ', 'นักขัตฤกษ์', 'public']) => 'public',
            default => null,
        };
    }

    /**
     * หาแถวหัวตารางใน 20 แถวแรก (ไฟล์อาจมีชื่อเอกสารอยู่ด้านบน)
     *
     * @param  array<int, array<int, string>>  $rows
     * @return array{0: int, 1: int, 2: int, 3: int|null} [แถวข้อมูลแรก, คอลัมน์วันที่, คอลัมน์ชื่อ, คอลัมน์ประเภท]
     */
    private static function layout(array $rows): array
    {
        foreach (array_slice($rows, 0, self::HEADER_SEARCH_ROWS, true) as $number => $cells) {
            $labels = array_map(mb_strtolower(...), $cells);
            $find = function (array $words, array $except) use ($labels): ?int {
                foreach ($labels as $column => $label) {
                    if (! in_array($column, $except, true) && self::has($label, $words)) {
                        return $column;
                    }
                }

                return null;
            };
            if (array_filter($cells, fn (string $cell) => self::date($cell) !== null) !== []) {
                break; // ถึงแถวข้อมูลแล้วโดยไม่พบหัวตาราง
            }
            $date = $find(['วันที่', 'date'], []);
            $type = $date === null ? null : $find(['ประเภท', 'type'], [$date]);
            $name = $date === null ? null : $find(['ชื่อ', 'รายการ', 'วันหยุด', 'name', 'holiday', 'subject', 'summary'], [$date, $type]);
            if ($name !== null) {
                return [$number + 1, $date, $name, $type];
            }
        }

        // ไม่มีหัวตาราง เริ่มที่แถวแรกที่คอลัมน์ที่ 1 เป็นวันที่
        foreach ($rows as $number => $cells) {
            if (self::date($cells[1] ?? '') !== null) {
                return [$number, 1, 2, 3];
            }
        }

        throw self::invalid('ไม่พบคอลัมน์วันที่และชื่อวันหยุดในไฟล์');
    }

    /** @param  list<string>  $words */
    private static function has(string $text, array $words): bool
    {
        foreach ($words as $word) {
            if (str_contains($text, $word)) {
                return true;
            }
        }

        return false;
    }

    /** @return array<int, array<int, string>> แถว => คอลัมน์ (เริ่มที่ 1) => ข้อความ เฉพาะช่องที่มีค่า */
    private static function rows(string $path, string $extension): array
    {
        try {
            $reader = self::reader($path, $extension);
            if (! $reader->canRead($path)) {
                throw new \RuntimeException('unreadable file');
            }
            $sheet = $reader->load($path)->getSheet(0);

            return self::cells($sheet);
        } catch (\Throwable) {
            // ไฟล์เสีย ไฟล์มีรหัสผ่าน หรือเปลี่ยนนามสกุลมา
            throw self::invalid('เปิดไฟล์ไม่ได้ กรุณาตรวจว่าเป็นไฟล์ Excel หรือ CSV ที่ไม่เสียหายและไม่มีรหัสผ่าน');
        }
    }

    private static function reader(string $path, string $extension): IReader
    {
        if ($extension === 'csv') {
            $reader = new Csv;
            // Excel ภาษาไทยบันทึก CSV เป็น Windows-874 ถ้าไม่ได้เลือก "CSV UTF-8"
            $reader->setInputEncoding(mb_check_encoding((string) file_get_contents($path), 'UTF-8') ? 'UTF-8' : 'CP874');
        } else {
            if ($extension === 'xlsx') {
                self::ensureReasonableSize($path);
            }
            $reader = $extension === 'xlsx' ? new Xlsx : new Xls;
        }
        $reader->setReadDataOnly(true);
        $reader->setReadFilter(new class(self::MAX_ROWS, self::MAX_COLUMNS) implements IReadFilter
        {
            public function __construct(private readonly int $rows, private readonly int $columns) {}

            public function readCell(string $columnAddress, int $row, string $worksheetName = ''): bool
            {
                return $row <= $this->rows && strlen($columnAddress) === 1 && ord($columnAddress) - 64 <= $this->columns;
            }
        });

        return $reader;
    }

    /** .xlsx เป็นไฟล์ zip ขนาดเล็กที่คลายออกมาใหญ่มากได้ จึงตรวจขนาดก่อนอ่านเข้าหน่วยความจำ */
    private static function ensureReasonableSize(string $path): void
    {
        $zip = new ZipArchive;
        if ($zip->open($path) !== true) {
            throw new \RuntimeException('not a zip file');
        }
        $total = 0;
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $total += $zip->statIndex($i)['size'] ?? 0;
        }
        $zip->close();
        if ($total > self::MAX_UNZIPPED_BYTES) {
            throw new \RuntimeException('unzipped size too large');
        }
    }

    /** @return array<int, array<int, string>> */
    private static function cells(Worksheet $sheet): array
    {
        $rows = [];
        foreach ($sheet->getCoordinates() as $coordinate) {
            /** @var Cell $cell */
            $cell = $sheet->getCell($coordinate);
            // สูตรใช้ผลลัพธ์ที่ Excel บันทึกไว้ ไม่คำนวณสูตรจากไฟล์ที่อัปโหลดบนเซิร์ฟเวอร์
            $value = $cell->getDataType() === DataType::TYPE_FORMULA ? $cell->getOldCalculatedValue() : $cell->getValue();
            $text = trim($value instanceof RichText ? $value->getPlainText() : (is_scalar($value) ? (string) $value : ''));
            if ($text !== '') {
                $rows[$cell->getRow()][ord($cell->getColumn()) - 64] = $text;
            }
        }
        ksort($rows);

        return array_map(function (array $cells) {
            ksort($cells);

            return $cells;
        }, $rows);
    }

    private static function invalid(string $detail): ApiException
    {
        return new ApiException(422, 'HOLIDAY_FILE_INVALID', $detail, ['file' => [$detail]]);
    }
}
