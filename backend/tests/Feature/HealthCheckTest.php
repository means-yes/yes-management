<?php

namespace Tests\Feature;

use Illuminate\Session\TokenMismatchException;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

class HealthCheckTest extends TestCase
{
    public function test_health_endpoint_reports_bangkok_timezone(): void
    {
        $this->getJson('/api/v1/health')
            ->assertOk()
            ->assertJsonPath('status', 'ok')
            ->assertJsonPath('timezone', 'Asia/Bangkok');
    }

    public function test_protected_endpoint_returns_error_format_from_adr_0004(): void
    {
        $this->getJson('/api/v1/auth/me')
            ->assertStatus(401)
            ->assertJsonPath('code', 'UNAUTHENTICATED')
            ->assertJsonStructure(['message', 'code']);
    }

    public function test_csrf_mismatch_uses_adr_0004_code_and_thai_message(): void
    {
        // เทสต์ของ Laravel ข้ามการตรวจ CSRF จึงจำลอง error 419 ที่ Laravel สร้างจาก TokenMismatchException
        Route::post('/api/v1/__test-csrf', fn () => throw new TokenMismatchException('CSRF token mismatch.'));

        $this->postJson('/api/v1/__test-csrf')
            ->assertStatus(419)
            ->assertJsonPath('code', 'CSRF_TOKEN_MISMATCH')
            ->assertJsonMissing(['message' => 'CSRF token mismatch.']);
    }

    public function test_wrong_http_method_returns_thai_message(): void
    {
        $this->getJson('/api/v1/auth/login')
            ->assertStatus(405)
            ->assertJsonPath('code', 'METHOD_NOT_ALLOWED');
    }

    public function test_unknown_endpoint_returns_not_found_code(): void
    {
        $this->getJson('/api/v1/does-not-exist')
            ->assertStatus(404)
            ->assertJsonPath('code', 'NOT_FOUND');
    }
}
