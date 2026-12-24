<?php

namespace App\Http\Controllers\Api\V1\Approvals;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\ApprovalLog;
use App\Models\Attachment;
use App\Models\EarlyLeaveRequest;
use App\Models\Employee;
use App\Models\LeaveRequest;
use App\Models\SystemSetting;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Support\Approvals\ApprovalService;
use App\Support\Approvals\InternLeaveFlow;
use App\Support\Approvals\TimeCorrectionFlow;
use App\Support\Leave\LeaveService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;

/**
 * กล่องรออนุมัติของ Super admin (Feature 7) · ใบลา (Feature 5) และคำขอแก้เวลา (Feature 4)
 * Super admin เห็นคำขอแก้เวลาทุกขั้น แต่ตัดสินได้เฉพาะขั้น 3 · ขั้นของ Lead, HR และ Admin อยู่ที่ TimeCorrectionApprovalController
 * คำขอทรัพย์สิน (HR, Admin, Super admin อนุมัติ) จะเพิ่มเป็น request_type = asset เมื่อทำ Feature 10
 */
class ApprovalController extends Controller
{
    private const TYPES = [ApprovalLog::TYPE_LEAVE, ApprovalLog::TYPE_TIME_CORRECTION];

    protected const EMPLOYEE_RELATIONS = ['profile', 'user', 'org.team', 'org.company', 'employment'];

    /** พนักงานของผู้ที่เปิดดู ใช้ตั้ง is_own เพื่อให้หน้าจอซ่อนปุ่มของคำขอตนเอง (ห้ามตัดสินคำขอของตนเอง) */
    protected ?int $viewerEmployeeId = null;

    /** ผู้ที่เปิดดู ใช้ตั้ง can_decide ของใบลา Intern และคำขอแก้เวลาที่อนุมัติหลายขั้น */
    protected ?User $viewer = null;

    public function index(Request $request): array
    {
        $data = $request->validate([
            'type' => ['nullable', Rule::in(self::TYPES)],
            'status' => ['nullable', Rule::in(['pending', 'need_reason', 'approved', 'rejected', 'all'])],
            'company_id' => ['nullable', 'integer'],
            'month' => ['nullable', 'date_format:Y-m'],
        ], [
            'type.in' => 'ประเภทคำขอต้องเป็น leave หรือ time_correction',
            'status.in' => 'สถานะต้องเป็น pending, need_reason, approved, rejected หรือ all',
            'month.date_format' => 'เดือนต้องเป็นรูปแบบ YYYY-MM',
        ]);
        $status = $data['status'] ?? 'pending';
        $actor = $request->user();

        $this->viewerEmployeeId = $actor->employee_id;
        $this->viewer = $actor;
        $items = collect();
        if (($data['type'] ?? ApprovalLog::TYPE_LEAVE) === ApprovalLog::TYPE_LEAVE) {
            $items = $items->merge($this->leaves($actor, $status, $data)->map(fn (LeaveRequest $l) => $this->leaveItem($l)));
        }
        if (($data['type'] ?? ApprovalLog::TYPE_TIME_CORRECTION) === ApprovalLog::TYPE_TIME_CORRECTION) {
            $items = $items->merge($this->corrections($actor, $status, $data)->map(fn (TimeCorrection $c) => $this->correctionItem($c)));
        }

        // คำขอที่ใกล้กำหนดอนุมัติอยู่บนสุด
        $items = $items->sortBy([['deadline', 'asc'], ['submitted_at', 'asc']])->values();
        $today = now()->toDateString();
        $isOverdue = fn (array $i) => $i['is_open'] && $i['deadline'] !== null && $i['deadline'] < $today;

        return [
            'data' => $items->all(),
            'meta' => [
                'total' => $items->count(),
                'counts' => [
                    'leave' => $items->where('type', ApprovalLog::TYPE_LEAVE)->count(),
                    'time_correction' => $items->where('type', ApprovalLog::TYPE_TIME_CORRECTION)->count(),
                ],
                'overdue' => $items->filter($isOverdue)->count(),
                'server_date' => $today,
                'approval_deadline_days' => $this->deadlineDays($actor, $data),
                'gate' => $this->gate($actor, $data, $isOverdue),
            ],
        ];
    }

    public function show(Request $request, string $type, int $id): array
    {
        $this->viewerEmployeeId = $request->user()->employee_id;
        $this->viewer = $request->user();
        $record = $this->find($request->user(), $type, $id);
        $item = $record instanceof LeaveRequest ? $this->leaveItem($record) : $this->correctionItem($record);

        $item['history'] = ApprovalLog::with('actor.employee.profile')->for($type, $id)->orderBy('id')->get()
            ->map(fn (ApprovalLog $log) => [
                'id' => $log->id,
                'action' => $log->action,
                'comment' => $log->comment,
                'actor' => $log->actor?->employee?->labelName() ?? $log->actor?->email,
                'actor_employee_id' => $log->actor?->employee_id,
                'acted_at' => $log->acted_at?->toIso8601String(),
            ])->all();

        return ['data' => $item];
    }

    public function approve(Request $request, string $type, int $id): array
    {
        return $this->decide($request, $type, $id, ApprovalLog::APPROVE, 'อนุมัติคำขอแล้ว');
    }

    public function reject(Request $request, string $type, int $id): array
    {
        return $this->decide($request, $type, $id, ApprovalLog::REJECT, 'ปฏิเสธคำขอแล้ว');
    }

    public function askReason(Request $request, string $type, int $id): array
    {
        return $this->decide($request, $type, $id, ApprovalLog::ASK_REASON, 'ส่งคำขอเหตุผลเพิ่มให้พนักงานแล้ว');
    }

    /** ใบรับรองแพทย์ของใบลา หรือรูปหลักฐานของคำขอแก้เวลา (ถอดรหัสส่งให้ผู้อนุมัติเท่านั้น) */
    public function attachment(Request $request, int $attachment): Response
    {
        $file = Attachment::findOrFail($attachment);
        // ตรวจสิทธิ์จากคำขอเจ้าของไฟล์ (มี FK อย่างใดอย่างหนึ่ง)
        $file->time_correction_id !== null
            ? $this->find($request->user(), ApprovalLog::TYPE_TIME_CORRECTION, $file->time_correction_id)
            : $this->find($request->user(), ApprovalLog::TYPE_LEAVE, $file->leave_request_id);

        $content = Crypt::decrypt(Storage::disk('local')->get($file->file_url));
        $name = $file->original_name ?: "attachment-{$file->id}";

        return response($content, 200, [
            'Content-Type' => (new \finfo(FILEINFO_MIME_TYPE))->buffer($content) ?: 'application/octet-stream',
            'Content-Disposition' => 'inline; filename="'.addcslashes($name, '"\\').'"',
            'Cache-Control' => 'no-store',
        ]);
    }

    protected function decide(Request $request, string $type, int $id, string $action, string $message): array
    {
        $data = $request->validate([
            'comment' => [$action === ApprovalLog::APPROVE ? 'nullable' : 'required', 'string', 'max:1000'],
        ], [
            'comment.required' => $action === ApprovalLog::REJECT ? 'กรุณาระบุเหตุผลที่ปฏิเสธ' : 'กรุณาระบุสิ่งที่ต้องการให้พนักงานชี้แจงเพิ่ม',
            'comment.max' => 'ความเห็นยาวได้ไม่เกิน 1000 ตัวอักษร',
        ]);
        if ($action !== ApprovalLog::APPROVE && trim($data['comment']) === '') {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', ['comment' => ['กรุณาระบุความเห็น']]);
        }

        $record = $this->find($request->user(), $type, $id);
        $record = $record instanceof LeaveRequest
            ? ApprovalService::decideLeave($record, $action, $data['comment'] ?? null, $request->user())
            : ApprovalService::decideCorrection($record, $action, $data['comment'] ?? null, $request->user());

        return $this->show($request, $type, $record->id) + ['message' => $message];
    }

    protected function find(User $actor, string $type, int $id): LeaveRequest|TimeCorrection
    {
        $visible = fn (Builder $q) => $q->visibleTo($actor);
        $record = match ($type) {
            ApprovalLog::TYPE_LEAVE => LeaveRequest::with(['employee' => fn ($q) => $q->with(self::EMPLOYEE_RELATIONS), 'leaveType', 'attachments'])
                ->whereHas('employee', $visible)->find($id),
            ApprovalLog::TYPE_TIME_CORRECTION => $this->correctionQuery($actor)->find($id),
            default => null,
        };

        if ($record === null) {
            throw new ApiException(404, 'REQUEST_NOT_FOUND', 'ไม่พบคำขอที่ต้องการ');
        }

        return $record;
    }

    /** @param array<string, mixed> $filters @return Collection<int, LeaveRequest> */
    private function leaves(User $actor, string|array $status, array $filters): Collection
    {
        return LeaveRequest::with(['employee' => fn ($q) => $q->with(self::EMPLOYEE_RELATIONS), 'leaveType', 'attachments'])
            ->whereHas('employee', fn (Builder $q) => $q->visibleTo($actor))
            // ใบที่พนักงานยกเลิกเองไม่ใช่เรื่องที่ผู้อนุมัติต้องพิจารณา จึงไม่แสดงในกล่องรออนุมัติและแท็บประวัติ
            ->where('status', '!=', LeaveRequest::CANCELLED)
            ->when($status !== 'all', fn (Builder $q) => $q->whereIn('status', (array) $status))
            ->when(isset($filters['company_id']), fn (Builder $q) => $q->whereHas('employee.org', fn (Builder $o) => $o->where('company_id', $filters['company_id'])))
            ->when(isset($filters['month']), function (Builder $q) use ($filters) {
                $m = Carbon::createFromFormat('Y-m', $filters['month'])->startOfMonth();
                $q->whereDate('start_date', '<=', $m->copy()->endOfMonth()->toDateString())->whereDate('end_date', '>=', $m->toDateString());
            })
            ->get();
    }

    /**
     * เงื่อนไขออกรายงานประจำเดือน (Feature 13 · test-plan A4): คำขอที่ยังเปิดอยู่ทุกประเภทของเดือนที่เลือก (ไม่เลือก = ทุกเดือน)
     * ไม่ขึ้นกับแท็บประเภทและสถานะที่หน้าจอเลือก เพราะรายงานออกไม่ได้ถ้ายังมีคำขอใดค้าง · คำขอที่รอพนักงานชี้แจงนับเป็นค้าง
     *
     * @param  array<string, mixed>  $data
     */
    private function gate(User $actor, array $data, \Closure $isOverdue): array
    {
        $filters = array_intersect_key($data, array_flip(['company_id', 'month']));
        $leaves = $this->leaves($actor, [LeaveRequest::PENDING, LeaveRequest::NEED_REASON], $filters)->toBase()->map(fn (LeaveRequest $l) => $this->leaveItem($l));
        $corrections = $this->corrections($actor, TimeCorrection::OPEN_STATUSES, $filters)->toBase()->map(fn (TimeCorrection $c) => $this->correctionItem($c));
        $earlyLeaves = $this->pendingEarlyLeaves($actor, $filters);
        $total = $leaves->count() + $corrections->count() + $earlyLeaves->count();

        return [
            'leave' => $leaves->count(),
            'time_correction' => $corrections->count(),
            // คำขอออกก่อนเวลา (16 ธ.ค. 2569) อนุมัติที่ /approvals/early-leave แต่ยังนับเป็นคำขอค้างของเดือน
            'early_leave' => $earlyLeaves->count(),
            'total' => $total,
            'overdue' => $leaves->concat($corrections)->concat($earlyLeaves)->filter($isOverdue)->count(),
            'passed' => $total === 0,
            'month' => $data['month'] ?? null,
            'approval_deadline_days' => $this->deadlineDays($actor, $data),
        ];
    }

    /** จำนวนวันก่อนสิ้นเดือนที่ต้องอนุมัติให้ครบ จาก SYSTEM_SETTING ของบริษัทที่กรอง หรือบริษัทของผู้ดู */
    private function deadlineDays(User $actor, array $data): ?int
    {
        $companyId = isset($data['company_id']) ? (int) $data['company_id'] : $actor->companyId();

        return $companyId !== null ? SystemSetting::forCompany($companyId)?->approval_deadline_days : null;
    }

    /** คำขอแก้เวลาที่ผู้ใช้คนนี้มองเห็น พร้อมข้อมูลที่ correctionItem ใช้ */
    protected function correctionQuery(User $actor): Builder
    {
        return TimeCorrection::with(['attendance.employee' => fn ($q) => $q->with(self::EMPLOYEE_RELATIONS), 'attachments',
            'leadApprover.employee.profile', 'hrApprover.employee.profile'])
            ->whereHas('attendance.employee', fn (Builder $q) => $q->visibleTo($actor));
    }

    /** @param array<string, mixed> $filters @return Collection<int, TimeCorrection> */
    protected function corrections(User $actor, string|array $status, array $filters): Collection
    {
        return $this->correctionQuery($actor)
            ->when($status !== 'all', fn (Builder $q) => $q->whereIn('status', (array) $status))
            ->when(isset($filters['company_id']), fn (Builder $q) => $q->whereHas('attendance.employee.org', fn (Builder $o) => $o->where('company_id', $filters['company_id'])))
            ->when(isset($filters['month']), fn (Builder $q) => $q->whereHas('attendance', fn (Builder $a) => $a
                ->whereYear('work_date', substr($filters['month'], 0, 4))->whereMonth('work_date', substr($filters['month'], 5, 2))))
            ->get();
    }

    /**
     * คำขอออกก่อนเวลาที่รออนุมัติ แปลงเป็นรูป is_open / deadline เพื่อใช้นับรวมในเงื่อนไขออกรายงาน
     *
     * @param  array<string, mixed>  $filters
     * @return Collection<int, array{is_open: bool, deadline: ?string}>
     */
    private function pendingEarlyLeaves(User $actor, array $filters): Collection
    {
        return EarlyLeaveRequest::query()
            ->with('employee.org')
            ->visibleTo($actor)
            ->where('status', EarlyLeaveRequest::PENDING)
            ->when(isset($filters['company_id']), fn (Builder $q) => $q->whereHas('employee.org', fn (Builder $o) => $o->where('company_id', $filters['company_id'])))
            ->when(isset($filters['month']), fn (Builder $q) => $q
                ->whereYear('work_date', substr($filters['month'], 0, 4))->whereMonth('work_date', substr($filters['month'], 5, 2)))
            ->get()->toBase()
            ->map(fn (EarlyLeaveRequest $r) => [
                'is_open' => true,
                'deadline' => ApprovalService::deadline($r->work_date, $r->employee->org?->company_id),
            ]);
    }

    protected function employee(Employee $employee): array
    {
        return [
            'id' => $employee->id,
            'is_own' => $employee->id === $this->viewerEmployeeId,
            'employee_code' => $employee->employee_code,
            'name' => $employee->labelName(),
            'search_names' => $employee->searchNames(),
            'team' => $employee->org?->team?->name,
            'company' => $employee->org?->company?->name,
        ];
    }

    protected function leaveItem(LeaveRequest $leave): array
    {
        $open = in_array($leave->status, [LeaveRequest::PENDING, LeaveRequest::NEED_REASON], true);
        $step = $open ? InternLeaveFlow::currentStep($leave) : $leave->approval_step;

        return [
            'type' => ApprovalLog::TYPE_LEAVE,
            'id' => $leave->id,
            'employee' => $this->employee($leave->employee),
            'status' => $leave->status,
            'is_open' => $open,
            // ใบลา Intern อนุมัติ 2 ขั้น (21 ธ.ค. 2569) · approval_step = lead / hr (null = ใบลาทั่วไปที่ Super admin อนุมัติขั้นเดียว)
            // can_decide = ผู้เปิดดูกดอนุมัติ ปฏิเสธ หรือขอเหตุผลได้ตอนนี้ · ใบลาทั่วไปเป็น true เมื่อยังเปิดอยู่ (route จำกัดเฉพาะ Super admin)
            'is_intern_flow' => $leave->approval_step !== null,
            'approval_step' => $step,
            'lead_approved_at' => $leave->lead_approved_at?->toIso8601String(),
            'lead_approver' => $leave->leadApprover?->employee?->labelName() ?? $leave->leadApprover?->email,
            'can_decide' => $open && ! ($leave->employee_id === $this->viewerEmployeeId)
                && ($leave->approval_step === null || ($this->viewer !== null && InternLeaveFlow::canDecide($leave, $this->viewer))),
            'submitted_at' => $leave->created_at?->toIso8601String(),
            'deadline' => ApprovalService::deadline($leave->start_date, $leave->employee->org?->company_id),
            'detail' => [
                'leave_type_name' => $leave->leaveType?->name,
                'leave_type_name_en' => $leave->leaveType?->name_en,
                'period' => $leave->period,
                'start_date' => $leave->start_date->format('Y-m-d'),
                'end_date' => $leave->end_date->format('Y-m-d'),
                'total_days' => LeaveService::daysOf($leave),
                // ลารายชั่วโมงและวันรับ/ไม่รับค่าจ้าง (ทีมตกลง 11 ธ.ค. 2569)
                'start_time' => $leave->start_time ? substr($leave->start_time, 0, 5) : null,
                'end_time' => $leave->end_time ? substr($leave->end_time, 0, 5) : null,
                'hours' => $leave->hours,
                'paid_days' => LeaveService::paidDaysOf($leave),
                'unpaid_days' => $leave->unpaid_days ?? 0.0,
                'reason' => $leave->reason,
                'reason_edit_count' => $leave->reason_edit_count,
                'attachments' => $leave->attachments->map(fn (Attachment $a) => ['id' => $a->id, 'name' => $a->original_name])->all(),
            ],
        ];
    }

    protected function correctionItem(TimeCorrection $correction): array
    {
        $attendance = $correction->attendance;
        $open = in_array($correction->status, TimeCorrection::OPEN_STATUSES, true);

        return [
            'type' => ApprovalLog::TYPE_TIME_CORRECTION,
            'id' => $correction->id,
            'employee' => $this->employee($attendance->employee),
            'status' => $correction->status,
            'is_open' => $open,
            // อนุมัติ 3 ขั้น (24 ธ.ค. 2569) · approval_step = lead / hr / sa · can_decide = ผู้เปิดดูตัดสินได้ตอนนี้
            'approval_step' => $open ? TimeCorrectionFlow::currentStep($correction) : $correction->approval_step,
            'lead_approver' => $correction->leadApprover?->employee?->labelName() ?? $correction->leadApprover?->email,
            'lead_approved_at' => $correction->lead_approved_at?->toIso8601String(),
            'hr_approver' => $correction->hrApprover?->employee?->labelName() ?? $correction->hrApprover?->email,
            'hr_approved_at' => $correction->hr_approved_at?->toIso8601String(),
            'can_decide' => $open && $attendance->employee_id !== $this->viewerEmployeeId
                && $this->viewer !== null && TimeCorrectionFlow::canDecide($correction, $this->viewer),
            'submitted_at' => $correction->created_at?->toIso8601String(),
            'deadline' => ApprovalService::deadline($attendance->work_date, $attendance->employee->org?->company_id),
            'detail' => [
                'work_date' => $attendance->work_date->format('Y-m-d'),
                'current_check_in' => $attendance->check_in?->toIso8601String(),
                'current_check_out' => $attendance->check_out?->toIso8601String(),
                'current_status' => $attendance->status,
                'new_check_in' => $correction->new_check_in?->toIso8601String(),
                'new_check_out' => $correction->new_check_out?->toIso8601String(),
                'reason' => $correction->reason,
                'reason_edit_count' => $correction->reason_edit_count,
                'attachments' => $correction->attachments->map(fn (Attachment $a) => ['id' => $a->id, 'name' => $a->original_name])->all(),
            ],
        ];
    }
}
