<?php

namespace App\Http\Controllers\Api\V1\Attendance;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Resources\Attendance\EarlyLeaveRequestResource;
use App\Models\ApprovalLog;
use App\Models\Attachment;
use App\Models\EarlyLeaveRequest;
use App\Support\Approvals\ApprovalService;
use App\Support\Approvals\ApprovalSteps;
use App\Support\AttachmentFiles;
use App\Support\AttachmentInput;
use App\Support\Attendance\CorrectionEvidence;
use App\Support\Attendance\EarlyLeaveService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;

/**
 * คำขอออกก่อนเวลา (Feature 4 · ผู้ดูแลโครงการตัดสิน 16 ธ.ค. 2569)
 * - ทุก role ยื่น ดู แก้ไข และยกเลิกคำขอของตนเอง (index, store, edit, destroy)
 * - ผู้อนุมัติตาม APPROVAL_FLOW ดูและตัดสินคำขอของพนักงานที่มองเห็น (approvals, attachment, approve, reject · middleware approver)
 */
class EarlyLeaveRequestController extends Controller
{
    private const RELATIONS = ['employee.profile', 'employee.user', 'employee.org.team', 'employee.org.company', 'attachments'];

    public function index(Request $request): AnonymousResourceCollection
    {
        $rows = EarlyLeaveRequest::query()
            ->with('attachments')
            ->where('employee_id', $request->user()->employee_id ?? 0)
            ->orderByDesc('work_date')->orderByDesc('id')
            ->paginate($request->integer('per_page', 50));

        return EarlyLeaveRequestResource::collection($rows);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request, ['work_date' => ['required', 'date_format:Y-m-d']]);

        $row = EarlyLeaveService::request($request->user(), $data['work_date'], $data['leave_time'], $data['reason'], $data['evidence']);

        return (new EarlyLeaveRequestResource($row->load('attachments')))
            ->additional(['message' => 'ส่งคำขอออกก่อนเวลาแล้ว รอการอนุมัติ'])
            ->response()->setStatusCode(201);
    }

    /** แก้เวลา เหตุผล และรูปของคำขอที่ยังรออนุมัติ (25 ธ.ค. 2569) · ใช้ POST เพราะ PHP ไม่อ่าน multipart ของ PATCH */
    public function edit(Request $request, int $earlyLeave): EarlyLeaveRequestResource
    {
        // ตรวจเจ้าของก่อนตรวจข้อมูล เหมือนคำขอแก้เวลา
        if (EarlyLeaveRequest::query()->where('employee_id', $request->user()->employee_id ?? 0)->whereKey($earlyLeave)->doesntExist()) {
            throw new ApiException(404, 'NOT_FOUND', 'ไม่พบคำขอออกก่อนเวลาที่ต้องการ');
        }
        $data = $this->validated($request);

        $row = EarlyLeaveService::edit($request->user(), $earlyLeave, $data['leave_time'], $data['reason'], $data['evidence']);

        return (new EarlyLeaveRequestResource($row->load('attachments')))
            ->additional(['message' => 'แก้ไขคำขอออกก่อนเวลาแล้ว']);
    }

    /** กติกาของช่องที่ยื่นและแก้ไขใช้ร่วมกัน · รูปไม่บังคับ ส่งแบบ multipart/form-data */
    private function validated(Request $request, array $extra = []): array
    {
        $data = AttachmentInput::validate($request, 'evidence', CorrectionEvidence::RULES, false, $extra + [
            'leave_time' => ['required', 'date_format:H:i'],
            'reason' => ['required', 'string', 'max:1000'],
        ], [
            'work_date.required' => 'กรุณาเลือกวันที่ที่ต้องการออกก่อนเวลา',
            'work_date.date_format' => 'วันที่ต้องเป็นรูปแบบ YYYY-MM-DD',
            'leave_time.required' => 'กรุณาระบุเวลาที่ต้องการออก',
            'leave_time.date_format' => 'เวลาต้องเป็นรูปแบบ HH:MM',
            'reason.required' => 'กรุณากรอกเหตุผลที่ขอออกก่อนเวลา',
            'reason.max' => 'เหตุผลยาวได้ไม่เกิน 1000 ตัวอักษร',
        ] + CorrectionEvidence::MESSAGES);
        if (trim($data['reason']) === '') {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', ['reason' => ['กรุณากรอกเหตุผลที่ขอออกก่อนเวลา']]);
        }

        return $data;
    }

    public function destroy(Request $request, int $earlyLeave): array
    {
        EarlyLeaveService::cancel($request->user(), $earlyLeave);

        return ['message' => 'ยกเลิกคำขอออกก่อนเวลาแล้ว'];
    }

    /** รายการให้ผู้อนุมัติ: ค่าเริ่มต้นเฉพาะที่รออนุมัติ · กรองบริษัท (มีผลเมื่อมองเห็นบริษัทนั้น) และเดือนของวันที่ขอออก */
    public function approvals(Request $request): array
    {
        $data = $request->validate([
            'status' => ['nullable', Rule::in(['pending', 'approved', 'rejected', 'all'])],
            'company_id' => ['nullable', 'integer'],
            'month' => ['nullable', 'date_format:Y-m'],
        ], [
            'status.in' => 'สถานะต้องเป็น pending, approved, rejected หรือ all',
            'month.date_format' => 'เดือนต้องเป็นรูปแบบ YYYY-MM',
        ]);
        $status = $data['status'] ?? 'pending';

        $rows = $this->approvable($request)
            ->with(self::RELATIONS)
            ->when($status !== 'all', fn (Builder $q) => $q->where('status', $status))
            ->when(isset($data['company_id']), fn (Builder $q) => $q->whereHas('employee.org', fn (Builder $o) => $o->where('company_id', $data['company_id'])))
            ->when(isset($data['month']), fn (Builder $q) => $q
                ->whereYear('work_date', substr($data['month'], 0, 4))->whereMonth('work_date', substr($data['month'], 5, 2)))
            ->orderBy('work_date')->orderBy('id')
            ->get();

        $pending = $this->approvable($request)->with('employee.org')->where('status', EarlyLeaveRequest::PENDING)->get();
        $today = now()->toDateString();
        // เลยกำหนดอนุมัติก่อนออกรายงาน เกณฑ์เดียวกับกล่องรออนุมัติของ Super admin (ApprovalController::gate)
        $overdue = $pending->filter(fn (EarlyLeaveRequest $r) => ($deadline = ApprovalService::deadline($r->work_date, $r->employee->org?->company_id)) !== null
            && $deadline < $today)->count();

        return [
            'data' => EarlyLeaveRequestResource::collection($rows)->resolve($request),
            'meta' => ['total' => $rows->count(), 'pending_count' => $pending->count(), 'overdue_count' => $overdue],
        ];
    }

    private function approvable(Request $request): Builder
    {
        return ApprovalSteps::inbox(ApprovalLog::TYPE_EARLY_LEAVE, $request->user());
    }

    /** รูปประกอบคำขอสำหรับผู้อนุมัติ · เฉพาะรูปของคำขอออกก่อนเวลาที่มองเห็น ไฟล์ของคำขออื่นตอบ 404 */
    public function attachment(Request $request, int $attachment): Response
    {
        $file = Attachment::whereIn('early_leave_request_id', $this->approvable($request)->select('id'))->find($attachment)
            ?? throw new ApiException(404, 'REQUEST_NOT_FOUND', 'ไม่พบคำขอที่ต้องการ');

        return AttachmentFiles::response($file);
    }

    public function approve(Request $request, int $id): array
    {
        return $this->decide($request, $id, ApprovalLog::APPROVE, 'อนุมัติคำขอออกก่อนเวลาแล้ว');
    }

    public function reject(Request $request, int $id): array
    {
        return $this->decide($request, $id, ApprovalLog::REJECT, 'ไม่อนุมัติคำขอออกก่อนเวลาแล้ว');
    }

    private function decide(Request $request, int $id, string $action, string $message): array
    {
        $data = $request->validate([
            'comment' => [$action === ApprovalLog::APPROVE ? 'nullable' : 'required', 'string', 'max:1000'],
        ], [
            'comment.required' => 'กรุณาระบุเหตุผลที่ไม่อนุมัติ',
            'comment.max' => 'ความเห็นยาวได้ไม่เกิน 1000 ตัวอักษร',
        ]);
        if ($action !== ApprovalLog::APPROVE && trim($data['comment']) === '') {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', ['comment' => ['กรุณาระบุความเห็น']]);
        }

        $target = $this->approvable($request)->find($id);
        if ($target === null) {
            throw new ApiException(404, 'REQUEST_NOT_FOUND', 'ไม่พบคำขอที่ต้องการ');
        }

        $decided = EarlyLeaveService::decide($target, $action, $data['comment'] ?? null, $request->user());

        return [
            'data' => (new EarlyLeaveRequestResource($decided->load(self::RELATIONS)))->resolve($request),
            'message' => $message,
        ];
    }
}
