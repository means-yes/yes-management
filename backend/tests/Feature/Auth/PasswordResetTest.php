<?php

namespace Tests\Feature\Auth;

use App\Models\User;
use App\Notifications\PasswordChangedNotification;
use App\Notifications\ResetPasswordNotification;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;

class PasswordResetTest extends AuthTestCase
{
    private function requestResetToken(User $user): string
    {
        Notification::fake();
        $this->postJson('/api/v1/auth/forgot-password', ['email' => $user->email])->assertOk();

        $token = null;
        Notification::assertSentTo($user, ResetPasswordNotification::class, function ($notification) use (&$token) {
            $token = $notification->token;

            return true;
        });

        return $token;
    }

    /** R14 */
    public function test_unknown_email_gets_the_same_answer_as_a_real_account(): void
    {
        Notification::fake();
        $user = User::factory()->create();

        $real = $this->postJson('/api/v1/auth/forgot-password', ['email' => $user->email])->assertOk();
        $unknown = $this->postJson('/api/v1/auth/forgot-password', ['email' => 'nobody@example.com'])->assertOk();

        $this->assertSame($real->json('message'), $unknown->json('message'));
        Notification::assertSentTo($user, ResetPasswordNotification::class);
        Notification::assertCount(1);
    }

    /** R16 */
    public function test_deactivated_account_does_not_receive_a_reset_link(): void
    {
        Notification::fake();
        $user = User::factory()->inactive()->create();

        $this->postJson('/api/v1/auth/forgot-password', ['email' => $user->email])->assertOk();

        Notification::assertNothingSent();
    }

    public function test_reset_link_points_to_the_react_page(): void
    {
        $user = User::factory()->create();
        $token = $this->requestResetToken($user);

        $mail = (new ResetPasswordNotification($token))->toMail($user);

        $this->assertStringStartsWith(config('app.frontend_url').'/forgot-password?token=', $mail->actionUrl);
    }

    /** R13 + R21 ฝั่งลืมรหัสผ่าน */
    public function test_valid_token_sets_new_password_ends_sessions_and_notifies_owner(): void
    {
        $user = User::factory()->create(['password' => 'OldSecret1']);
        DB::table('sessions')->insert([
            'id' => 'other-device', 'user_id' => $user->id, 'payload' => '', 'last_activity' => now()->timestamp,
        ]);
        $token = $this->requestResetToken($user);

        $this->postJson('/api/v1/auth/reset-password', [
            'token' => $token,
            'email' => $user->email,
            'password' => 'NewSecret2',
            'password_confirmation' => 'NewSecret2',
        ])->assertOk();

        $this->assertTrue(Hash::check('NewSecret2', $user->fresh()->password));
        $this->assertDatabaseMissing('sessions', ['id' => 'other-device']);
        Notification::assertSentTo($user, PasswordChangedNotification::class);
    }

    /** R15: ใช้ลิงก์ซ้ำ */
    public function test_reset_token_cannot_be_used_twice(): void
    {
        $user = User::factory()->create();
        $token = $this->requestResetToken($user);
        $payload = ['token' => $token, 'email' => $user->email, 'password' => 'NewSecret2', 'password_confirmation' => 'NewSecret2'];

        $this->postJson('/api/v1/auth/reset-password', $payload)->assertOk();
        $this->postJson('/api/v1/auth/reset-password', [...$payload, 'password' => 'Another3', 'password_confirmation' => 'Another3'])
            ->assertStatus(422)
            ->assertJsonPath('code', 'RESET_LINK_INVALID');
    }

    /** R15: หมดอายุหลัง 60 นาที */
    public function test_reset_token_expires_after_sixty_minutes(): void
    {
        $user = User::factory()->create();
        $token = $this->requestResetToken($user);

        $this->travel(61)->minutes();

        $this->postJson('/api/v1/auth/reset-password', [
            'token' => $token, 'email' => $user->email, 'password' => 'NewSecret2', 'password_confirmation' => 'NewSecret2',
        ])->assertStatus(422)->assertJsonPath('code', 'RESET_LINK_INVALID');
    }

    /** R18 */
    public function test_weak_passwords_are_rejected(): void
    {
        $user = User::factory()->create(['email' => 'somchai99@example.com']);
        $token = $this->requestResetToken($user);

        foreach (['Ab1', 'abcdefgh', '12345678', 'somchai99', 'somchai99@example.com'] as $weak) {
            $this->postJson('/api/v1/auth/reset-password', [
                'token' => $token, 'email' => $user->email, 'password' => $weak, 'password_confirmation' => $weak,
            ])->assertStatus(422)->assertJsonValidationErrors('password');
        }
    }
}
