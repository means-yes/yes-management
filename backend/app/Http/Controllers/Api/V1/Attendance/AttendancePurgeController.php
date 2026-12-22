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
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * ล้างข้อมูลการลงเวลา (Feature 4 · Super admin เท่านั้น · ผู้ใช้สั่ง 17 ธ.ค. 2569 · ตัวกรองเพิ่ม 22 ธ.ค. 2569 test-plan AP5–AP7)
 * ลบจริงตามตัวกรอง ใช้ได้ทุกเซิร์ฟเวอร์:
 * - ช่วงวันที่ หรือ all_dates = true (ทุกช่วงเวลา) · บริษัท (ว่าง = ทุกบริษัท) · พนักงาน employee_ids (ว่าง = ทุกคน)
 * - สถานะ statuses ของแถวการลงเวลา (ว่าง = ทุกสถานะ) · คำขอแก้เวลาและคำขอออกก่อนเวลาที่ถูกลบต้องเป็นของวันที่ตรงสถานะนั้น
 * - ประเภทข้อมูล types (ว่าง = ทั้งหมด): attendances · time_corrections · early_leave_requests
 *   ลบแถวการลงเวลาแล้วคำขอแก้เวลาของแถวนั้นถูกลบตามเสมอ (cascade) จึงนับ time_corrections รวมไปด้วยอัตโนมัติ
 * ลบประวัติการอนุมัติของคำขอที่ถูกลบไปด้วย · ยอดสายสะสมและขาดครึ่งเช้าคำนวณจากแถวการลงเวลา จึงลดลงตามโดยไม่ต้องแก้ที่อื่น
 * dry_run = true นับจำนวนโดยไม่ลบ · การลบจริงต้องส่ง confirm = true และบันทึก AUDIT_LOG 1 รายการ (target_id 0 = ลบหลายแถว)
 */
class AttendancePurgeController extends Controller
{
    public const TYPES = ['attendances', 'time_corrections', 'early_leave_requests'];

    public const STATUSES = [Attendance::ON_TIME, Attendance::LATE, Attendance::ABSENT_HALF_MORNING];

    public function __invoke(Request $request): array
    {
        /** @var User $actor */
        $actor = $request->user();
        if (! $actor->isSuperAdmin()) {
            throw new ApiException(403, 'FORBIDDEN', 'เฉพาะ Super admin ล้างข้อมูลการลงเวลาได้');
        }

        $data = $request->validate([
            'all_dates' => ['sometimes', 'boolean'],
            'date_from' => ['exclude_if:all_dates,true', 'exclude_if:all_dates,1', 'required', 'date_format:Y-m-d'],
            'date_to' => ['exclude_if:all_dates,true', 'exclude_if:all_dates,1', 'required', 'date_format:Y-m-d', 'after_or_equal:date_from'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'employee_ids' => ['sometimes', 'array', 'max:500'],
            'employee_ids.*' => ['integer', 'distinct', 'exists:employees,id'],
            'statuses' => ['sometimes', 'array'],
            'statuses.*' => ['string', 'distinct', Rule::in(self::STATUSES)],
            'types' => ['sometimes', 'array'],
            'types.*' => ['string', 'distinct', Rule::in(self::TYPES)],
            'dry_run' => ['sometimes', 'boolean'],
            'confirm' => ['exclude_if:dry_run,true', 'exclude_if:dry_run,1', 'accepted'],
        ], [
            'date_from.required' => 'กรุณาเลือกวันที่เริ่ม หรือเลือกทุกช่วงเวลา',
            'date_from.date_format' => 'วันที่เริ่มต้องเป็นรูปแบบ YYYY-MM-DD',
            'date_to.required' => 'กรุณาเลือกวันที่สิ้นสุด หรือเลือกทุกช่วงเวลา',
            'date_to.date_format' => 'วันที่สิ้นสุดต้องเป็นรูปแบบ YYYY-MM-DD',
            'date_to.after_or_equal' => 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม',
            'company_id.*' => 'ไม่พบบริษัทที่เลือก',
            'employee_ids.*' => 'ไม่พบพนักงานที่เลือก',
            'statuses.*' => 'สถานะที่เลือกไม่ถูกต้อง',
            'types.*' => 'ประเภทข้อมูลที่เลือกไม่ถูกต้อง',
            'confirm.accepted' => 'กรุณายืนยันการล้างข้อมูล',
        ]);

        $filters = [
            'all_dates' => $request->boolean('all_dates'),
            'date_from' => $data['date_from'] ?? null,
            'date_to' => $data['date_to'] ?? null,
            'company_id' => isset($data['company_id']) ? (int) $data['company_id'] : null,
            'employee_ids' => array_values(array_map('intval', $data['employee_ids'] ?? [])),
            'statuses' => array_values($data['statuses'] ?? []),
            'types' => array_values(array_intersect(self::TYPES, $data['types'] ?? self::TYPES)),
        ];
        if ($filters['types'] === []) {
            $filters['types'] = self::TYPES;
        }
        // ลบแถวการลงเวลา = คำขอแก้เวลาของแถวนั้นถูกลบตาม (cascade) จึงรวมไว้ในประเภทที่ลบเสมอ
        if (in_array('attendances', $filters['types'], true) && ! in_array('time_corrections', $filters['types'], true)) {
            $filters['types'] = array_values(array_intersect(self::TYPES, [...$filters['types'], 'time_corrections']));
        }

        if ($request->boolean('dry_run')) {
            $ids = $this->targetIds($filters, lock: false);

            return ['data' => $this->summary($filters, $this->counts($ids))];
        }

        $counts = DB::transaction(function () use ($filters, $actor) {
            $ids = $this->targetIds($filters, lock: true);

            foreach ([ApprovalLog::TYPE_TIME_CORRECTION => $ids['time_corrections'], ApprovalLog::TYPE_EARLY_LEAVE => $ids['early_leave_requests']] as $type => $list) {
                foreach ($list->chunk(500) as $chunk) {
                    ApprovalLog::where('request_type', $type)->whereIn('request_id', $chunk)->delete();
                }
            }
            foreach ($ids['early_leave_requests']->chunk(500) as $chunk) {
                EarlyLeaveRequest::whereIn('id', $chunk)->delete();
            }
            foreach ($ids['time_corrections']->chunk(500) as $chunk) {
                TimeCorrection::whereIn('id', $chunk)->delete();
            }
            foreach ($ids['attendances']->chunk(500) as $chunk) {
                Attendance::whereIn('id', $chunk)->delete();
            }

            $counts = $this->counts($ids);
            AuditTrail::record($actor, AuditTrail::DELETE, 'ATTENDANCE', 0, $filters + $counts,
                null, $filters['company_id'], 'ล้างข้อมูลการลงเวลาตามตัวกรองที่เลือก');

            return $counts;
        });

        $message = in_array('attendances', $filters['types'], true)
            ? "ล้างข้อมูลการลงเวลาแล้ว {$counts['attendances']} รายการ"
            : "ล้างข้อมูลแล้ว คำขอแก้เวลา {$counts['time_corrections']} รายการ · คำขอออกก่อนเวลา {$counts['early_leave_requests']} รายการ";

        return ['message' => $message, 'data' => $this->summary($filters, $counts)];
    }

    /**
     * id ที่จะถูกลบของแต่ละประเภทตามตัวกรอง
     *
     * @return array{attendances: Collection<int, int>, time_corrections: Collection<int, int>, early_leave_requests: Collection<int, int>}
     */
    private function targetIds(array $filters, bool $lock): array
    {
        $types = $filters['types'];
        $scope = fn (Builder $q) => $q
            ->when(! $filters['all_dates'], fn (Builder $w) => $w
                ->whereDate('work_date', '>=', $filters['date_from'])->whereDate('work_date', '<=', $filters['date_to']))
            ->when($filters['company_id'] !== null, fn (Builder $w) => $w->whereHas('employee.org', fn (Builder $o) => $o->where('company_id', $filters['company_id'])))
            ->when($filters['employee_ids'] !== [], fn (Builder $w) => $w->whereIn('employee_id', $filters['employee_ids']));

        $attendanceQuery = $scope(Attendance::query())
            ->when($filters['statuses'] !== [], fn (Builder $w) => $w->whereIn('status', $filters['statuses']));
        $matchedAttendanceIds = ($lock ? $attendanceQuery->lockForUpdate() : $attendanceQuery)->pluck('id');

        $earlyLeaveIds = collect();
        if (in_array('early_leave_requests', $types, true)) {
            $earlyQuery = $scope(EarlyLeaveRequest::query())
                // เลือกสถานะแล้ว ลบเฉพาะคำขอออกก่อนเวลาของวันที่แถวการลงเวลาตรงสถานะนั้น
                ->when($filters['statuses'] !== [], fn (Builder $w) => $w->whereExists(fn (QueryBuilder $s) => $s
                    ->select(DB::raw(1))->from('attendances')
                    ->whereColumn('attendances.employee_id', 'early_leave_requests.employee_id')
                    ->whereColumn('attendances.work_date', 'early_leave_requests.work_date')
                    ->whereIn('attendances.status', $filters['statuses'])));
            $earlyLeaveIds = ($lock ? $earlyQuery->lockForUpdate() : $earlyQuery)->pluck('id');
        }

        return [
            'attendances' => in_array('attendances', $types, true) ? $matchedAttendanceIds : collect(),
            'time_corrections' => in_array('time_corrections', $types, true)
                ? TimeCorrection::whereIn('attendance_id', $matchedAttendanceIds)->pluck('id')
                : collect(),
            'early_leave_requests' => $earlyLeaveIds,
        ];
    }

    /** @return array{attendances: int, time_corrections: int, early_leave_requests: int} */
    private function counts(array $ids): array
    {
        return array_map(fn (Collection $list) => $list->count(), $ids);
    }

    /** @return array<string, mixed> */
    private function summary(array $filters, array $counts): array
    {
        return $filters + [
            'company_name' => $filters['company_id'] !== null ? Company::find($filters['company_id'])?->name : null,
        ] + $counts;
    }
}
