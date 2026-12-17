<?php

namespace App\Http\Controllers\Api\V1\Attendance;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\ApprovalLog;
use App\Models\Attendance;
use App\Models\Company;
use App\Models\EarlyLeaveRequest;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Support\AuditTrail;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * ล้างข้อมูลการลงเวลาของทุกคน (Feature 4 · Super admin เท่านั้น · ผู้ใช้สั่ง 17 ธ.ค. 2569)
 * ลบจริงทุกสถานะในช่วงวันที่เลือก ของบริษัทที่เลือกหรือทุกบริษัท ใช้ได้ทุกเซิร์ฟเวอร์
 * ลบไปด้วย: คำขอแก้เวลา (cascade ของ time_corrections) คำขอออกก่อนเวลาของวันเดียวกัน และประวัติการอนุมัติของคำขอเหล่านั้น
 * ยอดสายสะสมและขาดครึ่งเช้าคำนวณจากแถวการลงเวลา จึงลดลงตามโดยไม่ต้องแก้ที่อื่น
 * dry_run = true นับจำนวนโดยไม่ลบ · การลบจริงต้องส่ง confirm = true และบันทึก AUDIT_LOG 1 รายการ (target_id 0 = ลบหลายแถว)
 */
class AttendancePurgeController extends Controller
{
    public function __invoke(Request $request): array
    {
        /** @var User $actor */
        $actor = $request->user();
        if (! $actor->isSuperAdmin()) {
            throw new ApiException(403, 'FORBIDDEN', 'เฉพาะ Super admin ล้างข้อมูลการลงเวลาได้');
        }

        $data = $request->validate([
            'date_from' => ['required', 'date_format:Y-m-d'],
            'date_to' => ['required', 'date_format:Y-m-d', 'after_or_equal:date_from'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'dry_run' => ['sometimes', 'boolean'],
            'confirm' => ['exclude_if:dry_run,true', 'exclude_if:dry_run,1', 'accepted'],
        ], [
            'date_from.required' => 'กรุณาเลือกวันที่เริ่ม',
            'date_from.date_format' => 'วันที่เริ่มต้องเป็นรูปแบบ YYYY-MM-DD',
            'date_to.required' => 'กรุณาเลือกวันที่สิ้นสุด',
            'date_to.date_format' => 'วันที่สิ้นสุดต้องเป็นรูปแบบ YYYY-MM-DD',
            'date_to.after_or_equal' => 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม',
            'company_id.*' => 'ไม่พบบริษัทที่เลือก',
            'confirm.accepted' => 'กรุณายืนยันการล้างข้อมูล',
        ]);

        $from = $data['date_from'];
        $to = $data['date_to'];
        $companyId = isset($data['company_id']) ? (int) $data['company_id'] : null;

        $inScope = fn (Builder $q) => $q
            ->whereDate('work_date', '>=', $from)->whereDate('work_date', '<=', $to)
            ->when($companyId !== null, fn (Builder $w) => $w->whereHas('employee.org', fn (Builder $o) => $o->where('company_id', $companyId)));

        if ($request->boolean('dry_run')) {
            $attendanceIds = $inScope(Attendance::query())->pluck('id');

            return ['data' => $this->summary($from, $to, $companyId, [
                'attendances' => $attendanceIds->count(),
                'time_corrections' => TimeCorrection::whereIn('attendance_id', $attendanceIds)->count(),
                'early_leave_requests' => $inScope(EarlyLeaveRequest::query())->count(),
            ])];
        }

        $counts = DB::transaction(function () use ($inScope, $actor, $from, $to, $companyId) {
            $attendanceIds = $inScope(Attendance::query())->lockForUpdate()->pluck('id');
            $correctionIds = TimeCorrection::whereIn('attendance_id', $attendanceIds)->pluck('id');
            $earlyLeaveIds = $inScope(EarlyLeaveRequest::query())->lockForUpdate()->pluck('id');

            foreach ([ApprovalLog::TYPE_TIME_CORRECTION => $correctionIds, ApprovalLog::TYPE_EARLY_LEAVE => $earlyLeaveIds] as $type => $ids) {
                foreach ($ids->chunk(500) as $chunk) {
                    ApprovalLog::where('request_type', $type)->whereIn('request_id', $chunk)->delete();
                }
            }
            foreach ($earlyLeaveIds->chunk(500) as $chunk) {
                EarlyLeaveRequest::whereIn('id', $chunk)->delete();
            }
            // คำขอแก้เวลาถูกลบตาม cascadeOnDelete ของ time_corrections
            foreach ($attendanceIds->chunk(500) as $chunk) {
                Attendance::whereIn('id', $chunk)->delete();
            }

            $counts = [
                'attendances' => $attendanceIds->count(),
                'time_corrections' => $correctionIds->count(),
                'early_leave_requests' => $earlyLeaveIds->count(),
            ];
            AuditTrail::record($actor, AuditTrail::DELETE, 'ATTENDANCE', 0,
                ['date_from' => $from, 'date_to' => $to, 'company_id' => $companyId] + $counts,
                null, $companyId, 'ล้างข้อมูลการลงเวลาของทุกคนในช่วงวันที่เลือก');

            return $counts;
        });

        return [
            'message' => "ล้างข้อมูลการลงเวลาแล้ว {$counts['attendances']} รายการ",
            'data' => $this->summary($from, $to, $companyId, $counts),
        ];
    }

    /**
     * @param  array{attendances: int, time_corrections: int, early_leave_requests: int}  $counts
     * @return array<string, mixed>
     */
    private function summary(string $from, string $to, ?int $companyId, array $counts): array
    {
        return [
            'date_from' => $from,
            'date_to' => $to,
            'company_id' => $companyId,
            'company_name' => $companyId !== null ? Company::find($companyId)?->name : null,
        ] + $counts;
    }
}
