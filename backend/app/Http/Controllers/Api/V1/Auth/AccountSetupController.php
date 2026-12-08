<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\Auth\SetupPasswordRequest;
use App\Models\User;
use App\Support\AccountSetupLink;
use Illuminate\Http\JsonResponse;

/** ยืนยันอีเมลและตั้งรหัสผ่านครั้งแรกจากลิงก์ที่ HR ส่งให้พนักงานใหม่ (Feature 1) */
class AccountSetupController extends Controller
{
    public function __invoke(SetupPasswordRequest $request): JsonResponse
    {
        $user = User::query()->find($request->integer('user'));

        $valid = $user
            && $user->is_active
            && $user->hasPendingSetup()
            && hash_equals(AccountSetupLink::hash($user), $request->string('hash')->value())
            && AccountSetupLink::isValid(
                $user->id,
                $request->string('hash')->value(),
                $request->integer('expires'),
                $request->string('signature')->value(),
            );

        // ลิงก์ผิด หมดอายุ หรือใช้ไปแล้ว ตอบเหมือนกัน และให้ติดต่อ HR เพื่อขอลิงก์ใหม่ (เทสต์ R19)
        if (! $valid) {
            throw new ApiException(422, 'SETUP_LINK_INVALID',
                'ลิงก์ยืนยันอีเมลไม่ถูกต้อง หมดอายุ หรือใช้ไปแล้ว กรุณาติดต่อฝ่ายบุคคลเพื่อขอลิงก์ใหม่');
        }

        $user->forceFill([
            'password' => $request->string('password')->value(),
            'email_verified_at' => now(),
        ])->save();

        return response()->json(['message' => 'ยืนยันอีเมลและตั้งรหัสผ่านเรียบร้อยแล้ว กรุณาเข้าสู่ระบบ']);
    }
}
