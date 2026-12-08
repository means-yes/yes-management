<?php

namespace Tests\Feature\Auth;

use App\Models\User;
use App\Notifications\PasswordChangedNotification;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;

class ChangePasswordTest extends AuthTestCase
{
    /** R12 */
    public function test_wrong_current_password_is_rejected(): void
    {
        $user = User::factory()->create(['password' => 'Secret123']);

        $this->actingAs($user, 'web')->putJson('/api/v1/auth/password', [
            'current_password' => 'Wrong1234',
            'password' => 'NewSecret2',
            'password_confirmation' => 'NewSecret2',
        ])->assertStatus(422)->assertJsonPath('errors.current_password.0', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
    }

    /** R13 + R21 */
    public function test_change_password_ends_other_sessions_old_password_fails_and_owner_is_notified(): void
    {
        Notification::fake();
        $user = User::factory()->create(['email' => 'somchai@example.com', 'password' => 'Secret123']);
        DB::table('sessions')->insert([
            'id' => 'other-device', 'user_id' => $user->id, 'payload' => '', 'last_activity' => now()->timestamp,
        ]);

        $this->actingAs($user, 'web')->putJson('/api/v1/auth/password', [
            'current_password' => 'Secret123',
            'password' => 'NewSecret2',
            'password_confirmation' => 'NewSecret2',
        ])->assertOk();

        $this->assertDatabaseMissing('sessions', ['id' => 'other-device']);
        Notification::assertSentTo($user, PasswordChangedNotification::class);

        $this->postJson('/api/v1/auth/logout');
        $this->postJson('/api/v1/auth/login', ['email' => 'somchai@example.com', 'password' => 'Secret123'])
            ->assertStatus(422);
        $this->postJson('/api/v1/auth/login', ['email' => 'somchai@example.com', 'password' => 'NewSecret2'])
            ->assertOk();
    }

    public function test_new_password_must_differ_from_current(): void
    {
        $user = User::factory()->create(['password' => 'Secret123']);

        $this->actingAs($user, 'web')->putJson('/api/v1/auth/password', [
            'current_password' => 'Secret123',
            'password' => 'Secret123',
            'password_confirmation' => 'Secret123',
        ])->assertStatus(422)->assertJsonValidationErrors('password');
    }

    public function test_guest_cannot_change_password(): void
    {
        $this->putJson('/api/v1/auth/password', [])->assertStatus(401);
    }
}
