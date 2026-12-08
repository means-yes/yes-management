<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Http\Controllers\Controller;
use App\Http\Requests\Auth\ChangePasswordRequest;
use App\Notifications\PasswordChangedNotification;
use App\Support\AccountSessions;
use Illuminate\Http\JsonResponse;

/** เปลี่ยนรหัสผ่านเองที่หน้าข้อมูลของฉัน (Feature 1) */
class PasswordController extends Controller
{
    public function update(ChangePasswordRequest $request): JsonResponse
    {
        $user = $request->user();
        $user->forceFill(['password' => $request->string('password')->value()])->save();

        // ออกจากระบบในอุปกรณ์อื่นทั้งหมด แต่คงเครื่องที่กำลังใช้อยู่ (เทสต์ R13)
        $currentSessionId = $request->hasSession() ? $request->session()->getId() : null;
        AccountSessions::endAll($user, $currentSessionId);
        if ($request->hasSession()) {
            $request->session()->regenerate(true);
        }

        $user->notify(new PasswordChangedNotification(now()->format('d/m/Y H:i')));

        return response()->json(['message' => 'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว']);
    }
}
