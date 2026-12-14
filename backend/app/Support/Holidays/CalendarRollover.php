<?php

namespace App\Support\Holidays;

use App\Exceptions\ApiException;
use App\Models\Employment;
use App\Models\Holiday;
use App\Models\HolidayCalendar;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * งานตามเวลาของปฏิทินวันหยุด (ADR-0007) · ทุกงานรันซ้ำได้โดยไม่สร้างข้อมูลซ้ำ
 * prepareNextYear: เดือนธันวาคม สร้าง draft ปีหน้าตามชื่อปฏิทินของปีนี้แล้วนำเข้าวันหยุด (ดึงไม่ได้ วันถัดไปลองใหม่)
 * rollover: 1 มกราคม เปิดใช้ draft ของปีใหม่ เก็บปีก่อน และย้ายพนักงานไปปฏิทินชื่อเดียวกันของปีใหม่
 */
class CalendarRollover
{
    public function __construct(private readonly ThaiHolidayImporter $importer) {}

    /** @return list<string> สรุปผลแต่ละปฏิทิน */
    public function prepareNextYear(Carbon $today): array
    {
        $year = $today->year + 1;
        $log = [];
        $current = HolidayCalendar::where('year', $today->year)->where('status', '!=', HolidayCalendar::ARCHIVED)
            ->get(['company_id', 'name'])->unique(fn ($c) => $c->company_id.'|'.$c->name);

        foreach ($current as $source) {
            $draft = HolidayCalendar::firstOrCreate(
                ['company_id' => $source->company_id, 'name' => $source->name, 'year' => $year],
                ['status' => HolidayCalendar::DRAFT],
            );
            $hasImport = $draft->holidays()->where('source', Holiday::SOURCE_GOOGLE)->exists();
            if ($draft->status !== HolidayCalendar::DRAFT || $hasImport) {
                continue;
            }
            try {
                $result = $this->importer->import($draft);
                $log[] = "{$draft->name} {$year} (บริษัท {$draft->company_id}): นำเข้า {$result['imported']} วัน";
            } catch (ApiException $e) {
                Log::warning('holidays:prepare-next-year import failed', ['calendar_id' => $draft->id, 'error' => $e->getMessage()]);
                $log[] = "{$draft->name} {$year} (บริษัท {$draft->company_id}): สร้าง draft แล้ว แต่นำเข้าไม่สำเร็จ จะลองใหม่ครั้งถัดไป";
            }
        }

        return $log;
    }

    /** @return list<string> */
    public function rollover(Carbon $today): array
    {
        $year = $today->year;
        $log = [];

        DB::transaction(function () use ($year, &$log) {
            foreach (HolidayCalendar::where('year', $year)->where('status', HolidayCalendar::DRAFT)->get() as $next) {
                $previousIds = HolidayCalendar::where('company_id', $next->company_id)->where('name', $next->name)
                    ->where('year', '<', $year)->pluck('id');
                $moved = Employment::whereIn('calendar_id', $previousIds)->update(['calendar_id' => $next->id]);
                $next->update(['status' => HolidayCalendar::ACTIVE]);
                $log[] = "{$next->name} {$year} (บริษัท {$next->company_id}): เปิดใช้แล้ว ย้ายพนักงาน {$moved} คน";
            }

            $archived = HolidayCalendar::where('year', '<', $year)->where('status', '!=', HolidayCalendar::ARCHIVED)
                ->update(['status' => HolidayCalendar::ARCHIVED]);
            $log[] = "เก็บปฏิทินปีก่อน {$archived} ปฏิทิน";
        });

        return $log;
    }
}
