<?php

namespace App\Support\Approvals;

use App\Models\ApprovalLog;
use App\Models\AssetRequest;
use App\Models\EarlyLeaveRequest;
use App\Models\Employee;
use App\Models\LeaveRequest;
use App\Models\TimeCorrection;
use App\Support\Dashboard\ThaiDate;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * คำขอของพนักงานที่เพิ่งได้รับอนุมัติ สำหรับแจ้งเตือนส่วนตัวในหน้าแรก (ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan HP3)
 * เวลาอนุมัติอ่านจาก APPROVAL_LOG · ใบลา Intern ที่ผ่านเฉพาะขั้นหัวหน้าทีมยังเป็น pending จึงไม่นับ
 */
class RecentlyApproved
{
    /** ส่วนประวัติของคำขอแต่ละประเภทในหน้าของผู้ยื่นเอง · # ตรงกับ id ของส่วนนั้นในหน้าเว็บ */
    public const HISTORY_PAGES = [
        ApprovalLog::TYPE_LEAVE => '/leave#leave-history',
        ApprovalLog::TYPE_TIME_CORRECTION => '/attendance#time-corrections',
        ApprovalLog::TYPE_EARLY_LEAVE => '/attendance#early-leave',
        ApprovalLog::TYPE_ASSET => '/my-assets#asset-requests',
    ];

    /** จำนวนวันที่แสดงหลังอนุมัติ (1 วัน = 24 ชั่วโมงจากเวลาที่อนุมัติ · ผู้ใช้สั่ง 23 ธ.ค. 2569) */
    private const DAYS = 1;

    /** @return list<array<string, mixed>> เรียงจากที่อนุมัติล่าสุด */
    public static function for(Employee $employee): array
    {
        $own = fn (Builder $q) => $q->where('employee_id', $employee->id);

        return collect()
            ->concat(self::collect(ApprovalLog::TYPE_LEAVE, $own(LeaveRequest::with('leaveType'))->where('status', LeaveRequest::APPROVED),
                fn (LeaveRequest $r) => [
                    'title' => 'ใบลาได้รับการอนุมัติแล้ว',
                    'subtitle' => trim(($r->leaveType?->name ?? 'ใบลา').' '.ThaiDate::short($r->start_date)
                        .($r->start_date->equalTo($r->end_date) ? '' : ' – '.ThaiDate::short($r->end_date))),
                    'params' => ['leave_type' => $r->leaveType?->name, 'start_date' => $r->start_date->toDateString(), 'end_date' => $r->end_date->toDateString()],
                ]))
            ->concat(self::collect(ApprovalLog::TYPE_TIME_CORRECTION, TimeCorrection::with('attendance')->whereHas('attendance', $own)->where('status', TimeCorrection::APPROVED),
                fn (TimeCorrection $r) => self::dated('คำขอแก้เวลาได้รับการอนุมัติแล้ว', $r->attendance->work_date)))
            ->concat(self::collect(ApprovalLog::TYPE_EARLY_LEAVE, $own(EarlyLeaveRequest::query())->where('status', EarlyLeaveRequest::APPROVED),
                fn (EarlyLeaveRequest $r) => self::dated('คำขอออกก่อนเวลาได้รับการอนุมัติแล้ว', $r->work_date)))
            ->concat(self::collect(ApprovalLog::TYPE_ASSET, $own(AssetRequest::with('asset'))->where('status', AssetRequest::APPROVED),
                fn (AssetRequest $r) => [
                    'title' => 'คำขอทรัพย์สินได้รับการอนุมัติแล้ว',
                    'subtitle' => trim("{$r->asset?->asset_code} {$r->asset?->name}"),
                    'params' => ['asset_code' => $r->asset?->asset_code, 'asset_name' => $r->asset?->name],
                ]))
            ->sortByDesc('approved_at')->values()->all();
    }

    /** @param  callable(Model): array<string, mixed>  $text */
    private static function collect(string $type, Builder $requests, callable $text): Collection
    {
        // เรียงตาม id เพื่อให้ใบลา Intern ที่อนุมัติ 2 ขั้นใช้เวลาของขั้นสุดท้าย
        $approvedAt = ApprovalLog::where('request_type', $type)->where('action', ApprovalLog::APPROVE)
            ->where('acted_at', '>=', now()->subDays(self::DAYS))
            ->whereIn('request_id', (clone $requests)->withOnly([])->select('id'))
            ->orderBy('id')->pluck('acted_at', 'request_id');

        return $approvedAt->isEmpty() ? collect() : $requests->whereKey($approvedAt->keys())->get()->toBase()
            ->map(fn (Model $r) => [
                'id' => "{$type}-approved-{$r->getKey()}",
                'type' => "{$type}_approved",
                ...$text($r),
                'badge_label' => 'อนุมัติแล้ว',
                'badge_variant' => 'success',
                'approved_at' => Carbon::parse($approvedAt[$r->getKey()])->toIso8601String(),
                'to' => self::HISTORY_PAGES[$type],
            ]);
    }

    private static function dated(string $title, mixed $date): array
    {
        $date = Carbon::parse($date);

        return ['title' => $title, 'subtitle' => ThaiDate::short($date), 'params' => ['work_date' => $date->toDateString()]];
    }
}
