<?php

namespace Tests\Feature\Auth;

use App\Models\User;

class LoginTest extends AuthTestCase
{
    public function test_active_verified_user_can_log_in_and_read_own_profile(): void
    {
        $user = User::factory()->create(['email' => 'somchai@example.com', 'password' => 'Secret123']);

        $this->postJson('/api/v1/auth/login', ['email' => 'Somchai@Example.com', 'password' => 'Secret123'])
            ->assertOk()
            ->assertJsonPath('data.email', 'somchai@example.com')
            ->assertJsonPath('data.role.code', 'EMP')
            ->assertJsonPath('data.employee.employee_code', $user->employee->employee_code);

        $this->assertAuthenticatedAs($user, 'web');
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.id', $user->id);
    }

    public function test_wrong_password_and_unknown_email_get_the_same_answer(): void
    {
        User::factory()->create(['email' => 'somchai@example.com']);

        $wrongPassword = $this->postJson('/api/v1/auth/login', ['email' => 'somchai@example.com', 'password' => 'Wrong1234']);
        $unknownEmail = $this->postJson('/api/v1/auth/login', ['email' => 'nobody@example.com', 'password' => 'Wrong1234']);

        $wrongPassword->assertStatus(422)->assertJsonPath('code', 'INVALID_CREDENTIALS');
        $unknownEmail->assertStatus(422)->assertJsonPath('code', 'INVALID_CREDENTIALS');
        $this->assertSame($wrongPassword->json('message'), $unknownEmail->json('message'));
        $this->assertGuest('web');
    }

    /** R5 */
    public function test_deactivated_account_cannot_log_in(): void
    {
        User::factory()->inactive()->create(['email' => 'left@example.com', 'password' => 'Secret123']);

        $this->postJson('/api/v1/auth/login', ['email' => 'left@example.com', 'password' => 'Secret123'])
            ->assertStatus(403)
            ->assertJsonPath('code', 'ACCOUNT_DISABLED');
        $this->assertGuest('web');
    }

    public function test_account_without_password_cannot_log_in(): void
    {
        User::factory()->pendingSetup()->create(['email' => 'new@example.com']);

        $this->postJson('/api/v1/auth/login', ['email' => 'new@example.com', 'password' => 'Anything1'])
            ->assertStatus(422)
            ->assertJsonPath('code', 'INVALID_CREDENTIALS');
    }

    /** R17 */
    public function test_five_failed_attempts_lock_the_account_for_fifteen_minutes(): void
    {
        User::factory()->create(['email' => 'somchai@example.com', 'password' => 'Secret123']);

        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/v1/auth/login', ['email' => 'somchai@example.com', 'password' => 'Wrong1234'])
                ->assertStatus(422);
        }

        $this->postJson('/api/v1/auth/login', ['email' => 'somchai@example.com', 'password' => 'Secret123'])
            ->assertStatus(429)
            ->assertJsonPath('code', 'TOO_MANY_LOGIN_ATTEMPTS');

        $this->travel(15)->minutes();
        $this->travel(1)->seconds();

        $this->postJson('/api/v1/auth/login', ['email' => 'somchai@example.com', 'password' => 'Secret123'])
            ->assertOk();
    }

    public function test_validation_errors_use_thai_messages_and_adr_0004_format(): void
    {
        $this->postJson('/api/v1/auth/login', [])
            ->assertStatus(422)
            ->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonPath('errors.email.0', 'กรุณากรอกอีเมล')
            ->assertJsonPath('errors.password.0', 'กรุณากรอกรหัสผ่าน');
    }
}
