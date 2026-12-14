<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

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
}
