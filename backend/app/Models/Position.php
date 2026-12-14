<?php

namespace App\Models;

use App\Models\Concerns\BelongsToCompany;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

// ER: POSITION · ตำแหน่งงานที่บริษัทมี
class Position extends Model
{
    use BelongsToCompany, HasFactory;

    protected $fillable = ['company_id', 'name'];

    public function employeeOrgs(): HasMany
    {
        return $this->hasMany(EmployeeOrg::class);
    }
}
