<?php

namespace Tests\Feature\Auth;

use App\Models\User;

class SessionTest extends AuthTestCase
{
    /** R20 */
    public function test_after_logout_the_api_returns_401(): void
    {
        User::factory()->create(['email' => 'somchai@example.com', 'password' => 'Secret123']);
        $this->postJson('/api/v1/auth/login', ['email' => 'somchai@example.com', 'password' => 'Secret123'])->assertOk();

        $this->postJson('/api/v1/auth/logout')->assertOk();

        $this->assertGuest('web');
        // ในเทสต์ guard ถูกเก็บไว้ข้ามคำขอ ส่วนระบบจริงสร้างใหม่ทุกคำขอ จึงล้างให้เหมือนคำขอถัดไปจริง
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/v1/auth/me')->assertStatus(401)->assertJsonPath('code', 'UNAUTHENTICATED');
    }

    /** R20: ไม่ใช้งานเกิน SESSION_LIFETIME แล้ว session หมดอายุ */
    public function test_session_lifetime_is_120_minutes_of_inactivity(): void
    {
        $this->assertSame(120, (int) config('session.lifetime'));
        $this->assertFalse((bool) config('session.expire_on_close'));
    }

    /** R22 */
    public function test_account_closed_while_logged_in_is_cut_off_on_next_request(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user, 'web')->getJson('/api/v1/auth/me')->assertOk();

        $user->update(['is_active' => false]);

        $this->getJson('/api/v1/auth/me')->assertStatus(401)->assertJsonPath('code', 'ACCOUNT_DISABLED');
    }
}
