<?php

namespace App\Http\Controllers\Api\V1\Approvals;

use App\Exceptions\ApiException;
use App\Models\ApprovalLog;
use App\Models\LeaveRequest;
use App\Models\Role;
use App\Models\Team;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Support\Approvals\InternLeaveFlow;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

/**
 * กล่องอนุมัติใบลาของนักศึกษาฝึกงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN6–IN9)
 * Lead (เฉพาะทีมที่ตนเป็นหัวหน้า), HR และ Admin (บริษัทตน) และ Super admin เปิดได้ (ตรวจ role ที่ route)
 * เห็นเฉพาะใบลาที่มี approval_step ของพนักงานที่มองเห็นตาม Employee::visibleTo · ผู้ตัดสินแต่ละขั้นตรวจใน ApprovalService
 * รูปแบบรายการเหมือนกล่องรออนุมัติ Feature 7 (ApprovalController::leaveItem) และเพิ่ม approval_step, can_decide
 */
class InternLeaveApprovalController extends ApprovalController
{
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
        $awaitingCount = $this->query($actor)->where('status', LeaveRequest::PENDING)->get()
            ->filter(fn (LeaveRequest $l) => $l->employee_id !== $actor->employee_id && InternLeaveFlow::canDecide($l, $actor))->count();

        return [
            'data' => $items->all(),
            'meta' => ['total' => $items->count(), 'awaiting_me_count' => $awaitingCount, 'server_date' => now()->toDateString()],
        ];
    }

    public function showIntern(Request $request, int $id): array
    {
        return $this->show($request, ApprovalLog::TYPE_LEAVE, $id);
    }

    public function approveIntern(Request $request, int $id): array
    {
        return $this->decide($request, ApprovalLog::TYPE_LEAVE, $id, ApprovalLog::APPROVE, 'อนุมัติใบลาแล้ว');
    }

    public function rejectIntern(Request $request, int $id): array
    {
        return $this->decide($request, ApprovalLog::TYPE_LEAVE, $id, ApprovalLog::REJECT, 'ปฏิเสธใบลาแล้ว');
    }

    public function askReasonIntern(Request $request, int $id): array
    {
        return $this->decide($request, ApprovalLog::TYPE_LEAVE, $id, ApprovalLog::ASK_REASON, 'ส่งคำขอเหตุผลเพิ่มให้นักศึกษาฝึกงานแล้ว');
    }

    /** เฉพาะใบลาของ Intern · ใบลาทั่วไปและคำขอแก้เวลายังเป็นของ Super admin ที่ /approvals เท่านั้น (ตอบ 404) */
    protected function find(User $actor, string $type, int $id): LeaveRequest|TimeCorrection
    {
        $record = $type === ApprovalLog::TYPE_LEAVE ? $this->query($actor)->find($id) : null;
        if ($record === null) {
            throw new ApiException(404, 'REQUEST_NOT_FOUND', 'ไม่พบคำขอที่ต้องการ');
        }

        return $record;
    }

    /**
     * Lead เห็นเฉพาะใบลา Intern ของทีมที่ตนเป็นหัวหน้า (TEAM.lead_employee_id) ไม่รวมทีมที่ตนเพียงสังกัด
     * เพราะเป็นขอบเขตที่ Lead รับผิดชอบอนุมัติขั้น 1 (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN10)
     */
    private function query(User $actor): Builder
    {
        return LeaveRequest::with(['employee' => fn ($q) => $q->with(self::EMPLOYEE_RELATIONS), 'leaveType', 'attachments', 'leadApprover.employee.profile'])
            ->whereNotNull('approval_step')
            ->whereHas('employee', fn (Builder $q) => $q->visibleTo($actor))
            ->when($actor->hasRole(Role::LEAD), fn (Builder $q) => $q->whereHas('employee.org', fn (Builder $o) => $o->whereIn(
                'team_id', Team::where('lead_employee_id', $actor->employee_id ?? 0)->select('id'),
            )));
    }
}
