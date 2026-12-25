<?php

namespace App\Http\Controllers\Api\V1\Assets;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\ApprovalLog;
use App\Models\AssetRequest;
use App\Models\Company;
use App\Models\User;
use App\Support\Approvals\ApprovalSteps;
use App\Support\Assets\AssetPresenter;
use App\Support\Assets\AssetService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * คำขอทรัพย์สิน (Feature 10) · ทุกคนยื่นคำขอ · ผู้อนุมัติตาม APPROVAL_FLOW ค่าเริ่มต้น HR, Admin (บริษัทตน) และ Super admin (test-plan A2, R9)
 * ห้ามตัดสินคำขอของตนเอง เช่นเดียวกับ Feature 7
 */
class AssetRequestController extends Controller
{
    /** คำขอของตนเอง (ทุก role) */
    public function my(Request $request): array
    {
        /** @var User $user */
        $user = $request->user();
        if ($user->employee_id === null) {
            throw new ApiException(409, 'NO_EMPLOYEE_RECORD', 'บัญชีนี้ยังไม่ผูกกับข้อมูลพนักงาน กรุณาติดต่อฝ่ายบุคคล');
        }

        return ['data' => AssetRequest::with(AssetPresenter::REQUEST_RELATIONS)->where('employee_id', $user->employee_id)
            ->latest('id')->get()->map(fn (AssetRequest $r) => AssetPresenter::request($r, $user->employee_id))->all()];
    }

    public function store(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $data = $request->validate([
            'type' => ['required', Rule::in(array_keys(AssetRequest::API_TYPES))],
            'asset_id' => ['required', 'integer'],
            'replacement_asset_id' => ['nullable', 'integer', 'different:asset_id'],
            'reason' => ['required', 'string', 'max:1000'],
        ], [
            'type.*' => 'ประเภทคำขอต้องเป็น borrow, return หรือ replace',
            'asset_id.*' => 'กรุณาเลือกทรัพย์สิน',
            'replacement_asset_id.different' => 'ทรัพย์สินที่ขอเปลี่ยนต้องไม่ใช่ชิ้นเดิม',
            'reason.required' => 'กรุณาระบุเหตุผลในการยื่นคำขอ',
            'reason.max' => 'เหตุผลยาวได้ไม่เกิน 1000 ตัวอักษร',
        ]);
        if (trim($data['reason']) === '') {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', ['reason' => ['กรุณาระบุเหตุผลในการยื่นคำขอ']]);
        }
        $employee = $user->employee?->loadMissing('org');
        if ($employee === null) {
            throw new ApiException(409, 'NO_EMPLOYEE_RECORD', 'บัญชีนี้ยังไม่ผูกกับข้อมูลพนักงาน กรุณาติดต่อฝ่ายบุคคล');
        }

        $created = AssetService::submit($employee, $data);

        return response()->json([
            'data' => AssetPresenter::request($created->load(AssetPresenter::REQUEST_RELATIONS), $user->employee_id),
            'message' => 'ส่งคำขอทรัพย์สินเรียบร้อยแล้ว',
        ], 201);
    }

    /** ยกเลิกคำขอของตนเองที่ยังรออนุมัติ (ทุก role · test-plan AC1) */
    public function cancel(Request $request, int $id): array
    {
        /** @var User $user */
        $user = $request->user();
        if ($user->employee_id === null) {
            throw new ApiException(409, 'NO_EMPLOYEE_RECORD', 'บัญชีนี้ยังไม่ผูกกับข้อมูลพนักงาน กรุณาติดต่อฝ่ายบุคคล');
        }
        $record = AssetService::cancel($id, $user->employee);

        return ['data' => $this->present($request, $record), 'message' => 'ยกเลิกคำขอทรัพย์สินเรียบร้อยแล้ว'];
    }

    /** คำขอทั้งหมดในขอบเขต (HR, Admin บริษัทตน · SA ทุกบริษัท) · ไม่ระบุ status ใช้ pending */
    public function index(Request $request): array
    {
        $data = $request->validate([
            'company_id' => ['nullable', 'integer'],
            'status' => ['nullable', Rule::in([...AssetRequest::STATUSES, 'all'])],
        ], ['status.in' => 'สถานะต้องเป็น pending, approved, rejected, cancelled หรือ all']);
        /** @var User $actor */
        $actor = $request->user();
        $companyId = isset($data['company_id']) ? (int) $data['company_id'] : null;
        if ($companyId !== null && ! Company::query()->visibleTo($actor)->whereKey($companyId)->exists()) {
            throw new ApiException(404, 'COMPANY_NOT_FOUND', 'ไม่พบบริษัทที่ต้องการ');
        }
        $status = $data['status'] ?? AssetRequest::PENDING;

        $items = ApprovalSteps::inbox(ApprovalLog::TYPE_ASSET, $actor)->with(AssetPresenter::REQUEST_RELATIONS)
            ->when($companyId !== null, fn (Builder $q) => $q->whereHas('asset', fn (Builder $a) => $a->where('company_id', $companyId)))
            ->when($status !== 'all', fn (Builder $q) => $q->where('status', $status))
            // คำขอที่รออนุมัติเรียงจากที่ยื่นก่อน ส่วนที่ตัดสินแล้วเรียงจากล่าสุด
            ->orderByRaw('CASE WHEN status = ? THEN 0 ELSE 1 END', [AssetRequest::PENDING])
            ->orderByRaw('CASE WHEN status = ? THEN id ELSE -id END', [AssetRequest::PENDING])
            ->get();

        return [
            'data' => $items->map(fn (AssetRequest $r) => AssetPresenter::request($r, $actor->employee_id, viewer: $actor))->all(),
            'meta' => ['total' => $items->count(), 'pending' => $items->where('status', AssetRequest::PENDING)->count()],
        ];
    }

    public function approve(Request $request, int $id): array
    {
        $data = $request->validate([
            'comment' => ['nullable', 'string', 'max:1000'],
            'returned_status' => ['nullable', Rule::in(['available', 'repair', 'retired'])],
            'returned_condition' => ['nullable', 'string', 'max:255'],
            'replacement_asset_id' => ['nullable', 'integer'],
        ], [
            'comment.max' => 'ความเห็นยาวได้ไม่เกิน 1000 ตัวอักษร',
            'returned_status.in' => 'สถานะของชิ้นที่รับคืนต้องเป็น available, repair หรือ retired',
            'returned_condition.max' => 'สภาพยาวได้ไม่เกิน 255 ตัวอักษร',
        ]);
        $record = AssetService::approve($this->find($request->user(), $id), $data, $request->user());

        return ['data' => $this->present($request, $record), 'message' => 'อนุมัติคำขอทรัพย์สินเรียบร้อยแล้ว'];
    }

    public function reject(Request $request, int $id): array
    {
        $data = $request->validate(['comment' => ['required', 'string', 'max:1000']], [
            'comment.required' => 'กรุณาระบุเหตุผลที่ปฏิเสธ',
            'comment.max' => 'ความเห็นยาวได้ไม่เกิน 1000 ตัวอักษร',
        ]);
        if (trim($data['comment']) === '') {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', ['comment' => ['กรุณาระบุเหตุผลที่ปฏิเสธ']]);
        }
        $record = AssetService::reject($this->find($request->user(), $id), $data['comment'], $request->user());

        return ['data' => $this->present($request, $record), 'message' => 'ปฏิเสธคำขอทรัพย์สินเรียบร้อยแล้ว'];
    }

    /** คำขอของบริษัทอื่นตอบ 404 (test-plan R9) */
    private function find(User $actor, int $id): AssetRequest
    {
        $record = ApprovalSteps::inbox(ApprovalLog::TYPE_ASSET, $actor)->find($id);
        if ($record === null) {
            throw new ApiException(404, 'REQUEST_NOT_FOUND', 'ไม่พบคำขอทรัพย์สินที่ต้องการ');
        }

        return $record;
    }

    private function present(Request $request, AssetRequest $record): array
    {
        return AssetPresenter::request($record->fresh(AssetPresenter::REQUEST_RELATIONS), $request->user()->employee_id, viewer: $request->user());
    }
}
