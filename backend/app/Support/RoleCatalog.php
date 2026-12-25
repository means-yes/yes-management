<?php

namespace App\Support;

use App\Models\ApprovalFlow;
use App\Models\Role;

/**
 * ข้อมูลของ role 6 แบบตาม docs/er-diagram.md ตาราง Role และ ADR-0006 (INTERN เพิ่ม 21 ธ.ค. 2569)
 * ใช้ทั้งในตารางสิทธิ์ของ role (หน้าจอ) และในการตรวจว่าใครกำหนด role ใดให้ใครได้ (Policy) เพื่อให้ 2 ที่ไม่ขัดกัน
 */
class RoleCatalog
{
    /** role ที่ HR และ Admin จัดการได้ (บัญชี, role, เปิด/ปิดบัญชี) */
    public const GENERAL_ROLES = [Role::EMPLOYEE, Role::LEAD, Role::INTERN];

    /** ผู้ที่เข้าหน้าบัญชีผู้ใช้และ Role ได้ */
    public const ACCOUNT_MANAGERS = [Role::SUPER_ADMIN, Role::ADMIN, Role::HR];

    /** @return list<string> role ที่ผู้ใช้ role นี้กำหนดให้บัญชีอื่นได้ */
    public static function assignableBy(?string $actorRole): array
    {
        return match ($actorRole) {
            Role::SUPER_ADMIN => [Role::SUPER_ADMIN, Role::ADMIN, Role::HR, Role::LEAD, Role::EMPLOYEE, Role::INTERN],
            Role::ADMIN, Role::HR => self::GENERAL_ROLES,
            default => [],
        };
    }

    /** @return list<array{code: string, position: string, scope: string, rights: list<string>}> */
    public static function table(): array
    {
        return [
            [
                'code' => Role::SUPER_ADMIN,
                'position' => 'ประธานเจ้าหน้าที่บริหาร / CEO',
                'scope' => 'ทั้ง 2 บริษัท',
                'rights' => [
                    'ทำได้ทุกอย่างของ Admin และ HR',
                    ...self::approvalRights(Role::SUPER_ADMIN),
                    'กำหนด role Admin และ Super admin',
                    'จัดการองค์กรและตั้งค่าระบบ',
                ],
            ],
            [
                'code' => Role::ADMIN,
                'position' => 'ผู้อำนวยการ / Director',
                'scope' => 'บริษัทของตน',
                'rights' => [
                    'ทำได้ทุกอย่างของ HR',
                    'ดู Dashboard รายงาน และข้อมูลส่วนลึกของพนักงานในบริษัท',
                    ...self::approvalRights(Role::ADMIN),
                    'ไม่มีสิทธิ์หน้าองค์กรและตั้งค่าระบบ',
                ],
            ],
            [
                'code' => Role::HR,
                'position' => 'ผู้จัดการ / Manager',
                'scope' => 'บริษัทของตน',
                'rights' => [
                    'จัดการพนักงาน โควตา ทดลองงาน วันหยุด ทรัพย์สิน และการแจ้งเตือน',
                    'สร้างบัญชี เปลี่ยน role และเปิด/ปิดบัญชี เฉพาะ Employee, Lead และ Intern',
                    ...self::approvalRights(Role::HR),
                ],
            ],
            [
                'code' => Role::LEAD,
                'position' => 'หัวหน้าทีม / Team Lead',
                'scope' => 'ข้อมูลของตนเองและทีมของตน',
                'rights' => [
                    'ทำได้ทุกอย่างของ Employee',
                    'ดูการลงเวลา การลา และ Dashboard ของทีมตนเอง',
                    ...self::approvalRights(Role::LEAD),
                ],
            ],
            [
                'code' => Role::EMPLOYEE,
                'position' => 'พนักงาน',
                'scope' => 'ข้อมูลของตนเองและภาพรวมบริษัท',
                'rights' => [
                    'ลงเวลา ยื่นลา ยื่นคำขอแก้เวลาและคำขอทรัพย์สิน',
                    'ดูข้อมูลของตนเอง',
                ],
            ],
            [
                'code' => Role::INTERN,
                'position' => 'นักศึกษาฝึกงาน',
                'scope' => 'ข้อมูลของตนเองและภาพรวมบริษัท',
                'rights' => [
                    'ทำได้ทุกอย่างของ Employee ยกเว้นการลา',
                    'ยื่นลาได้เฉพาะประเภทลาสำหรับ Intern (ลาไม่รับค่าจ้าง)',
                ],
            ],
        ];
    }

    /** @return list<string> คำขอที่ role นี้อนุมัติได้ตาม APPROVAL_FLOW ณ ตอนนี้ (ADR-0009) · บอกขั้นเฉพาะประเภทที่มีหลายขั้น */
    private static function approvalRights(string $approver): array
    {
        $rights = [];
        foreach (ApprovalFlow::allSteps() as $type => $steps) {
            foreach ($steps as $index => $step) {
                if (in_array($approver, $step, true)) {
                    $rights[] = ApprovalFlow::TYPE_LABELS[$type].(count($steps) > 1 ? ' (ขั้นที่ '.($index + 1).')' : '');
                }
            }
        }

        return $rights === [] ? [] : ['อนุมัติ'.implode(' · ', $rights).($approver === Role::LEAD ? ' ของทีมที่ตนเป็นหัวหน้า' : '')];
    }
}
