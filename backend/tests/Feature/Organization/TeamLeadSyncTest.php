<?php

namespace Tests\Feature\Organization;

use App\Models\AuditLog;
use App\Models\Employee;
use App\Models\Role;
use App\Models\Team;
use App\Models\User;
use Illuminate\Testing\TestResponse;
use Tests\Feature\Employees\EmployeeTestCase;

/**
 * ซิงก์ role Lead ของบัญชีกับหัวหน้าทีม (ผู้ใช้ยืนยันกติกา 18 ธ.ค. 2569 · App\Support\Organization\TeamLeadSync)
 * test-plan TL1–TL6
 */
class TeamLeadSyncTest extends EmployeeTestCase
{
    private function teamA(): Team
    {
        return Team::findOrFail($this->org[$this->companyA->id]['team']);
    }

    private function newEmployeeAccount(string $key, string $role = Role::EMPLOYEE): User
    {
        $this->users[$key] = User::factory()->withRole($role)->forCompany($this->companyA)->create(['email' => "{$key}@example.com"]);

        return $this->users[$key];
    }

    private function changeRole(string $actor, string $key, string $role): TestResponse
    {
        return $this->as($actor)->putJson("/api/v1/accounts/{$this->users[$key]->id}/role", ['role_code' => $role, 'reason' => 'ทดสอบ']);
    }

    /** TL1 เปลี่ยนเป็น Lead ที่หน้าบัญชีผู้ใช้: ทีมว่างตั้งให้ · ทีมมีหัวหน้าแล้วไม่แทนที่ · ไม่มีทีมไม่ทำอะไร */
    public function test_tl1_role_change_to_lead_assigns_empty_team_only(): void
    {
        $team = $this->teamA();
        $this->assignOrg('emp', ['team_id' => $team->id]);
        $this->newEmployeeAccount('emp2');
        $this->assignOrg('emp2', ['team_id' => $team->id]);

        $this->changeRole('hr', 'emp', Role::LEAD)->assertOk()
            ->assertJsonPath('data.role.code', Role::LEAD)
            ->assertJsonPath('message', fn ($m) => str_contains($m, 'ตั้งเป็นหัวหน้าทีม '.$team->name));
        $this->assertSame($this->employeeId('emp'), $team->fresh()->lead_employee_id);
        $log = AuditLog::where('target_table', 'TEAM')->where('target_id', $team->id)->latest('id')->firstOrFail();
        $this->assertSame($this->employeeId('emp'), $log->new_values['lead_employee_id']);
        $this->assertSame($this->users['hr']->id, $log->user_id);

        // ทีมมีหัวหน้าแล้ว: คนที่ 2 เป็น Lead ได้ แต่หัวหน้าทีมยังเป็นคนเดิม และแจ้งให้ไปเปลี่ยนที่หน้าองค์กร
        $this->changeRole('hr', 'emp2', Role::LEAD)->assertOk()
            ->assertJsonPath('message', fn ($m) => str_contains($m, 'มีหัวหน้าทีมอยู่แล้ว'));
        $this->assertSame($this->employeeId('emp'), $team->fresh()->lead_employee_id);

        // ไม่มีทีม: เปลี่ยน role อย่างเดียว ข้อความไม่มีเรื่องทีม
        $this->newEmployeeAccount('solo');
        $this->changeRole('hr', 'solo', Role::LEAD)->assertOk()->assertJsonPath('message', 'อัปเดตบทบาทผู้ใช้งานเรียบร้อยแล้ว');
    }

    /** TL2 Lead → Employee ปลดจากทุกทีมที่เป็นหัวหน้า · Lead → HR คงเป็นหัวหน้าทีม */
    public function test_tl2_lead_demoted_to_employee_is_released_from_all_teams(): void
    {
        $team = $this->teamA();
        $other = Team::factory()->create(['company_id' => $this->companyA->id, 'name' => 'ทีมอื่น']);
        $team->update(['lead_employee_id' => $this->employeeId('lead')]);
        $other->update(['lead_employee_id' => $this->employeeId('lead')]);

        $this->changeRole('hr', 'lead', Role::EMPLOYEE)->assertOk()
            ->assertJsonPath('message', fn ($m) => str_contains($m, 'ปลดจากหัวหน้าทีม') && str_contains($m, 'ทีมอื่น'));
        $this->assertNull($team->fresh()->lead_employee_id);
        $this->assertNull($other->fresh()->lead_employee_id);
        $this->assertSame(2, AuditLog::where('target_table', 'TEAM')->where('action', 'update')->count());

        // Lead ที่เลื่อนเป็น HR ยังเป็นหัวหน้าทีมได้ (role ระดับสูงกว่าเป็นหัวหน้าทีมได้)
        $this->newEmployeeAccount('lead2', Role::LEAD);
        $team->update(['lead_employee_id' => $this->employeeId('lead2')]);
        $this->changeRole('sa', 'lead2', Role::HR)->assertOk();
        $this->assertSame($this->employeeId('lead2'), $team->fresh()->lead_employee_id);
    }

    /** TL3 เพิ่มพนักงานเป็น Lead และรับกลับเข้าทำงานเป็น Lead ตั้งหัวหน้าให้ทีมที่ว่าง */
    public function test_tl3_add_employee_and_rehire_as_lead_assign_empty_team(): void
    {
        $team = $this->teamA();
        $this->createEmployee('hr', null, ['employment' => ['role_code' => 'EMP']]);
        $this->assertNull($team->fresh()->lead_employee_id, 'Employee ต้องไม่ถูกตั้งเป็นหัวหน้าทีม');

        $first = $this->createEmployee('hr', null, ['employment' => ['role_code' => 'LEAD']]);
        $this->assertSame($first->id, $team->fresh()->lead_employee_id);

        $second = $this->createEmployee('hr', null, ['employment' => ['role_code' => 'LEAD']]);
        $this->assertSame($first->id, $team->fresh()->lead_employee_id, 'ทีมที่มีหัวหน้าแล้วต้องไม่ถูกแทนที่');

        // รับกลับเข้าทำงานเป็น Lead ในทีมที่ยังไม่มีหัวหน้า (ทีมบริษัท B)
        $this->as('sa')->postJson("/api/v1/employees/{$second->id}/resign", ['end_date' => '2027-06-30', 'end_reason' => 'resigned'])->assertOk();
        $employment = ['start_date' => '2028-01-03', 'role_code' => 'LEAD'] + $this->payload($this->companyB)['employment'];
        $this->as('sa')->postJson("/api/v1/employees/{$second->id}/rehire", ['employment' => $employment])->assertOk();
        $this->assertSame($second->id, Team::findOrFail($this->org[$this->companyB->id]['team'])->lead_employee_id);
    }

    /** TL4 หน้าองค์กรตั้งหัวหน้าทีม: Employee เปลี่ยนเป็น Lead · HR และ Lead คง role · แก้ชื่อทีมอย่างเดียวไม่เปลี่ยน role */
    public function test_tl4_organization_page_promotes_employee_lead_only(): void
    {
        $team = $this->teamA();

        $this->as('hr')->putJson("/api/v1/teams/{$team->id}", ['lead_employee_id' => $this->employeeId('emp')])->assertOk()
            ->assertJsonPath('message', fn ($m) => str_contains($m, 'เปลี่ยน role ของบัญชี emp@example.com เป็น Lead'));
        $this->assertSame(Role::LEAD, $this->users['emp']->fresh()->roleCode());
        $log = AuditLog::where('target_table', 'USER_ACCOUNT')->where('target_id', $this->users['emp']->id)->latest('id')->firstOrFail();
        $this->assertEquals(['email' => 'emp@example.com', 'role' => Role::EMPLOYEE], $log->old_values);
        $this->assertSame(Role::LEAD, $log->new_values['role']);

        $this->as('hr')->putJson("/api/v1/teams/{$team->id}", ['lead_employee_id' => $this->employeeId('hr')])->assertOk()
            ->assertJsonPath('message', 'อัปเดตข้อมูลทีมและหัวหน้าทีมเรียบร้อยแล้ว');
        $this->assertSame(Role::HR, $this->users['hr']->fresh()->roleCode());

        $this->as('sa')->postJson('/api/v1/teams', [
            'company_id' => $this->companyA->id, 'name' => 'ทีมใหม่', 'lead_employee_id' => $this->employeeId('lead'),
        ])->assertCreated()->assertJsonPath('message', 'เพิ่มทีมใหม่เรียบร้อยแล้ว');
        $this->assertSame(Role::LEAD, $this->users['lead']->fresh()->roleCode());

        // แก้ชื่อทีมที่หัวหน้าเป็น Employee (ข้อมูลเดิม) ไม่ถือว่าตั้งหัวหน้าใหม่ จึงไม่เปลี่ยน role
        $this->newEmployeeAccount('legacy');
        $team->update(['lead_employee_id' => $this->employeeId('legacy')]);
        $this->as('sa')->putJson("/api/v1/teams/{$team->id}", ['name' => 'ทีมชื่อใหม่'])->assertOk();
        $this->assertSame(Role::EMPLOYEE, $this->users['legacy']->fresh()->roleCode());
    }

    /** TL5 บัญชีปิดหรือพนักงานลาออกเปลี่ยนเป็น Lead ไม่ถูกตั้งเป็นหัวหน้าทีม (กติกาเดียวกับหน้าองค์กร) */
    public function test_tl5_inactive_account_is_not_assigned(): void
    {
        $team = $this->teamA();
        $this->assignOrg('emp', ['team_id' => $team->id]);
        $this->users['emp']->forceFill(['is_active' => false])->save();

        $this->changeRole('hr', 'emp', Role::LEAD)->assertOk();
        $this->assertNull($team->fresh()->lead_employee_id);

        $this->newEmployeeAccount('gone');
        $this->assignOrg('gone', ['team_id' => $team->id]);
        Employee::whereKey($this->employeeId('gone'))->update(['status' => Employee::STATUS_RESIGNED]);
        $this->changeRole('sa', 'gone', Role::LEAD)->assertOk();
        $this->assertNull($team->fresh()->lead_employee_id);
    }

    /** TL6 migration ปรับข้อมูลเดิม: เติมเฉพาะทีมว่างที่มี Lead ที่ใช้งานได้ 1 คน */
    public function test_tl6_backfill_migration_fills_unambiguous_teams_only(): void
    {
        $single = $this->teamA();
        $double = Team::factory()->create(['company_id' => $this->companyA->id, 'name' => 'ทีม Lead 2 คน']);
        $led = Team::factory()->create(['company_id' => $this->companyA->id, 'name' => 'ทีมมีหัวหน้า', 'lead_employee_id' => $this->employeeId('hr')]);

        $this->assignOrg('lead', ['team_id' => $single->id]);
        $this->newEmployeeAccount('closedLead', Role::LEAD);
        $this->users['closedLead']->forceFill(['is_active' => false])->save();
        $this->assignOrg('closedLead', ['team_id' => $single->id]); // บัญชีปิด ไม่นับ ทีมนี้จึงยังมี Lead ที่ใช้งานได้ 1 คน

        foreach (['l1', 'l2'] as $key) {
            $this->newEmployeeAccount($key, Role::LEAD);
            $this->assignOrg($key, ['team_id' => $double->id]);
        }
        $this->newEmployeeAccount('l3', Role::LEAD);
        $this->assignOrg('l3', ['team_id' => $led->id]);

        $migration = require database_path('migrations/2026_12_18_130000_sync_team_leads_from_lead_roles.php');
        $migration->up();

        $this->assertSame($this->employeeId('lead'), $single->fresh()->lead_employee_id);
        $this->assertNull($double->fresh()->lead_employee_id, 'ทีมที่มี Lead หลายคนต้องไม่เดาให้');
        $this->assertSame($this->employeeId('hr'), $led->fresh()->lead_employee_id, 'ทีมที่มีหัวหน้าแล้วต้องไม่ถูกเปลี่ยน');
        $this->assertSame(1, AuditLog::where('target_table', 'TEAM')->where('target_id', $single->id)->whereNull('user_id')->count());

        $migration->up(); // รันซ้ำไม่เปลี่ยนอะไรเพิ่ม
        $this->assertSame(1, AuditLog::where('target_table', 'TEAM')->whereNull('user_id')->count());
    }
}
