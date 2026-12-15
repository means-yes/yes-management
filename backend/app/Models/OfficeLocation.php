<?php

namespace App\Models;

use App\Models\Concerns\BelongsToCompany;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * ER: OFFICE_LOCATION · จุด check in
 * Feature 4 ต้อง query แถวนี้ใหม่ทุกครั้งที่ check in และห้าม cache ค่า radius_m เพื่อให้ค่าที่ Super admin แก้มีผลทันที (test-plan C6)
 */
class OfficeLocation extends Model
{
    use BelongsToCompany, HasFactory;

    protected $fillable = ['company_id', 'name', 'wifi_name', 'wifi_ip', 'require_ip', 'latitude', 'longitude', 'require_gps', 'radius_m'];

    protected function casts(): array
    {
        return [
            'latitude' => 'float',
            'longitude' => 'float',
            'radius_m' => 'integer',
            'require_ip' => 'boolean',
            'require_gps' => 'boolean',
        ];
    }

    public function employeeOrgs(): HasMany
    {
        return $this->hasMany(EmployeeOrg::class, 'location_id');
    }
}
