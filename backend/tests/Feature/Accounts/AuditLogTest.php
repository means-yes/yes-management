<?php

namespace Tests\Feature\Accounts;

use App\Models\AuditLog;
use App\Models\Company;
use App\Models\Role;
use App\Models\User;
use LogicException;
use Tests\Feature\Auth\AuthTestCase;

/** AUDIT_LOG ของการจัดการบัญชี และหน้าประวัติระบบ (mockup: accounts.html, audit-log.html) */
class AuditLogTest extends AuthTestCase
{
    private Company $company;

    private User $sa;

    private User $hr;

    private User $emp;

    protected function setUp(): void
    {
        parent::setUp();
        $this->company = Company::factory()->create();
        $this->sa = User::factory()->withRole(Role::SUPER_ADMIN)->forCompany($this->company)->create();
        $this->hr = User::factory()->withRole(Role::HR)->forCompany($this->company)->create();
        $this->emp = User::factory()->withRole(Role::EMPLOYEE)->forCompany($this->company)->create(['email' => 'emp@example.com']);
    }

    private function switchTo(User $user): static
    {
        $this->app['auth']->forgetGuards();
        $this->flushSession();

        return $this->actingAs($user, 'web');
    }

    public function test_role_change_is_logged_with_before_and_after_values(): void
    {
        $this->switchTo($this->hr)->putJson("/api/v1/accounts/{$this->emp->id}/role", ['role_code' => 'LEAD'])->assertOk();

        $log = AuditLog::sole();
        $this->assertSame($this->hr->id, $log->user_id);
        $this->assertSame($this->company->id, $log->company_id);
        $this->assertSame(['action' => 'update', 'target_table' => 'USER_ACCOUNT', 'target_id' => $this->emp->id],
            ['action' => $log->action, 'target_table' => $log->target_table, 'target_id' => $log->target_id]);
        $this->assertSame('EMP', $log->old_values['role']);
        $this->assertSame('LEAD', $log->new_values['role']);
    }

    public function test_granting_or_removing_admin_requires_a_reason(): void
    {
        $this->switchTo($this->sa)->putJson("/api/v1/accounts/{$this->hr->id}/role", ['role_code' => 'ADMIN'])
            ->assertStatus(422)->assertJsonPath('errors.reason.0', 'กรุณาระบุเหตุผลการแต่งตั้งหรือปรับเปลี่ยนสิทธิ์ Admin / Super admin');
        $this->assertSame('HR', $this->hr->fresh()->roleCode());

        $this->putJson("/api/v1/accounts/{$this->hr->id}/role", ['role_code' => 'ADMIN', 'reason' => 'เลื่อนตำแหน่งเป็นผู้อำนวยการ'])
            ->assertOk();
        $this->assertSame('เลื่อนตำแหน่งเป็นผู้อำนวยการ', AuditLog::sole()->reason);
    }

    public function test_setting_the_same_role_again_does_not_create_a_log(): void
    {
        $this->switchTo($this->hr)->putJson("/api/v1/accounts/{$this->emp->id}/role", ['role_code' => 'EMP'])->assertOk();

        $this->assertSame(0, AuditLog::count());
    }

    public function test_deactivate_and_activate_are_logged(): void
    {
        $this->switchTo($this->hr)->postJson("/api/v1/accounts/{$this->emp->id}/deactivate", ['reason' => 'ลาออก'])->assertOk();
        $this->postJson("/api/v1/accounts/{$this->emp->id}/activate")->assertOk();

        $logs = AuditLog::orderBy('id')->get();
        $this->assertCount(2, $logs);
        $this->assertFalse($logs[0]->new_values['is_active']);
        $this->assertSame('ลาออก', $logs[0]->reason);
        $this->assertTrue($logs[1]->new_values['is_active']);
    }

    public function test_audit_log_cannot_be_edited_or_deleted(): void
    {
        $this->switchTo($this->hr)->putJson("/api/v1/accounts/{$this->emp->id}/role", ['role_code' => 'LEAD'])->assertOk();
        $log = AuditLog::sole();

        $this->expectException(LogicException::class);
        $log->update(['reason' => 'แก้ย้อนหลัง']);
    }

    public function test_only_super_admin_can_read_the_audit_page(): void
    {
        $this->switchTo($this->hr)->getJson('/api/v1/audit-logs')->assertStatus(403);

        $this->switchTo($this->sa)->putJson("/api/v1/accounts/{$this->emp->id}/role", ['role_code' => 'LEAD'])->assertOk();
        $this->getJson('/api/v1/audit-logs?target_table=USER_ACCOUNT&action=update')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.summary', 'role: EMP → LEAD')
            ->assertJsonPath('data.0.actor.id', $this->sa->id)
            ->assertJsonPath('data.0.company.id', $this->company->id)
            ->assertJsonPath('filters.target_tables.0', 'USER_ACCOUNT');

        $this->getJson('/api/v1/audit-logs?action=delete')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/audit-logs?from=2026-12-10&to=2026-12-01')->assertStatus(422);
    }

    public function test_account_list_filters_by_email_verification(): void
    {
        User::factory()->pendingSetup()->forCompany($this->company)->create(['email' => 'new@example.com']);

        $pending = collect($this->switchTo($this->hr)->getJson('/api/v1/accounts?email_verified=pending')->assertOk()->json('data'))->pluck('email');
        $this->assertSame(['new@example.com'], $pending->all());

        $verified = collect($this->getJson('/api/v1/accounts?email_verified=verified')->json('data'))->pluck('email');
        $this->assertNotContains('new@example.com', $verified->all());
    }

    /** ตัวกรอง "เปิดใช้งาน / ปิดใช้งาน" ของหน้าบัญชีผู้ใช้ ดูเฉพาะ is_active รวมบัญชีที่ยังไม่ตั้งรหัสผ่าน */
    public function test_account_list_filters_by_active_flag(): void
    {
        User::factory()->pendingSetup()->forCompany($this->company)->create(['email' => 'new@example.com']);
        User::factory()->inactive()->forCompany($this->company)->create(['email' => 'off@example.com']);

        $active = collect($this->switchTo($this->hr)->getJson('/api/v1/accounts?active=active')->assertOk()->json('data'))->pluck('email');
        $this->assertContains('new@example.com', $active->all());
        $this->assertNotContains('off@example.com', $active->all());

        $inactive = collect($this->getJson('/api/v1/accounts?active=inactive')->json('data'))->pluck('email');
        $this->assertSame(['off@example.com'], $inactive->all());
        $this->getJson('/api/v1/accounts?active=yes')->assertStatus(422);
    }
}
