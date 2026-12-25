<?php

namespace App\Http\Controllers\Api\V1\Approvals;

use App\Exceptions\ApiException;
use App\Models\ApprovalFlow;
use App\Models\ApprovalLog;
use App\Models\LeaveRequest;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Support\Approvals\ApprovalSteps;
use App\Support\Approvals\AwaitingApprovals;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

/**
 * กล่องอนุมัติใบลาทั่วไปของ Lead, HR และ Admin เมื่อ Super admin กำหนดให้เป็นผู้อนุมัติ (ผู้ใช้สั่ง 25 ธ.ค. 2569 · test-plan AF4)
 * เปิดได้เฉพาะผู้ที่อยู่ในลำดับขั้นของประเภทนี้ (middleware approver) · ผู้ตัดสินแต่ละขั้นตรวจใน ApprovalService
 * รูปแบบรายการเหมือนกล่องรออนุมัติ Feature 7 (ApprovalController::leaveItem) · ใบลาของ Intern แยกที่ InternLeaveApprovalController
 */
class LeaveApprovalController extends ApprovalController
{
    /** ประเภทใน APPROVAL_FLOW ที่กล่องนี้แสดง */
    protected function flowType(): string
    {
        return ApprovalLog::TYPE_LEAVE;
    }

    /**
     * status: pending (ค่าเริ่มต้น) / need_reason / approved / rejected / all
     * awaiting_me=1 (ค่าเริ่มต้นเมื่อ status = pending): เฉพาะใบที่ผู้เปิดดูตัดสินได้ในขั้นปัจจุบัน
     */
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

        $rows = $this->query($actor)
            ->where('status', '!=', LeaveRequest::CANCELLED)
            ->when($status !== 'all', fn (Builder $q) => $q->where('status', $status))
            ->when(isset($data['company_id']), fn (Builder $q) => $q->whereHas('employee.org', fn (Builder $o) => $o->where('company_id', $data['company_id'])))
            ->when(isset($data['month']), function (Builder $q) use ($data) {
                $m = Carbon::createFromFormat('Y-m', $data['month'])->startOfMonth();
                $q->whereDate('start_date', '<=', $m->copy()->endOfMonth()->toDateString())->whereDate('end_date', '>=', $m->toDateString());
            })
            ->orderBy('start_date')->orderBy('id')
            ->get();

        $items = $rows->map(fn (LeaveRequest $l) => $this->leaveItem($l))
            ->when($awaitingMe, fn ($c) => $c->filter(fn (array $i) => $i['can_decide']))
            ->values();

        return [
            'data' => $items->all(),
            'meta' => [
                'total' => $items->count(),
                'awaiting_me_count' => AwaitingApprovals::countFor($this->flowType(), $actor),
                'server_date' => now()->toDateString(),
            ],
        ];
    }

    public function showLeave(Request $request, int $id): array
    {
        return $this->show($request, ApprovalLog::TYPE_LEAVE, $id);
    }

    public function approveLeave(Request $request, int $id): array
    {
        return $this->decide($request, ApprovalLog::TYPE_LEAVE, $id, ApprovalLog::APPROVE, 'อนุมัติใบลาแล้ว');
    }

    public function rejectLeave(Request $request, int $id): array
    {
        return $this->decide($request, ApprovalLog::TYPE_LEAVE, $id, ApprovalLog::REJECT, 'ปฏิเสธใบลาแล้ว');
    }

    public function askReasonLeave(Request $request, int $id): array
    {
        $who = $this->flowType() === ApprovalFlow::TYPE_INTERN_LEAVE ? 'นักศึกษาฝึกงาน' : 'พนักงาน';

        return $this->decide($request, ApprovalLog::TYPE_LEAVE, $id, ApprovalLog::ASK_REASON, "ส่งคำขอเหตุผลเพิ่มให้{$who}แล้ว");
    }

    /** เฉพาะใบลาของกล่องนี้ · ใบลาอีกประเภทและคำขอแก้เวลาตอบ 404 */
    protected function find(User $actor, string $type, int $id): LeaveRequest|TimeCorrection
    {
        return ($type === ApprovalLog::TYPE_LEAVE ? $this->query($actor)->find($id) : null)
            ?? throw new ApiException(404, 'REQUEST_NOT_FOUND', 'ไม่พบคำขอที่ต้องการ');
    }

    private function query(User $actor): Builder
    {
        return ApprovalSteps::inbox($this->flowType(), $actor)
            ->with(['employee' => fn ($q) => $q->with(self::EMPLOYEE_RELATIONS), 'leaveType', 'attachments', 'leadApprover.employee.profile']);
    }
}
