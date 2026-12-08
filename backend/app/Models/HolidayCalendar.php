<?php

namespace App\Models;

use App\Models\Concerns\BelongsToCompany;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** ER: HOLIDAY_CALENDAR · ปฏิทินวันหยุดรายปีของบริษัท */
class HolidayCalendar extends Model
{
    use BelongsToCompany;

    public const DRAFT = 'draft';

    public const ACTIVE = 'active';

    public const ARCHIVED = 'archived';

    public const STATUSES = [self::DRAFT, self::ACTIVE, self::ARCHIVED];

    protected $fillable = ['company_id', 'name', 'year', 'status', 'source_file'];

    protected function casts(): array
    {
        return ['company_id' => 'integer', 'year' => 'integer'];
    }

    public function holidays(): HasMany
    {
        return $this->hasMany(Holiday::class, 'calendar_id')->orderBy('holiday_date');
    }

    public function employments(): HasMany
    {
        return $this->hasMany(Employment::class, 'calendar_id');
    }
}
