<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\Auth\LoginRequest;
use App\Http\Resources\AuthUserResource;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;

/** เข้าสู่ระบบ ออกจากระบบ และข้อมูลผู้ใช้ปัจจุบัน (Feature 1) */
class AuthController extends Controller
{
    public function login(LoginRequest $request): AuthUserResource
    {
        $email = Str::lower($request->string('email')->trim()->value());
        $key = 'login:'.$email.'|'.$request->ip();
        $maxAttempts = (int) config('auth.login.max_attempts');
        $lockoutSeconds = (int) config('auth.login.lockout_minutes') * 60;

        // ผิด 5 ครั้งติดกันจากอีเมลและ IP เดียวกัน ล็อก 15 นาที แม้รหัสถูก (เทสต์ R17)
        if (RateLimiter::tooManyAttempts($key, $maxAttempts)) {
            $minutes = (int) ceil(RateLimiter::availableIn($key) / 60);
            throw new ApiException(429, 'TOO_MANY_LOGIN_ATTEMPTS',
                "เข้าสู่ระบบผิดเกินจำนวนครั้งที่กำหนด กรุณาลองใหม่ในอีก {$minutes} นาที");
        }

        $user = User::query()->where('email', $email)->first();

        // ตอบข้อความเดียวกันทั้งอีเมลที่ไม่มีและรหัสผิด เพื่อไม่บอกว่าอีเมลใดมีบัญชี
        if (! $user || $user->password === null || ! Hash::check($request->string('password')->value(), $user->password)) {
            RateLimiter::hit($key, $lockoutSeconds);
            throw new ApiException(422, 'INVALID_CREDENTIALS', 'อีเมลหรือรหัสผ่านไม่ถูกต้อง', [
                'email' => ['อีเมลหรือรหัสผ่านไม่ถูกต้อง'],
            ]);
        }

        RateLimiter::clear($key);

        if (! $user->is_active) {
            throw new ApiException(403, 'ACCOUNT_DISABLED', 'บัญชีนี้ถูกปิดการใช้งาน กรุณาติดต่อฝ่ายบุคคล');
        }

        if ($user->email_verified_at === null) {
            throw new ApiException(403, 'EMAIL_NOT_VERIFIED', 'บัญชีนี้ยังไม่ได้ยืนยันอีเมล กรุณายืนยันจากลิงก์ในอีเมลก่อนเข้าสู่ระบบ');
        }

        Auth::guard('web')->login($user, $request->boolean('remember'));
        if ($request->hasSession()) {
            $request->session()->regenerate();
        }

        return new AuthUserResource($user->load(['role', 'employee.org.company']));
    }

    public function logout(Request $request): JsonResponse
    {
        Auth::guard('web')->logout();
        if ($request->hasSession()) {
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        return response()->json(['message' => 'ออกจากระบบเรียบร้อยแล้ว']);
    }

    public function me(Request $request): AuthUserResource
    {
        return new AuthUserResource($request->user()->load(['role', 'employee.org.company']));
    }
}
