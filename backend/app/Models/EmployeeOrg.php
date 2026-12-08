<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

// ER: EMPLOYEE_ORG · 1 ต่อ 1 กับ EMPLOYEE
class EmployeeOrg extends Model
{
    protected $fillable = ['employee_id', 'company_id', 'team_id', 'position_id', 'location_id', 'job_level', 'start_date'];

    protected function casts(): array
    {
        return ['start_date' => 'date:Y-m-d'];
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function team(): BelongsTo
    {
        return $this->belongsTo(Team::class);
    }

    public function position(): BelongsTo
    {
        return $this->belongsTo(Position::class);
    }

    public function location(): BelongsTo
    {
        return $this->belongsTo(OfficeLocation::class, 'location_id');
    }
}
