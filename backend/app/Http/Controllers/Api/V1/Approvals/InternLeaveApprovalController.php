<?php

namespace App\Http\Controllers\Api\V1\Approvals;

use App\Models\ApprovalFlow;

/**
 * กล่องอนุมัติใบลาของนักศึกษาฝึกงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN6–IN10)
 * เห็นเฉพาะใบลาที่มี approval_step · ผู้ที่อนุมัติในฐานะหัวหน้าทีมเห็นเฉพาะทีมที่ตนเป็นหัวหน้า (ApprovalSteps::scopeRequesters)
 */
class InternLeaveApprovalController extends LeaveApprovalController
{
    protected function flowType(): string
    {
        return ApprovalFlow::TYPE_INTERN_LEAVE;
    }
}
