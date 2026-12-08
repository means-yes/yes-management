<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\Relations\HasOneThrough;

class Employee extends Model
{
    use HasFactory;

    public const STATUS_ACTIVE = 'active';

    public const STATUS_RESIGNED = 'resigned';

    protected $fillable = ['employee_code', 'status'];

    public function user(): HasOne
    {
        return $this->hasOne(User::class);
    }

    public function org(): HasOne
    {
        return $this->hasOne(EmployeeOrg::class);
    }

    public function company(): HasOneThrough
    {
        return $this->hasOneThrough(Company::class, EmployeeOrg::class, 'employee_id', 'id', 'id', 'company_id');
    }
}
