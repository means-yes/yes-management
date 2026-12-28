<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Query\JoinClause;
use Illuminate\Support\Facades\DB;

/** ER: HOLIDAY · type = public / substitute / company · source = google (นำเข้า) / manual (HR เพิ่มเอง) */
class Holiday extends Model
{
    public const TYPES = ['public', 'substitute', 'company'];

    public const SOURCE_GOOGLE = 'google';

    public const SOURCE_MANUAL = 'manual';

    protected $fillable = ['calendar_id', 'holiday_date', 'name', 'type', 'source', 'thai_holiday_id'];

    protected function casts(): array
    {
        return ['holiday_date' => 'date:Y-m-d'];
    }

    public function calendar(): BelongsTo
    {
        return $this->belongsTo(HolidayCalendar::class, 'calendar_id');
    }

    /**
     * วันหยุดของปฏิทินชุดเดียวกันทุกปี (บริษัทและชื่อเดียวกัน) ใช้ทุกจุดที่อ่านวันหยุดของพนักงาน
     * EMPLOYMENT.calendar_id ชี้ปฏิทินได้ปีเดียว วันหยุดของปีหน้าและปีก่อนจึงต้องอ่านจากปฏิทินปีอื่นของชุดเดียวกัน
     * แต่ละปฏิทินมีเฉพาะวันในปีของตน ผลจึงไม่ซ้ำวัน
     */
    public function scopeOfCalendarSeries(Builder $query, int $calendarId): void
    {
        $query->whereIn('holidays.calendar_id', DB::table('holiday_calendars as own')
            ->join('holiday_calendars as series', fn (JoinClause $join) => $join
                ->on('series.company_id', '=', 'own.company_id')->on('series.name', '=', 'own.name'))
            ->where('own.id', $calendarId)
            ->select('series.id'));
    }
}
