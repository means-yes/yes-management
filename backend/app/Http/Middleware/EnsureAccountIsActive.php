<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * บัญชีที่ถูกปิดระหว่างที่ยังเข้าระบบค้างอยู่ต้องถูกตัดในคำขอถัดไป (เทสต์ R22)
 * ใช้คู่กับ auth:sanctum ในทุก route ที่ต้องเข้าสู่ระบบ
 */
class EnsureAccountIsActive
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if ($user && ! $user->is_active) {
            Auth::guard('web')->logout();
            if ($request->hasSession()) {
                $request->session()->invalidate();
                $request->session()->regenerateToken();
            }

            throw new ApiException(401, 'ACCOUNT_DISABLED', 'บัญชีนี้ถูกปิดการใช้งาน กรุณาติดต่อฝ่ายบุคคล');
        }

        return $next($request);
    }
}
