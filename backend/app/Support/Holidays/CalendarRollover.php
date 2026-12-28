<?php

namespace App\Support\Holidays;

use App\Exceptions\ApiException;
use App\Models\Employee;
use App\Models\Employment;
use App\Models\Holiday;
use App\Models\HolidayCalendar;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * งานตามเวลาของปฏิทินวันหยุด (ADR-0007) · ทุกงานรันซ้ำได้โดยไม่สร้างข้อมูลซ้ำ
 * prepareNextYear: เดือนธันวาคม สร้าง draft ปีหน้าตามชื่อปฏิทินของปีนี้แล้วนำเข้าวันหยุด (ดึงไม่ได้ วันถัดไปลองใหม่)
 * rollover: เปิดใช้ปฏิทินของปีปัจจุบัน เก็บปีก่อน และย้ายพนักงานไปปฏิทินชื่อเดียวกัน ตรวจทุกชั่วโมงเพื่อตามเก็บรอบที่พลาด (28 ธ.ค. 2569)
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
            ->get(['company_id', 'name'])->unique(self::key(...));

        foreach ($current as $source) {
            $next = self::firstOrDraft($source, $year);
            // นำเข้าก่อนเดือนธันวาคม แหล่งข้อมูลอาจยังไม่มีวันพระครบ จึงนำเข้าใหม่ 1 ครั้งในเดือนนี้
            $isImported = $next->holidays()->where('source', Holiday::SOURCE_GOOGLE)
                ->where('created_at', '>=', $today->copy()->startOfMonth())->exists();
            if ($next->status === HolidayCalendar::ARCHIVED || $isImported) {
                continue;
            }
            $log[] = $this->import($next)['message'];
        }

        return $log;
    }

    /** @return list<string> */
    public function rollover(Carbon $today): array
    {
        $year = $today->year;
        $yearStart = $today->copy()->startOfYear();
        $log = [];

        // ชุดปฏิทินที่ยังไม่ได้ขึ้นปีใหม่: สร้างของปีปัจจุบันถ้าไม่มี (เช่น scheduler หยุดตลอดเดือนธันวาคม)
        $pending = self::pendingSeries($year, $yearStart);
        foreach ($pending as $source) {
            self::firstOrDraft($source, $year);
        }

        foreach (HolidayCalendar::where('year', $year)->where('status', '!=', HolidayCalendar::ARCHIVED)->get() as $next) {
            $isPending = $pending->has(self::key($next));
            // ร่างที่ HR สร้างระหว่างปีและไม่มีปีก่อนรออยู่ ให้ HR กดเปิดใช้เอง
            $isPreparedDraft = $next->status === HolidayCalendar::DRAFT && $next->created_at?->lt($yearStart);
            if (! $isPending && ! $isPreparedDraft) {
                continue;
            }
            // ไม่เปิดใช้ปฏิทินที่ไม่มีวันหยุดเพราะดึงข้อมูลไม่สำเร็จ ลองใหม่ชั่วโมงถัดไป
            if ($next->status === HolidayCalendar::DRAFT && $next->holidays()->doesntExist()) {
                $result = $this->import($next);
                $log[] = $result['message'];
                if (! $result['ok']) {
                    continue;
                }
            }
            $log[] = self::switchTo($next, $yearStart);
        }

        return $log;
    }

    private static function switchTo(HolidayCalendar $next, Carbon $yearStart): string
    {
        return DB::transaction(function () use ($next, $yearStart) {
            $previous = fn () => HolidayCalendar::where('company_id', $next->company_id)->where('name', $next->name)->where('year', '<', $next->year);
            $moved = Employment::whereIn('calendar_id', $previous()->pluck('id'))->update(['calendar_id' => $next->id]);
            $previous()->where('status', '!=', HolidayCalendar::ARCHIVED)->where('updated_at', '<', $yearStart)
                ->update(['status' => HolidayCalendar::ARCHIVED]);
            $next->update(['status' => HolidayCalendar::ACTIVE]);

            return self::label($next).": เปิดใช้แล้ว ย้ายพนักงาน {$moved} คน";
        });
    }

    /**
     * ปฏิทินปีก่อนที่ยังไม่ถูกเก็บ หรือยังมีพนักงานที่ทำงานอยู่ใช้ · ปฏิทินเก่าที่ HR นำกลับมาแก้ในปีนี้ไม่นับ (updated_at อยู่ในปีนี้)
     *
     * @return Collection<string, HolidayCalendar>
     */
    private static function pendingSeries(int $year, Carbon $yearStart): Collection
    {
        return HolidayCalendar::where('year', '<', $year)
            ->where(fn (Builder $q) => $q
                ->where(fn (Builder $open) => $open->where('status', '!=', HolidayCalendar::ARCHIVED)->where('updated_at', '<', $yearStart))
                ->orWhereHas('employments.employee', fn (Builder $e) => $e->where('status', Employee::STATUS_ACTIVE)))
            ->get(['company_id', 'name'])->keyBy(self::key(...))->toBase();
    }

    private static function firstOrDraft(HolidayCalendar $source, int $year): HolidayCalendar
    {
        return HolidayCalendar::firstOrCreate(
            ['company_id' => $source->company_id, 'name' => $source->name, 'year' => $year],
            ['status' => HolidayCalendar::DRAFT],
        );
    }

    /** @return array{ok: bool, message: string} */
    private function import(HolidayCalendar $calendar): array
    {
        try {
            $result = $this->importer->import($calendar);

            return ['ok' => true, 'message' => self::label($calendar).": นำเข้า {$result['imported']} วัน"];
        } catch (ApiException $e) {
            Log::warning('holiday calendar import failed', ['calendar_id' => $calendar->id, 'error' => $e->getMessage()]);

            return ['ok' => false, 'message' => self::label($calendar).': นำเข้าไม่สำเร็จ จะลองใหม่ครั้งถัดไป'];
        }
    }

    private static function key(HolidayCalendar $calendar): string
    {
        return $calendar->company_id.'|'.$calendar->name;
    }

    private static function label(HolidayCalendar $calendar): string
    {
        return "{$calendar->name} {$calendar->year} (บริษัท {$calendar->company_id})";
    }
}
