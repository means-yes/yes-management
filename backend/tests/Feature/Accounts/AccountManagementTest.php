<?php

namespace Tests\Feature\Accounts;

use App\Models\Company;
use App\Models\EmployeeProfile;
use App\Models\Role;
use App\Models\User;
use App\Notifications\AccountSetupNotification;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Tests\Feature\Auth\AuthTestCase;

/** Feature 1 หน้าบัญชีผู้ใช้และ Role · สิทธิ์ตาม ADR-0006 (test-plan R1–R4, R10, R11) */
class AccountManagementTest extends AuthTestCase
{
    private Company $companyA;

    private Company $companyB;

    /** @var array<string, User> */
    private array $users = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->companyA = Company::factory()->create();
        $this->companyB = Company::factory()->create();

        foreach ([
            'sa' => [Role::SUPER_ADMIN, $this->companyA],
            'admin' => [Role::ADMIN, $this->companyA],
            'hr' => [Role::HR, $this->companyA],
            'lead' => [Role::LEAD, $this->companyA],
            'emp' => [Role::EMPLOYEE, $this->companyA],
            'hrB' => [Role::HR, $this->companyB],
            'empB' => [Role::EMPLOYEE, $this->companyB],
        ] as $key => [$role, $company]) {
            $this->users[$key] = User::factory()->withRole($role)->forCompany($company)->create(['email' => "{$key}@example.com"]);
        }
    }

    /**
     * สลับผู้ใช้ภายในเทสต์เดียว: ต้องล้าง guard และ session ก่อน เพราะ AuthenticateSession ของ Sanctum
     * จะออกจากระบบให้ถ้า session เป็นของผู้ใช้คนก่อน (ระบบจริงแต่ละคนมี session แยกกันจึงไม่เกิดกรณีนี้)
     */
    private function as(string $key): static
    {
        return $this->switchTo($this->users[$key]);
    }

    private function switchTo(User $user): static
    {
        $this->app['auth']->forgetGuards();
        $this->flushSession();

        return $this->actingAs($user, 'web');
    }

    private function id(string $key): int
    {
        return $this->users[$key]->id;
    }

    /** R1 + R10: role ที่ไม่มีสิทธิ์เรียก endpoint ของหน้าผู้ดูแลได้ 403 */
    public function test_employee_and_lead_cannot_use_account_endpoints(): void
    {
        foreach (['emp', 'lead'] as $who) {
            $this->as($who)->getJson('/api/v1/accounts')->assertStatus(403)->assertJsonPath('code', 'FORBIDDEN');
            $this->as($who)->getJson('/api/v1/roles')->assertStatus(403);
            $this->as($who)->postJson('/api/v1/accounts/'.$this->id('emp').'/deactivate')->assertStatus(403);
        }
    }

    public function test_guest_gets_401(): void
    {
        $this->getJson('/api/v1/accounts')->assertStatus(401)->assertJsonPath('code', 'UNAUTHENTICATED');
    }

    /** R2: HR และ Admin เห็นเฉพาะบริษัทตน และขอบัญชีบริษัทอื่นได้ 404 */
    public function test_hr_and_admin_only_see_their_own_company(): void
    {
        $emails = collect($this->as('hr')->getJson('/api/v1/accounts')->assertOk()->json('data'))->pluck('email');

        $this->assertTrue($emails->contains('emp@example.com'));
        $this->assertFalse($emails->contains('empB@example.com'));
        $this->assertFalse($emails->contains('hrB@example.com'));

        foreach (['hr', 'admin'] as $who) {
            $this->as($who)->getJson('/api/v1/accounts/'.$this->id('empB'))->assertStatus(404)->assertJsonPath('code', 'NOT_FOUND');
            $this->as($who)->putJson('/api/v1/accounts/'.$this->id('empB').'/role', ['role_code' => 'LEAD'])->assertStatus(404);
            $this->as($who)->postJson('/api/v1/accounts/'.$this->id('empB').'/deactivate')->assertStatus(404);
        }
        $this->assertTrue($this->users['empB']->fresh()->is_active);
    }

    /** UL3: ตัวกรองบริษัทกรองที่ Backend และไม่เปิดให้ HR เห็นบริษัทอื่น */
    public function test_ul3_company_filter(): void
    {
        $emails = collect($this->as('sa')->getJson('/api/v1/accounts?company_id='.$this->companyB->id)->assertOk()->json('data'))->pluck('email')->sort()->values();
        $this->assertEquals(['empB@example.com', 'hrB@example.com'], $emails->all());

        $this->as('hr')->getJson('/api/v1/accounts?company_id='.$this->companyB->id)->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_super_admin_sees_both_companies(): void
    {
        $emails = collect($this->as('sa')->getJson('/api/v1/accounts')->assertOk()->json('data'))->pluck('email');

        $this->assertTrue($emails->contains('emp@example.com'));
        $this->assertTrue($emails->contains('empB@example.com'));
        $this->as('sa')->getJson('/api/v1/accounts/'.$this->id('empB'))->assertOk()->assertJsonPath('data.company.id', $this->companyB->id);
    }

    public function test_hr_can_switch_employee_and_lead_roles(): void
    {
        $this->as('hr')->putJson('/api/v1/accounts/'.$this->id('emp').'/role', ['role_code' => 'LEAD'])
            ->assertOk()->assertJsonPath('data.role.code', 'LEAD');
        $this->as('hr')->putJson('/api/v1/accounts/'.$this->id('emp').'/role', ['role_code' => 'EMP'])
            ->assertOk()->assertJsonPath('data.role.code', 'EMP');
    }

    /** R3: HR และ Admin กำหนด role HR, Admin หรือ Super admin ไม่ได้ */
    public function test_hr_and_admin_cannot_grant_higher_roles(): void
    {
        foreach (['hr', 'admin'] as $who) {
            foreach (['HR', 'ADMIN', 'SA'] as $role) {
                $this->as($who)->putJson('/api/v1/accounts/'.$this->id('emp').'/role', ['role_code' => $role])
                    ->assertStatus(403)->assertJsonPath('code', 'FORBIDDEN');
            }
        }
        $this->assertSame('EMP', $this->users['emp']->fresh()->roleCode());
    }

    public function test_hr_and_admin_cannot_manage_hr_admin_or_super_admin_accounts(): void
    {
        $this->as('hr')->postJson('/api/v1/accounts/'.$this->id('admin').'/deactivate')->assertStatus(403);
        $this->as('admin')->postJson('/api/v1/accounts/'.$this->id('hr').'/deactivate')->assertStatus(403);
        $this->as('admin')->putJson('/api/v1/accounts/'.$this->id('sa').'/role', ['role_code' => 'EMP'])->assertStatus(403);
        $this->assertTrue($this->users['admin']->fresh()->is_active);
    }

    public function test_super_admin_can_grant_admin_role(): void
    {
        $this->as('sa')->putJson('/api/v1/accounts/'.$this->id('hr').'/role', ['role_code' => 'ADMIN', 'reason' => 'ทดสอบการแต่งตั้ง'])
            ->assertOk()->assertJsonPath('data.role.code', 'ADMIN');
    }

    public function test_nobody_can_change_or_disable_their_own_account(): void
    {
        $this->as('hr')->putJson('/api/v1/accounts/'.$this->id('hr').'/role', ['role_code' => 'EMP'])->assertStatus(403);
        $this->as('sa')->postJson('/api/v1/accounts/'.$this->id('sa').'/deactivate')->assertStatus(403);
    }

    /**
     * ระบบเหลือ Super admin อย่างน้อย 1 คนเสมอ: ผู้ที่ลด role หรือปิดบัญชี Super admin ได้ต้องเป็น Super admin
     * ที่เปิดใช้งานอยู่ และจัดการบัญชีตนเองไม่ได้ จึงเหลือผู้กระทำเป็น Super admin อยู่อย่างน้อย 1 คน
     */
    public function test_system_always_keeps_at_least_one_super_admin(): void
    {
        $secondSa = User::factory()->withRole(Role::SUPER_ADMIN)->forCompany($this->companyA)->create();

        $this->switchTo($secondSa)
            ->putJson('/api/v1/accounts/'.$this->id('sa').'/role', ['role_code' => 'ADMIN', 'reason' => 'ทดสอบการแต่งตั้ง'])->assertOk();

        $this->switchTo($this->users['sa']->fresh())
            ->postJson("/api/v1/accounts/{$secondSa->id}/deactivate")->assertStatus(403);

        $this->switchTo($secondSa->fresh())
            ->putJson("/api/v1/accounts/{$secondSa->id}/role", ['role_code' => 'EMP'])->assertStatus(403);

        $this->assertSame(1, User::where('is_active', true)->whereHas('role', fn ($r) => $r->where('code', 'SA'))->count());
    }

    /** R11 + R22: ปิดบัญชีแล้ว session ที่ค้างอยู่ถูกตัด และ login ไม่ได้ */
    public function test_deactivating_ends_sessions_and_blocks_login(): void
    {
        DB::table('sessions')->insert([
            'id' => 'emp-phone', 'user_id' => $this->id('emp'), 'payload' => '', 'last_activity' => now()->timestamp,
        ]);

        $this->as('hr')->postJson('/api/v1/accounts/'.$this->id('emp').'/deactivate')
            ->assertOk()->assertJsonPath('data.status', 'disabled');

        $this->assertDatabaseMissing('sessions', ['id' => 'emp-phone']);
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/auth/login', ['email' => 'emp@example.com', 'password' => 'Secret123'])
            ->assertStatus(403)->assertJsonPath('code', 'ACCOUNT_DISABLED');

        $this->as('hr')->postJson('/api/v1/accounts/'.$this->id('emp').'/activate')
            ->assertOk()->assertJsonPath('data.status', 'active');
    }

    public function test_resend_setup_link_only_for_accounts_without_password(): void
    {
        Notification::fake();
        $pending = User::factory()->pendingSetup()->forCompany($this->companyA)->create();

        $this->as('hr')->postJson("/api/v1/accounts/{$pending->id}/resend-setup")->assertOk();
        Notification::assertSentTo($pending, AccountSetupNotification::class);

        $this->as('hr')->postJson('/api/v1/accounts/'.$this->id('emp').'/resend-setup')
            ->assertStatus(409)->assertJsonPath('code', 'ACCOUNT_ALREADY_SET_UP');
    }

    public function test_account_list_tells_the_screen_what_the_viewer_may_do(): void
    {
        $list = collect($this->as('hr')->getJson('/api/v1/accounts')->json('data'))->keyBy('email');

        $this->assertTrue($list['emp@example.com']['can']['change_role']);
        $this->assertSame(['EMP', 'LEAD', 'INTERN'], $list['emp@example.com']['assignable_roles']);
        $this->assertFalse($list['admin@example.com']['can']['toggle_active']);
        $this->assertFalse($list['hr@example.com']['can']['change_role']);
    }

    public function test_filters_by_role_status_and_search(): void
    {
        $this->as('sa')->getJson('/api/v1/accounts?role=HR')->assertOk()->assertJsonCount(2, 'data');
        $this->as('sa')->getJson('/api/v1/accounts?q=empB')->assertOk()->assertJsonCount(1, 'data');
        User::factory()->pendingSetup()->forCompany($this->companyA)->create();
        $this->as('sa')->getJson('/api/v1/accounts?status=pending_setup')->assertOk()->assertJsonCount(1, 'data');
    }

    /** UL1 ค้นหาจากชื่อ-นามสกุลและชื่อเล่น (ไทย/อังกฤษ) และรายการส่ง full_name ให้หน้าจอ */
    public function test_ul1_search_by_employee_name_and_full_name_is_returned(): void
    {
        EmployeeProfile::create([
            'employee_id' => $this->users['empB']->employee_id, 'nationality_type' => 'thai', 'title_prefix' => 'นาย',
            'first_name_th' => 'สมชาย', 'last_name_th' => 'ใจดี', 'first_name_en' => 'Somchai', 'last_name_en' => 'Jaidee',
            'nickname_th' => 'ชาย', 'nickname_en' => 'Chai', 'birth_date' => '1995-01-01', 'gender' => 'male',
        ]);

        foreach (['สมชาย', 'ใจดี', 'jaidee', 'Chai'] as $term) {
            $this->as('sa')->getJson('/api/v1/accounts?q='.urlencode($term))->assertOk()
                ->assertJsonCount(1, 'data')
                ->assertJsonPath('data.0.email', 'empB@example.com')
                ->assertJsonPath('data.0.full_name', 'สมชาย ใจดี (ชาย)'); // ชื่อเล่นในวงเล็บ (test-plan NK1)
        }
        // บัญชีที่ยังไม่มีข้อมูลหน้า 1 ได้ full_name เป็น null (หน้าจอใช้อีเมลแทน) · HR บริษัท A ค้นชื่อคนบริษัท B ไม่เจอ
        $this->as('sa')->getJson('/api/v1/accounts?q=hrB')->assertJsonPath('data.0.full_name', null);
        $this->as('hr')->getJson('/api/v1/accounts?q='.urlencode('สมชาย'))->assertOk()->assertJsonCount(0, 'data');
    }

    /** UL2 รายการเรียงตาม role สูงไปต่ำ (SA → Admin → HR → Lead → Employee) แล้วตามอีเมล */
    public function test_ul2_accounts_are_ordered_by_role_rank_then_email(): void
    {
        User::factory()->withRole(Role::SUPER_ADMIN)->forCompany($this->companyB)->create(['email' => 'zz-sa@example.com']);
        User::factory()->withRole(Role::EMPLOYEE)->forCompany($this->companyA)->create(['email' => 'aa-emp@example.com']);

        $rows = collect($this->as('sa')->getJson('/api/v1/accounts?per_page=100')->assertOk()->json('data'));

        $this->assertSame(
            ['SA', 'SA', 'ADMIN', 'HR', 'HR', 'LEAD', 'EMP', 'EMP', 'EMP'],
            $rows->pluck('role.code')->all(),
        );
        $this->assertSame(
            ['sa@example.com', 'zz-sa@example.com', 'admin@example.com', 'hr@example.com', 'hrB@example.com',
                'lead@example.com', 'aa-emp@example.com', 'emp@example.com', 'empB@example.com'],
            $rows->pluck('email')->all(),
        );
    }

    public function test_summary_counts_every_visible_account_not_only_current_page(): void
    {
        // การ์ด KPI ต้องนับทุกบัญชี แม้หน้าจอเปิดทีละ 5 แถว และไม่ขึ้นกับตัวกรอง
        foreach (range(1, 6) as $n) {
            User::factory()->withRole(Role::EMPLOYEE)->forCompany($this->companyA)->create(['email' => "extra{$n}@example.com"]);
        }
        $this->users['emp']->forceFill(['is_active' => false])->save();
        $this->users['lead']->forceFill(['email_verified_at' => null])->save();

        // บริษัท A: sa admin hr lead emp + extra 6 = 11 · ปิดใช้งาน 1 (emp) · สิทธิ์สูง 2 (sa, admin)
        $this->as('hr')->getJson('/api/v1/accounts?per_page=5&role=HR')->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('meta.summary', ['total' => 11, 'active' => 10, 'unverified' => 1, 'inactive' => 1, 'privileged' => 2]);

        // Super admin เห็น 2 บริษัท (+ hrB, empB)
        $this->as('sa')->getJson('/api/v1/accounts?per_page=5')->assertOk()
            ->assertJsonCount(5, 'data')
            ->assertJsonPath('meta.summary.total', 13)
            ->assertJsonPath('meta.total', 13);
    }

    public function test_invalid_role_code_is_rejected_in_thai(): void
    {
        $this->as('sa')->putJson('/api/v1/accounts/'.$this->id('emp').'/role', ['role_code' => 'BOSS'])
            ->assertStatus(422)->assertJsonPath('errors.role_code.0', 'role ที่เลือกไม่ถูกต้อง');
    }

    public function test_role_permission_table(): void
    {
        $this->as('hr')->getJson('/api/v1/roles')
            ->assertOk()
            // 6 role (INTERN เพิ่ม 21 ธ.ค. 2569 · test-plan IN1)
            ->assertJsonCount(6, 'data')
            ->assertJsonPath('data.0.code', 'SA')
            ->assertJsonPath('assignable_roles', ['EMP', 'LEAD', 'INTERN']);
    }

    /** R4: Employee ขอดูข้อมูลบัญชีพนักงานคนอื่นได้ 403 */
    public function test_employee_cannot_view_another_account(): void
    {
        $this->as('emp')->getJson('/api/v1/accounts/'.$this->id('lead'))->assertStatus(403);
    }
}
