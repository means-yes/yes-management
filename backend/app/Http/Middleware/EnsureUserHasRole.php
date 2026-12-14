<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * ADR-0006 ชั้นที่ 1: ตรวจ role ระดับ route เช่น ->middleware('role:SA,ADMIN,HR')
 * role ที่ไม่มีสิทธิ์ได้ 403 (เทสต์ R1, R10)
 */
class EnsureUserHasRole
{
    public function handle(Request $request, Closure $next, string ...$roles): Response
    {
        if (! $request->user()?->hasRole(...$roles)) {
            throw new ApiException(403, 'FORBIDDEN', 'ท่านไม่มีสิทธิ์ดำเนินการนี้');
        }

        return $next($request);
    }
}
