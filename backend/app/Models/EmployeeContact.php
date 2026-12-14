<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** ER: EMPLOYEE_CONTACT · ฟอร์มหน้า 2 */
class EmployeeContact extends Model
{
    protected $fillable = ['employee_id', 'work_phone', 'personal_email', 'personal_phone', 'line_id'];
}
