<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\Auth\ForgotPasswordRequest;
use App\Http\Requests\Auth\ResetPasswordRequest;
use App\Models\User;
use App\Notifications\PasswordChangedNotification;
use App\Support\AccountSessions;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;

/** ลืมรหัสผ่านและตั้งรหัสผ่านใหม่จากลิงก์ในอีเมล (Feature 1) */
class PasswordResetController extends Controller
{
    public function forgot(ForgotPasswordRequest $request): JsonResponse
    {
        $user = User::query()->where('email', Str::lower($request->string('email')->trim()->value()))->first();

        // ส่งลิงก์เฉพาะบัญชีที่เปิดอยู่และตั้งรหัสแล้ว (เทสต์ R16) บัญชีที่ยังไม่ตั้งรหัสต้องใช้ลิงก์จาก HR
        if ($user && $user->canSignIn()) {
            Password::broker()->sendResetLink(['email' => $user->email]);
        }

        // ตอบข้อความเดียวกันทุกกรณี รวมถึงตอนถูกจำกัดความถี่ เพื่อไม่บอกว่าอีเมลใดมีบัญชี (เทสต์ R14)
        return response()->json([
            'message' => 'หากอีเมลนี้มีบัญชีในระบบ ท่านจะได้รับลิงก์ตั้งรหัสผ่านใหม่ทางอีเมล',
        ]);
    }

    public function reset(ResetPasswordRequest $request): JsonResponse
    {
        $email = Str::lower($request->string('email')->trim()->value());
        $user = User::query()->where('email', $email)->first();

        if (! $user || ! $user->canSignIn()) {
            throw $this->invalidLink();
        }

        $status = Password::broker()->reset(
            [
                'email' => $email,
                'token' => $request->string('token')->value(),
                'password' => $request->string('password')->value(),
                'password_confirmation' => $request->string('password_confirmation')->value(),
            ],
            function (User $user, string $password) {
                $user->forceFill(['password' => $password])->save();
                AccountSessions::endAll($user);
                $user->notify(new PasswordChangedNotification(now()->format('d/m/Y H:i')));
            },
        );

        if ($status !== Password::PASSWORD_RESET) {
            throw $this->invalidLink();
        }

        return response()->json(['message' => 'ตั้งรหัสผ่านใหม่เรียบร้อยแล้ว กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่']);
    }

    private function invalidLink(): ApiException
    {
        // ลิงก์ผิด ใช้ไปแล้ว หรือหมดอายุ ตอบเหมือนกัน (เทสต์ R15)
        return new ApiException(422, 'RESET_LINK_INVALID',
            'ลิงก์ตั้งรหัสผ่านไม่ถูกต้องหรือหมดอายุแล้ว กรุณาขอลิงก์ใหม่');
    }
}
