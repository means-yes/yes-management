<?php

namespace App\Http\Controllers\Api\V1\Employees;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Resources\Employees\ResignationRequestResource;
use App\Models\ApprovalLog;
use App\Models\ResignationRequest;
use App\Support\Approvals\ApprovalSteps;
use App\Support\Employees\ResignationService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * อนุมัติคำขอลาออก (Feature 3 · ผู้ใช้ยืนยันกติกา 18 ธ.ค. 2569 · test-plan RS3–RS5)
 * ผู้อนุมัติตาม APPROVAL_FLOW ค่าเริ่มต้น Super admin (middleware approver) · ยื่นคำขอที่ POST /employees/{id}/resign
 */
class ResignationApprovalController extends Controller
{
    private const RELATIONS = ['employee.profile', 'employee.user.role', 'employee.org.team', 'employee.org.company', 'requester.employee.profile'];

    /** ค่าเริ่มต้นเฉพาะที่รออนุมัติ · meta.pending_count ใช้แสดงตัวเลขบนเมนู */
    public function index(Request $request): array
    {
        $data = $request->validate([
            'status' => ['nullable', Rule::in(['pending', 'approved', 'rejected', 'all'])],
            'company_id' => ['nullable', 'integer'],
        ], ['status.in' => 'สถานะต้องเป็น pending, approved, rejected หรือ all']);
        $status = $data['status'] ?? 'pending';

        $rows = $this->approvable($request)
            ->with(self::RELATIONS)
            ->when($status !== 'all', fn (Builder $q) => $q->where('status', $status))
            ->when(isset($data['company_id']), fn (Builder $q) => $q->whereHas('employee.org', fn (Builder $o) => $o->where('company_id', $data['company_id'])))
            ->orderBy('end_date')->orderBy('id')
            ->get();

        $pending = $this->approvable($request)->where('status', ResignationRequest::PENDING)->count();

        return [
            'data' => ResignationRequestResource::collection($rows)->resolve($request),
            'meta' => ['total' => $rows->count(), 'pending_count' => $pending],
        ];
    }

    public function approve(Request $request, int $id): array
    {
        return $this->decide($request, $id, ApprovalLog::APPROVE, 'อนุมัติคำขอลาออกแล้ว การลาออกมีผลเมื่อพ้นวันที่มีผล');
    }

    public function reject(Request $request, int $id): array
    {
        return $this->decide($request, $id, ApprovalLog::REJECT, 'ไม่อนุมัติคำขอลาออกแล้ว ข้อมูลพนักงานไม่มีการเปลี่ยนแปลง');
    }

    private function approvable(Request $request): Builder
    {
        return ApprovalSteps::inbox(ApprovalLog::TYPE_RESIGNATION, $request->user());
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
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', ['comment' => ['กรุณาระบุเหตุผลที่ไม่อนุมัติ']]);
        }

        $target = $this->approvable($request)->find($id);
        if ($target === null) {
            throw new ApiException(404, 'REQUEST_NOT_FOUND', 'ไม่พบคำขอที่ต้องการ');
        }

        $decided = ResignationService::decide($target, $action, $data['comment'] ?? null, $request->user());
        if ($decided->completed_at !== null) {
            $message = 'อนุมัติคำขอลาออกแล้ว วันที่มีผลผ่านมาแล้ว ระบบบันทึกลาออกและปิดบัญชีทันที';
        } elseif ($decided->status === ResignationRequest::PENDING) {
            $message = 'อนุมัติคำขอลาออกแล้ว คำขอรออนุมัติขั้นถัดไป';
        }

        return [
            'data' => (new ResignationRequestResource($decided->load(self::RELATIONS)))->resolve($request),
            'message' => $message,
        ];
    }
}
