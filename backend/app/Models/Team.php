<?php

namespace App\Models;

use App\Models\Concerns\BelongsToCompany;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

// ER: TEAM · สังกัด (ทีม) ใช้ตรวจการลาซ้อน (Feature 5) และขอบเขตที่ Lead มองเห็น (ADR-0006)
class Team extends Model
{
    use BelongsToCompany, HasFactory;

    protected $fillable = ['company_id', 'lead_employee_id', 'name'];

    public function lead(): BelongsTo
    {
        return $this->belongsTo(Employee::class, 'lead_employee_id');
    }

    /** สมาชิกของทีมคือพนักงานที่ EMPLOYEE_ORG.team_id ชี้มาที่ทีมนี้ */
    public function members(): HasMany
    {
        return $this->hasMany(EmployeeOrg::class);
    }
}
