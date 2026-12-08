<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** วันสำคัญของไทยจาก feed (ADR-0007) · kind = public / observance */
class ThaiHoliday extends Model
{
    public const PUBLIC = 'public';

    public const OBSERVANCE = 'observance';

    protected $fillable = ['name', 'kind'];
}
