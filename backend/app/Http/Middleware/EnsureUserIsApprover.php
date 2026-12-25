<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use App\Support\Approvals\ApprovalSteps;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * ADR-0006 ชั้นที่ 1 ของกล่องอนุมัติที่ผู้อนุมัติขึ้นกับ APPROVAL_FLOW (ADR-0009) เช่น ->middleware('approver:leave')
 * ผู้ที่ไม่อยู่ในลำดับขั้นของประเภทนี้ได้ 403 · ผู้ตัดสินของแต่ละขั้นตรวจอีกครั้งใน service (test-plan AF3)
 */
class EnsureUserIsApprover
{
    public function handle(Request $request, Closure $next, string $type): Response
    {
        if ($request->user() === null || ! ApprovalSteps::canOpen($type, $request->user())) {
            throw new ApiException(403, 'FORBIDDEN', 'ท่านไม่มีสิทธิ์ดำเนินการนี้');
        }

        return $next($request);
    }
}
