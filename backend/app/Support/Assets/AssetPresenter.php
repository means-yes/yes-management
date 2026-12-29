<?php

namespace App\Support\Assets;

use App\Models\ApprovalLog;
use App\Models\Asset;
use App\Models\AssetRequest;
use App\Models\User;
use App\Support\Approvals\ApprovalSteps;

/**
 * รูปแบบ response ของ Feature 10 ให้ตรงกับ frontend/src/api/assets.js
 * แปลงชื่อสถานะและประเภทจากค่าในฐานข้อมูล (ตาม ER) เป็นชื่อที่หน้าจอใช้ที่นี่ที่เดียว
 */
class AssetPresenter
{
    public const ASSET_RELATIONS = ['company', 'holder.profile', 'holder.user'];

    public const REQUEST_RELATIONS = [
        'asset.company', 'replacementAsset', 'employee.profile', 'employee.user', 'employee.org.team',
    ];

    public static function asset(Asset $asset): array
    {
        return [
            'id' => $asset->id,
            'asset_code' => $asset->asset_code,
            'serial_number' => $asset->serial_number,
            'company_id' => $asset->company_id,
            'company_name' => $asset->company?->name,
            'name' => $asset->name,
            'type' => $asset->type,
            'type_label' => Asset::TYPES[$asset->type] ?? $asset->type,
            'status' => $asset->apiStatus(),
            'holder_employee_id' => $asset->holder_id,
            'holder_employee_code' => $asset->holder?->employee_code,
            'holder_name' => $asset->holder?->labelName(),
            'condition' => $asset->condition,
            'assigned_at' => $asset->assigned_at?->format('Y-m-d'),
            'warranty_expires_at' => $asset->warranty_end?->format('Y-m-d'),
            'warranty_expiring_soon' => $asset->warrantyExpiringSoon(),
        ];
    }

    public static function request(AssetRequest $request, ?int $viewerEmployeeId = null, bool $withHistory = true, ?User $viewer = null): array
    {
        $asset = $request->asset;
        $replacement = $request->replacementAsset;
        $returned = $request->returned_status !== null
            ? (array_search($request->returned_status, Asset::API_STATUSES, true) ?: $request->returned_status)
            : null;

        $item = [
            'id' => $request->id,
            'request_code' => 'AR-'.$request->id,
            'type' => $request->apiType(),
            'type_label' => AssetRequest::TYPE_LABELS[$request->type] ?? $request->type,
            'company_id' => $asset?->company_id,
            'company_name' => $asset?->company?->name,
            'employee_id' => $request->employee_id,
            'employee_code' => $request->employee?->employee_code,
            'employee_name' => $request->employee?->labelName(),
            'employee_search_names' => $request->employee?->searchNames() ?? [],
            'team_name' => $request->employee?->org?->team?->name,
            'is_own' => $viewerEmployeeId !== null && $request->employee_id === $viewerEmployeeId,
            'asset_id' => $request->asset_id,
            'asset_code' => $asset?->asset_code,
            'asset_name' => $asset?->name,
            'asset_condition' => $asset?->condition,
            'replacement_asset_id' => $request->replacement_asset_id,
            'replacement_asset_code' => $replacement?->asset_code,
            'replacement_asset_name' => $replacement?->name,
            // ให้ผู้อนุมัติยังเลือกชิ้นที่ผู้ยื่นขอไว้ได้ เพราะรายการว่างไม่รวมชิ้นที่มีคำขอรออนุมัติ
            'replacement_asset_status' => $replacement?->apiStatus(),
            'reason' => $request->reason,
            'status' => $request->status,
            'approval' => ApprovalSteps::present($request, $viewer),
            'returned_status' => $returned,
            'returned_condition' => $request->returned_condition,
            'submitted_at' => $request->created_at?->toIso8601String(),
        ];

        if ($withHistory) {
            $item['history'] = self::history($request);
        }

        return $item;
    }

    /** ขั้นยื่นคำขอสร้างจากเวลาที่สร้างคำขอ ส่วนขั้นอนุมัติหรือปฏิเสธอ่านจาก APPROVAL_LOG (request_type = asset) */
    private static function history(AssetRequest $request): array
    {
        $typeLabel = AssetRequest::TYPE_LABELS[$request->type] ?? $request->type;
        $submitted = [[
            'id' => 0,
            'action' => 'submitted',
            'actor' => $request->employee?->labelName(),
            'acted_at' => $request->created_at?->toIso8601String(),
            'comment' => "ยื่นคำขอ{$typeLabel} {$request->asset?->asset_code}",
        ]];

        $logs = ApprovalLog::with('actor.employee.profile')->for(ApprovalLog::TYPE_ASSET, $request->id)->orderBy('id')->get()
            ->map(fn (ApprovalLog $log) => [
                'id' => $log->id,
                'action' => $log->action,
                'actor' => $log->actor?->employee?->labelName() ?? $log->actor?->email,
                'acted_at' => $log->acted_at?->toIso8601String(),
                'comment' => $log->comment,
            ])->all();

        return [...$submitted, ...$logs];
    }
}
