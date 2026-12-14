<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** บริษัทหยุดวันสำคัญของไทยวันนี้หรือไม่ · ตั้งครั้งเดียว ใช้ทุกปี (ADR-0007) */
class CompanyThaiHoliday extends Model
{
    protected $fillable = ['company_id', 'thai_holiday_id', 'observed'];

    protected function casts(): array
    {
        return ['observed' => 'boolean'];
    }
}
