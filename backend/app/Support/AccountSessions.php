<?php

namespace App\Support;

use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * ตัดการเข้าสู่ระบบของบัญชีในอุปกรณ์อื่น (กติกาความปลอดภัยของบัญชี Feature 1)
 * ใช้เมื่อเปลี่ยนหรือตั้งรหัสผ่านใหม่ และเมื่อปิดบัญชี
 * ทำงานกับ SESSION_DRIVER=database ซึ่งเก็บ user_id ไว้ในตาราง sessions
 */
class AccountSessions
{
    public static function endAll(User $user, ?string $exceptSessionId = null): void
    {
        DB::table(config('session.table', 'sessions'))
            ->where('user_id', $user->id)
            ->when($exceptSessionId, fn ($query) => $query->where('id', '!=', $exceptSessionId))
            ->delete();

        // เปลี่ยน remember token เพื่อให้ cookie "จดจำการเข้าสู่ระบบ" ในเครื่องอื่นใช้ไม่ได้
        $user->forceFill(['remember_token' => Str::random(60)])->saveQuietly();
    }
}
