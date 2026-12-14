<?php

namespace App\Http\Controllers\Api\V1\Organization;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\AuditTrail;
use Illuminate\Database\Eloquent\Model;

/**
 * ฐานของหน้าองค์กร (Feature 2)
 * ชั้นที่ 1 ของ ADR-0006 ตรวจ role ที่ route: อ่านได้ SA, ADMIN, HR (ใช้เป็นตัวเลือกในฟอร์มพนักงาน Feature 3)
 * · แก้ได้ SA, ADMIN และ HR (ADMIN และ HR เฉพาะบริษัทตน) · เพิ่มและลบบริษัทได้ SA เท่านั้น
 * ชั้นที่ 2 กรองบริษัทด้วย scope visibleTo และ ensureOwnCompany · ทุกการแก้บันทึกลง AUDIT_LOG พร้อมค่าก่อน–หลัง
 */
abstract class OrganizationController extends Controller
{
    /** ชื่อตารางตาม ER ที่ใช้ใน AUDIT_LOG.target_table */
    abstract protected function auditTable(): string;

    /** field ที่บันทึกลง AUDIT_LOG */
    abstract protected function auditFields(): array;

    protected function auditCreated(User $actor, Model $model): void
    {
        AuditTrail::record($actor, AuditTrail::CREATE, $this->auditTable(), $model->getKey(),
            null, $model->only($this->auditFields()), $this->companyIdOf($model));
    }

    /**
     * บันทึกการแก้ไขเฉพาะ field ที่เปลี่ยนจริง พร้อมชื่อของรายการเพื่อให้อ่านในหน้าประวัติระบบได้
     * ต้องเรียกก่อน save() เพราะใช้ค่า dirty ของ Model
     */
    protected function auditUpdating(User $actor, Model $model): void
    {
        $changed = array_intersect_key($model->getDirty(), array_flip($this->auditFields()));
        if ($changed === []) {
            return;
        }

        $label = ['name' => $model->getOriginal('name')];
        AuditTrail::record($actor, AuditTrail::UPDATE, $this->auditTable(), $model->getKey(),
            $label + array_intersect_key($model->getOriginal(), $changed), $label + $changed, $this->companyIdOf($model));
    }

    protected function auditDeleted(User $actor, Model $model): void
    {
        AuditTrail::record($actor, AuditTrail::DELETE, $this->auditTable(), $model->getKey(),
            $model->only($this->auditFields()), null, $this->companyIdOf($model));
    }

    protected function companyIdOf(Model $model): ?int
    {
        return $model->getAttribute('company_id') ?? $model->getKey();
    }

    /** Admin และ HR เพิ่มหรือย้ายข้อมูลไปบริษัทอื่นไม่ได้ (ADR-0006 ชั้นที่ 2) */
    protected function ensureOwnCompany(User $actor, mixed $companyId): void
    {
        if (! $actor->isSuperAdmin() && (int) $companyId !== $actor->companyId()) {
            throw $this->invalid(['company_id' => ['เลือกได้เฉพาะบริษัทที่ท่านสังกัด']]);
        }
    }

    /** ลบหรือย้ายบริษัทไม่ได้เพราะยังมีข้อมูลอ้างถึง (ADR-0004: 409 พร้อม code เฉพาะ) */
    protected function inUse(string $code, string $message): ApiException
    {
        return new ApiException(409, $code, $message);
    }

    /** @param array<string, list<string>> $errors */
    protected function invalid(array $errors): ApiException
    {
        return new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', $errors);
    }
}
