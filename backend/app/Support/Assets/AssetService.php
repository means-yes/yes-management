<?php

namespace App\Support\Assets;

use App\Exceptions\ApiException;
use App\Models\ApprovalLog;
use App\Models\Asset;
use App\Models\AssetRequest;
use App\Models\Employee;
use App\Models\User;
use App\Support\Approvals\ApprovalSteps;
use App\Support\Notifications\RequestAlerts;
use Illuminate\Support\Facades\DB;

/**
 * คำขอทรัพย์สินและการอนุมัติ (Feature 10 · test-plan A2)
 * อนุมัติแล้วระบบอัปเดตผู้ถือครองให้อัตโนมัติ · ทุกขั้นล็อกแถวทรัพย์สินกันอนุมัติชนกัน
 */
class AssetService
{
    /** @param array{type: string, asset_id: int, replacement_asset_id?: int|null, reason: string} $data */
    public static function submit(Employee $employee, array $data): AssetRequest
    {
        $type = AssetRequest::API_TYPES[$data['type']];

        return DB::transaction(function () use ($employee, $data, $type) {
            $asset = self::lockAssetOf($employee, (int) $data['asset_id']);
            self::ensureNoPending($asset->id);

            if ($type === AssetRequest::BORROW && $asset->status !== Asset::AVAILABLE) {
                throw self::notAvailable();
            }
            if ($type !== AssetRequest::BORROW && $asset->holder_id !== $employee->id) {
                throw new ApiException(422, 'ASSET_NOT_HELD', 'ท่านไม่ได้ถือครองทรัพย์สินรายการนี้ จึงยื่นคืนหรือเปลี่ยนไม่ได้');
            }

            $replacementId = null;
            if ($type === AssetRequest::CHANGE && ! empty($data['replacement_asset_id'])) {
                $replacement = self::lockAssetOf($employee, (int) $data['replacement_asset_id']);
                self::ensureReplacementUsable($replacement, $asset);
                self::ensureNoPending($replacement->id);
                $replacementId = $replacement->id;
            }

            $request = AssetRequest::create([
                'asset_id' => $asset->id,
                'employee_id' => $employee->id,
                'type' => $type,
                'reason' => trim($data['reason']),
                'status' => AssetRequest::PENDING,
                'replacement_asset_id' => $replacementId,
            ]);
            ApprovalSteps::start($request);
            RequestAlerts::submitted(ApprovalLog::TYPE_ASSET, $request->id);

            return $request;
        });
    }

    /**
     * @param  array{comment?: string|null, returned_status?: string|null, returned_condition?: string|null, replacement_asset_id?: int|null}  $data
     */
    public static function approve(AssetRequest $request, array $data, User $actor): AssetRequest
    {
        return DB::transaction(function () use ($request, $data, $actor) {
            $request = self::lockPending($request, $actor);
            // อนุมัติขั้นที่ยังไม่ใช่ขั้นสุดท้าย = ส่งต่อขั้นถัดไป โดยยังไม่แตะทรัพย์สินและไม่ใช้ข้อมูลการรับคืนหรือชิ้นที่จ่ายแทน
            if (! ApprovalSteps::pass($request, $actor)) {
                $request->save();
                self::log($actor, $request->id, ApprovalLog::APPROVE, $data['comment'] ?? null);

                return $request;
            }
            $asset = Asset::lockForUpdate()->findOrFail($request->asset_id);
            $returnedStatus = null;
            $returnedCondition = isset($data['returned_condition']) && trim((string) $data['returned_condition']) !== ''
                ? trim($data['returned_condition']) : null;
            $replacementId = $request->replacement_asset_id;

            if ($request->type === AssetRequest::BORROW) {
                if ($asset->status !== Asset::AVAILABLE) {
                    throw self::notAvailable();
                }
                self::assignTo($asset, $request->employee_id);
            } else {
                if ($asset->holder_id !== $request->employee_id) {
                    throw new ApiException(409, 'ASSET_NOT_HELD', 'พนักงานไม่ได้ถือครองทรัพย์สินรายการนี้แล้ว จึงอนุมัติคำขอนี้ไม่ได้');
                }
                // คืน: ค่าเริ่มต้นกลับเข้าคลัง · เปลี่ยน: ค่าเริ่มต้นส่งซ่อม เพราะเปลี่ยนเมื่อชิ้นเดิมมีปัญหา
                $default = $request->type === AssetRequest::RETURN ? Asset::AVAILABLE : Asset::REPAIR;
                $returnedStatus = isset($data['returned_status']) ? Asset::API_STATUSES[$data['returned_status']] : $default;

                if ($request->type === AssetRequest::CHANGE) {
                    $replacementId = ! empty($data['replacement_asset_id']) ? (int) $data['replacement_asset_id'] : $replacementId;
                    if ($replacementId === null) {
                        throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', [
                            'replacement_asset_id' => ['กรุณาเลือกทรัพย์สินที่จ่ายแทน'],
                        ]);
                    }
                    $replacement = Asset::lockForUpdate()->where('company_id', $asset->company_id)->find($replacementId);
                    if ($replacement === null) {
                        throw new ApiException(404, 'ASSET_NOT_FOUND', 'ไม่พบทรัพย์สินที่จ่ายแทน');
                    }
                    self::ensureReplacementUsable($replacement, $asset);
                    self::ensureNoPending($replacement->id, $request->id);
                    self::assignTo($replacement, $request->employee_id);
                }

                $asset->update([
                    'status' => $returnedStatus,
                    'condition' => $returnedCondition ?? $asset->condition,
                    'holder_id' => null,
                    'assigned_at' => null,
                ]);
            }

            $request->update([
                'status' => AssetRequest::APPROVED,
                'approver_id' => $actor->id,
                'replacement_asset_id' => $replacementId,
                'returned_status' => $returnedStatus,
                'returned_condition' => $returnedCondition,
            ]);
            self::log($actor, $request->id, ApprovalLog::APPROVE, $data['comment'] ?? null);

            return $request;
        });
    }

    public static function reject(AssetRequest $request, string $comment, User $actor): AssetRequest
    {
        return DB::transaction(function () use ($request, $comment, $actor) {
            $request = self::lockPending($request, $actor);
            $request->update(['status' => AssetRequest::REJECTED, 'approver_id' => $actor->id]);
            self::log($actor, $request->id, ApprovalLog::REJECT, $comment);

            return $request;
        });
    }

    /**
     * ผู้ยื่นยกเลิกคำขอของตนเองที่ยังรออนุมัติ (test-plan AC1) · คำขอที่รออนุมัติยังไม่แตะทรัพย์สิน จึงเปลี่ยนแค่สถานะคำขอ
     * คำขอของคนอื่นตอบ 404 (ไม่บอกว่ามีอยู่) · ตัดสินแล้วหรือยกเลิกไปแล้วตอบ 409
     */
    public static function cancel(int $requestId, Employee $employee): AssetRequest
    {
        return DB::transaction(function () use ($requestId, $employee) {
            $request = AssetRequest::lockForUpdate()->where('employee_id', $employee->id)->find($requestId);
            if ($request === null) {
                throw new ApiException(404, 'REQUEST_NOT_FOUND', 'ไม่พบคำขอทรัพย์สินที่ต้องการ');
            }
            if ($request->status !== AssetRequest::PENDING) {
                throw new ApiException(409, 'REQUEST_ALREADY_DECIDED', 'ยกเลิกได้เฉพาะคำขอที่ยังรออนุมัติ');
            }
            $request->update(['status' => AssetRequest::CANCELLED]);

            return $request;
        });
    }

    /** ทรัพย์สินของบริษัทที่พนักงานสังกัด (บริษัทอื่นตอบ 404 เพื่อไม่บอกว่ามีอยู่) */
    private static function lockAssetOf(Employee $employee, int $assetId): Asset
    {
        $asset = Asset::lockForUpdate()->where('company_id', $employee->org?->company_id ?? 0)->find($assetId);
        if ($asset === null) {
            throw new ApiException(404, 'ASSET_NOT_FOUND', 'ไม่พบทรัพย์สินที่เลือก');
        }

        return $asset;
    }

    /** กันคำขอซ้ำที่ยังรออนุมัติบนทรัพย์สินชิ้นเดียวกัน ทั้งเป็นชิ้นหลักและชิ้นที่ขอเปลี่ยนเป็น (er-diagram.md A8) */
    /** $exceptRequestId = คำขอที่กำลังอนุมัติ ซึ่งยังมีสถานะรออนุมัติอยู่ */
    private static function ensureNoPending(int $assetId, ?int $exceptRequestId = null): void
    {
        $pending = AssetRequest::where('status', AssetRequest::PENDING)
            ->when($exceptRequestId !== null, fn ($q) => $q->where('id', '!=', $exceptRequestId))
            ->where(fn ($q) => $q->where('asset_id', $assetId)->orWhere('replacement_asset_id', $assetId))
            ->exists();
        if ($pending) {
            throw new ApiException(409, 'ASSET_DUPLICATE_PENDING_REQUEST', 'มีคำขอสำหรับทรัพย์สินรายการนี้รออนุมัติอยู่แล้ว');
        }
    }

    private static function ensureReplacementUsable(Asset $replacement, Asset $original): void
    {
        if ($replacement->id === $original->id || $replacement->status !== Asset::AVAILABLE) {
            throw self::notAvailable();
        }
    }

    private static function lockPending(AssetRequest $request, User $actor): AssetRequest
    {
        $request = AssetRequest::lockForUpdate()->findOrFail($request->id);
        ApprovalSteps::ensureNotOwn($request, $actor);
        if ($request->status !== AssetRequest::PENDING) {
            throw new ApiException(409, 'REQUEST_ALREADY_DECIDED', 'คำขอนี้ไม่อยู่ในสถานะที่ดำเนินการได้แล้ว');
        }
        ApprovalSteps::ensureCurrentApprover($request, $actor);

        return $request;
    }

    private static function assignTo(Asset $asset, int $employeeId): void
    {
        $asset->update(['status' => Asset::IN_USE, 'holder_id' => $employeeId, 'assigned_at' => now()->toDateString()]);
    }

    private static function notAvailable(): ApiException
    {
        return new ApiException(409, 'ASSET_NOT_AVAILABLE', 'ทรัพย์สินรายการนี้ไม่พร้อมให้ยืมในขณะนี้');
    }

    private static function log(User $actor, int $requestId, string $action, ?string $comment): void
    {
        ApprovalLog::create([
            'actor_id' => $actor->id,
            'request_type' => ApprovalLog::TYPE_ASSET,
            'request_id' => $requestId,
            'action' => $action,
            'comment' => $comment !== null && trim($comment) !== '' ? trim($comment) : null,
            'acted_at' => now(),
        ]);
        RequestAlerts::decided(ApprovalLog::TYPE_ASSET, $requestId, $action);
    }
}
