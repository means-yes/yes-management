<?php

namespace App\Http\Controllers\Api\V1\Approvals;

use App\Exceptions\ApiException;
use App\Models\ApprovalLog;
use App\Models\LeaveRequest;
use App\Models\Role;
use App\Models\Team;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Support\Approvals\AwaitingApprovals;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * กล่องอนุมัติคำขอแก้เวลาของ Lead (ขั้น 1) และ HR / Admin (ขั้น 2) (ผู้ใช้สั่ง 24 ธ.ค. 2569 · test-plan TF1–TF9)
 * Lead เห็นเฉพาะทีมที่ตนเป็นหัวหน้า · HR และ Admin เห็นบริษัทตน · ผู้ตัดสินแต่ละขั้นตรวจใน ApprovalService (TimeCorrectionFlow)
 * รูปแบบรายการเหมือนกล่องรออนุมัติของ Super admin (ApprovalController::correctionItem)
 */
class TimeCorrectionApprovalController extends ApprovalController
{
    /** status: pending (ค่าเริ่มต้น) / need_reason / approved / rejected / all · awaiting_me=1 (ค่าเริ่มต้นเมื่อ status = pending): เฉพาะคำขอที่ผู้เปิดดูตัดสินได้ */
    public function index(Request $request): array
    {
        $data = $request->validate([
            'status' => ['nullable', Rule::in(['pending', 'need_reason', 'approved', 'rejected', 'all'])],
            'awaiting_me' => ['nullable', 'boolean'],
            'company_id' => ['nullable', 'integer'],
            'month' => ['nullable', 'date_format:Y-m'],
        ], [
            'status.in' => 'สถานะต้องเป็น pending, need_reason, approved, rejected หรือ all',
            'awaiting_me.boolean' => 'ตัวกรองรอท่านอนุมัติต้องเป็น true หรือ false',
            'month.date_format' => 'เดือนต้องเป็นรูปแบบ YYYY-MM',
        ]);
        $actor = $request->user();
        $status = $data['status'] ?? 'pending';
        $awaitingMe = (bool) ($data['awaiting_me'] ?? $status === 'pending');
        $this->viewerEmployeeId = $actor->employee_id;
        $this->viewer = $actor;

        $items = $this->corrections($actor, $status, $data)->toBase()
            ->map(fn (TimeCorrection $c) => $this->correctionItem($c))
            ->when($awaitingMe, fn ($c) => $c->filter(fn (array $i) => $i['can_decide']))
            ->sortBy([['detail.work_date', 'asc'], ['id', 'asc']])->values();

        return [
            'data' => $items->all(),
            'meta' => [
                'total' => $items->count(),
                'awaiting_me_count' => AwaitingApprovals::correctionsAtStep($actor, fn (Builder $q) => $q->visibleTo($actor)),
                'server_date' => now()->toDateString(),
            ],
        ];
    }

    public function showCorrection(Request $request, int $id): array
    {
        return $this->show($request, ApprovalLog::TYPE_TIME_CORRECTION, $id);
    }

    public function approveCorrection(Request $request, int $id): array
    {
        return $this->decide($request, ApprovalLog::TYPE_TIME_CORRECTION, $id, ApprovalLog::APPROVE, 'อนุมัติคำขอแก้เวลาแล้ว');
    }

    public function rejectCorrection(Request $request, int $id): array
    {
        return $this->decide($request, ApprovalLog::TYPE_TIME_CORRECTION, $id, ApprovalLog::REJECT, 'ปฏิเสธคำขอแก้เวลาแล้ว');
    }

    public function askReasonCorrection(Request $request, int $id): array
    {
        return $this->decide($request, ApprovalLog::TYPE_TIME_CORRECTION, $id, ApprovalLog::ASK_REASON, 'ส่งคำขอเหตุผลเพิ่มให้พนักงานแล้ว');
    }

    /** เฉพาะคำขอแก้เวลา · ใบลาและไฟล์ของใบลาตอบ 404 */
    protected function find(User $actor, string $type, int $id): LeaveRequest|TimeCorrection
    {
        if ($type !== ApprovalLog::TYPE_TIME_CORRECTION) {
            throw new ApiException(404, 'REQUEST_NOT_FOUND', 'ไม่พบคำขอที่ต้องการ');
        }

        return parent::find($actor, $type, $id);
    }

    /** Lead เห็นเฉพาะทีมที่ตนเป็นหัวหน้า (TEAM.lead_employee_id) ไม่รวมทีมที่ตนเพียงสังกัด แบบเดียวกับใบลา Intern */
    protected function correctionQuery(User $actor): Builder
    {
        return parent::correctionQuery($actor)
            ->when($actor->hasRole(Role::LEAD), fn (Builder $q) => $q->whereHas('attendance.employee.org', fn (Builder $o) => $o->whereIn(
                'team_id', Team::where('lead_employee_id', $actor->employee_id ?? 0)->select('id'),
            )));
    }
}
