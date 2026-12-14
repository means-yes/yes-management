<?php

namespace Tests\Feature\Auth;

use App\Models\User;
use App\Notifications\AccountSetupNotification;
use App\Support\AccountSetupLink;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\URL;

class AccountSetupTest extends AuthTestCase
{
    private function setupPayload(User $user, string $password = 'Secret123'): array
    {
        return [...AccountSetupLink::parameters($user), 'password' => $password, 'password_confirmation' => $password];
    }

    public function test_new_employee_verifies_email_sets_password_and_can_log_in(): void
    {
        $user = User::factory()->pendingSetup()->create(['email' => 'new@example.com']);

        $this->postJson('/api/v1/auth/setup-password', $this->setupPayload($user))->assertOk();

        $this->assertNotNull($user->fresh()->email_verified_at);
        $this->postJson('/api/v1/auth/login', ['email' => 'new@example.com', 'password' => 'Secret123'])->assertOk();
    }

    /** ลิงก์สร้างใน Queue worker (โดเมน APP_URL) แต่ถูกตรวจในคำขอที่ผ่าน Vite หรือ NGINX (คนละโดเมน) */
    public function test_link_signed_under_one_domain_is_valid_under_another(): void
    {
        $user = User::factory()->pendingSetup()->create();

        URL::forceRootUrl('http://localhost:8000');
        $payload = $this->setupPayload($user);
        URL::forceRootUrl('http://localhost:5173');

        $this->postJson('/api/v1/auth/setup-password', $payload)->assertOk();
    }

    public function test_setup_link_works_only_once(): void
    {
        $user = User::factory()->pendingSetup()->create();
        $payload = $this->setupPayload($user);

        $this->postJson('/api/v1/auth/setup-password', $payload)->assertOk();
        $this->postJson('/api/v1/auth/setup-password', $payload)
            ->assertStatus(422)
            ->assertJsonPath('code', 'SETUP_LINK_INVALID');
    }

    /** R19 */
    public function test_setup_link_expires_after_72_hours(): void
    {
        $user = User::factory()->pendingSetup()->create();
        $payload = $this->setupPayload($user);

        $this->travel(72 * 60 + 1)->minutes();

        $this->postJson('/api/v1/auth/setup-password', $payload)
            ->assertStatus(422)
            ->assertJsonPath('code', 'SETUP_LINK_INVALID');
    }

    public function test_tampered_link_is_rejected(): void
    {
        $user = User::factory()->pendingSetup()->create();
        $other = User::factory()->pendingSetup()->create();

        $payload = [...$this->setupPayload($user), 'user' => $other->id];

        $this->postJson('/api/v1/auth/setup-password', $payload)->assertStatus(422)->assertJsonPath('code', 'SETUP_LINK_INVALID');
        $this->assertNull($other->fresh()->password);
    }

    public function test_deactivated_account_cannot_use_setup_link(): void
    {
        $user = User::factory()->pendingSetup()->inactive()->create();

        $this->postJson('/api/v1/auth/setup-password', $this->setupPayload($user))
            ->assertStatus(422)
            ->assertJsonPath('code', 'SETUP_LINK_INVALID');
    }

    /** R19: HR ส่งลิงก์ใหม่ได้ (ตอนนี้ผ่านคำสั่ง artisan หน้าจอ HR ทำใน Feature 1 ส่วนจัดการบัญชี) */
    public function test_a_new_setup_link_can_be_sent(): void
    {
        Notification::fake();
        $user = User::factory()->pendingSetup()->create(['email' => 'new@example.com']);

        $this->artisan('account:send-setup-link', ['email' => 'new@example.com'])->assertSuccessful();

        Notification::assertSentTo($user, AccountSetupNotification::class, function ($notification) use ($user) {
            $url = $notification->toMail($user)->actionUrl;

            parse_str((string) parse_url($url, PHP_URL_QUERY), $query);
            [$id, $expires, $hash, $signature] = explode('.', $query['token']);

            // token ในลิงก์ต้องใช้ตั้งรหัสผ่านได้จริง (หน้าจอแยกเป็น 4 ค่าแล้วส่งกลับมา)
            return str_starts_with($url, config('app.frontend_url').'/verify-email?token=')
                && $query['email'] === $user->email
                && AccountSetupLink::isValid((int) $id, $hash, (int) $expires, $signature);
        });
    }
}
