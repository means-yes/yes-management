<?php

namespace App\Models\Concerns;

use App\Models\Company;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * ข้อมูลองค์กรที่ผูกกับบริษัทผ่านคอลัมน์ company_id (POSITION, TEAM, OFFICE_LOCATION)
 * ADR-0006 ชั้นที่ 2: Super admin เห็นทุกบริษัท คนอื่นเห็นเฉพาะบริษัทของตน ผลที่หาไม่เจอต้องตอบ 404
 */
trait BelongsToCompany
{
    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function scopeVisibleTo(Builder $query, User $actor): Builder
    {
        if ($actor->isSuperAdmin()) {
            return $query;
        }

        return $query->where($query->qualifyColumn('company_id'), $actor->companyId() ?? 0);
    }

    /** ชื่อที่แสดงในตารางและตัวเลือก เช่น "บริษัท ตัวอย่าง หนึ่ง จำกัด — สำนักงานใหญ่" */
    public function companyLabel(): ?string
    {
        return $this->company?->label();
    }
}
