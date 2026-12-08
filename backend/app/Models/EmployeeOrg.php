<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

// ER: EMPLOYEE_ORG · 1 ต่อ 1 กับ EMPLOYEE
class EmployeeOrg extends Model
{
    protected $fillable = ['employee_id', 'company_id'];

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }
}
