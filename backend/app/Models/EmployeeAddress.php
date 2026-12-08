<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** ER: EMPLOYEE_ADDRESS · ฟอร์มหน้า 2 · address_type = registered / current */
class EmployeeAddress extends Model
{
    public const REGISTERED = 'registered';

    public const CURRENT = 'current';

    public const FIELDS = ['country', 'address_line', 'subdistrict', 'district', 'province', 'postal_code'];

    protected $fillable = ['employee_id', 'address_type', ...self::FIELDS];
}
