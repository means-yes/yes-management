<?php

namespace App\Support\Organization;

use App\Models\Employee;
use App\Models\Role;
use App\Models\Team;
use App\Models\User;
use App\Support\AuditTrail;

/**
 * ซิงก์ role Lead ของบัญชีกับหัวหน้าทีม (TEAM.lead_employee_id) · ผู้ใช้ยืนยันกติกา 18 ธ.ค. 2569 (test-plan TL1–TL6)
 *
 * - บัญชีเปลี่ยนเป็น Lead (หน้าบัญชีผู้ใช้ เพิ่มพนักงาน รับกลับเข้าทำงาน): ทีมที่สังกัดยังไม่มีหัวหน้า = ตั้งเป็นหัวหน้าทีม
 *   ทีมมีหัวหน้าคนอื่นอยู่แล้ว = ไม่แทนที่ ให้ไปเปลี่ยนที่หน้าองค์กร
 * - บัญชีเปลี่ยนจาก Lead เป็น Employee: ปลดจากหัวหน้าทุกทีม เพราะ Employee ไม่มีสิทธิ์เห็นภาพรวมทีม
 *   (เปลี่ยนจาก Lead เป็น HR, Admin หรือ Super admin คงเป็นหัวหน้าทีม เพราะ role เหล่านั้นเป็นหัวหน้าทีมได้)
 * - หน้าองค์กรตั้งหัวหน้าทีมที่บัญชีเป็น Employee: เปลี่ยน role เป็น Lead ให้ (HR, Admin, Super admin คง role เดิม)
 *
 * ทุกการเปลี่ยนบันทึก AUDIT_LOG (TEAM, USER_ACCOUNT) พร้อมเหตุผลว่าเปลี่ยนอัตโนมัติจากอะไร
 * ต้องเรียกใน transaction เดียวกับการเปลี่ยน role หรือหัวหน้าทีม
 */
class TeamLeadSync
{
    /**
     * @return array{assigned_team: string|null, team_has_lead: string|null, released_teams: list<string>}
     */
    public static function afterRoleChange(User $account, ?string $oldRole, string $newRole, ?User $actor): array
    {
        $result = ['assigned_team' => null, 'team_has_lead' => null, 'released_teams' => []];
        // ไม่ข้ามกรณี role เดิมเป็น Lead อยู่แล้ว เพราะรับกลับเข้าทำงานเป็น Lead อีกรอบต้องตั้งหัวหน้าทีมใหม่ได้
        $employee = $account->employee()->with('org.team')->first();
        if ($employee === null) {
            return $result;
        }

        if ($newRole === Role::LEAD) {
            $team = $employee->org?->team;
            if ($team === null || $team->lead_employee_id === $employee->id) {
                return $result;
            }
            if ($team->lead_employee_id !== null) {
                $result['team_has_lead'] = $team->name;

                return $result;
            }
            // หัวหน้าทีมต้องยังทำงานอยู่ บัญชีเปิดอยู่ และสังกัดบริษัทเดียวกับทีม (กติกาเดียวกับ TeamController)
            if ($employee->status !== Employee::STATUS_ACTIVE || ! $account->is_active
                || (int) $team->company_id !== (int) $employee->org->company_id) {
                return $result;
            }
            self::setLead($team, $employee->id, $actor, 'ตั้งเป็นหัวหน้าทีมอัตโนมัติ เนื่องจากบัญชี '.$account->email.' เปลี่ยนเป็น Lead');
            $result['assigned_team'] = $team->name;

            return $result;
        }

        // Intern ไม่มีสิทธิ์เห็นภาพรวมทีมเช่นเดียวกับ Employee (รับกลับเข้าทำงานจาก Lead เป็น Intern · 21 ธ.ค. 2569)
        if ($oldRole === Role::LEAD && in_array($newRole, [Role::EMPLOYEE, Role::INTERN], true)) {
            $label = $newRole === Role::INTERN ? 'Intern' : 'Employee';
            foreach (Team::where('lead_employee_id', $employee->id)->orderBy('id')->get() as $team) {
                self::setLead($team, null, $actor, 'ปลดหัวหน้าทีมอัตโนมัติ เนื่องจากบัญชี '.$account->email.' เปลี่ยนจาก Lead เป็น '.$label);
                $result['released_teams'][] = $team->name;
            }
        }

        return $result;
    }

    /**
     * หลังหน้าองค์กรบันทึกหัวหน้าทีม: บัญชีของหัวหน้าที่เป็น Employee เปลี่ยนเป็น Lead
     *
     * @return string|null อีเมลบัญชีที่ถูกเปลี่ยน role (null = ไม่ได้เปลี่ยน)
     */
    public static function promoteTeamLead(Team $team, User $actor): ?string
    {
        if ($team->lead_employee_id === null) {
            return null;
        }
        $account = User::with('role')->where('employee_id', $team->lead_employee_id)->first();
        if ($account === null || $account->roleCode() !== Role::EMPLOYEE) {
            return null;
        }

        $account->role()->associate(Role::where('code', Role::LEAD)->firstOrFail());
        $account->save();
        AuditTrail::record($actor, AuditTrail::UPDATE, 'USER_ACCOUNT', $account->id,
            ['email' => $account->email, 'role' => Role::EMPLOYEE],
            ['email' => $account->email, 'role' => Role::LEAD],
            $account->companyId(), 'เปลี่ยน role อัตโนมัติ เนื่องจากถูกตั้งเป็นหัวหน้าทีม '.$team->name);

        return $account->email;
    }

    /** ข้อความต่อท้ายข้อความสำเร็จ ให้ผู้ใช้รู้ว่าหัวหน้าทีมเปลี่ยนตามหรือไม่ */
    public static function describe(array $result): string
    {
        $notes = [];
        if ($result['assigned_team'] !== null) {
            $notes[] = 'ตั้งเป็นหัวหน้าทีม '.$result['assigned_team'].' แล้ว';
        }
        if ($result['team_has_lead'] !== null) {
            $notes[] = 'ทีม '.$result['team_has_lead'].' มีหัวหน้าทีมอยู่แล้ว หากต้องการเปลี่ยนหัวหน้าทีม กรุณาแก้ที่หน้าองค์กร';
        }
        if ($result['released_teams'] !== []) {
            $notes[] = 'ปลดจากหัวหน้าทีม '.implode(', ', $result['released_teams']).' แล้ว';
        }

        return $notes === [] ? '' : ' · '.implode(' · ', $notes);
    }

    private static function setLead(Team $team, ?int $employeeId, ?User $actor, string $reason): void
    {
        $old = $team->lead_employee_id;
        $team->forceFill(['lead_employee_id' => $employeeId])->save();
        AuditTrail::record($actor, AuditTrail::UPDATE, 'TEAM', $team->id,
            ['name' => $team->name, 'lead_employee_id' => $old],
            ['name' => $team->name, 'lead_employee_id' => $employeeId],
            $team->company_id, $reason);
    }
}
