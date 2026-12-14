<?php

namespace App\Policies;

use App\Models\Role;
use App\Models\User;
use App\Support\RoleCatalog;

/**
 * ADR-0006 ชั้นที่ 3: สิทธิ์จัดการบัญชีของผู้อื่น (Feature 1)
 * ใช้หลังผ่านชั้นที่ 1 (role) และชั้นที่ 2 (บริษัท) แล้ว
 */
class UserPolicy
{
    /**
     * จัดการบัญชีนี้ได้หรือไม่
     * - ห้ามจัดการบัญชีตนเอง เพื่อไม่ให้ปิดบัญชีหรือลดสิทธิ์ตัวเองจนเข้าระบบไม่ได้
     *   กฎนี้ทำให้ระบบเหลือ Super admin อย่างน้อย 1 คนเสมอ เพราะผู้ที่จัดการบัญชี Super admin ได้ต้องเป็น Super admin ที่ใช้งานอยู่
     * - Super admin จัดการได้ทุกบัญชี
     * - Admin และ HR จัดการได้เฉพาะบัญชี Employee และ Lead (CLAUDE.md, ER ตาราง Role)
     */
    public function manage(User $actor, User $target): bool
    {
        if ($actor->is($target)) {
            return false;
        }

        if ($actor->isSuperAdmin()) {
            return true;
        }

        return $actor->hasRole(Role::ADMIN, Role::HR)
            && in_array($target->roleCode(), RoleCatalog::GENERAL_ROLES, true);
    }

    /** กำหนด role ใหม่ได้หรือไม่ (เทสต์ R3: HR กำหนด Admin หรือ Super admin ได้ 403) */
    public function assignRole(User $actor, User $target, string $newRole): bool
    {
        return $this->manage($actor, $target)
            && in_array($newRole, RoleCatalog::assignableBy($actor->roleCode()), true);
    }

    public function toggleActive(User $actor, User $target): bool
    {
        return $this->manage($actor, $target);
    }

    public function resendSetup(User $actor, User $target): bool
    {
        return $this->manage($actor, $target);
    }
}
