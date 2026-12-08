<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** ER: EMERGENCY_CONTACT · ฟอร์มหน้า 2 */
class EmergencyContact extends Model
{
    public const FIELDS = ['first_name', 'last_name', 'relationship', 'phone'];

    protected $fillable = ['employee_id', ...self::FIELDS];
}
