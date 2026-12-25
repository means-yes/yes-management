<?php

namespace App\Http\Controllers\Api\V1\Attendance;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\ApprovalLog;
use App\Models\Attachment;
use App\Models\Attendance;
use App\Models\AttendancePurgeRange;
use App\Models\Company;
use App\Models\EarlyLeaveRequest;
use App\Models\LeaveQuota;
use App\Models\LeaveRequest;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Support\Attendance\AttendanceRecorder;
use App\Support\Attendance\CorrectionEvidence;
use App\Support\AuditTrail;
use App\Support\Leave\LeaveService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;

/**
 * ล้างข้อมูลการลงเวลา (Feature 4 · Super admin เท่านั้น · ผู้ใช้สั่ง 17 ธ.ค. 2569 · ตัวกรองเพิ่ม 22 ธ.ค. 2569 test-plan AP5–AP7)
 * ลบจริงตามตัวกรอง ใช้ได้ทุกเซิร์ฟเวอร์:
 * - ช่วงวันที่ หรือ all_dates = true (ทุกช่วงเวลา) · บริษัท (ว่าง = ทุกบริษัท) · พนักงาน employee_ids (ว่าง = ทุกคน)
 * - สถานะ statuses (ว่าง = ทุกสถานะ): on_time · late · absent_half_morning ของแถวการลงเวลา · absent ขาดงานทั้งวัน · leave วันลา (เพิ่ม 22 ธ.ค. AP11)
 *   คำขอแก้เวลาและคำขอออกก่อนเวลาที่ถูกลบต้องเป็นของวันที่แถวการลงเวลาตรงสถานะนั้น
 * - ประเภทข้อมูล types (ว่าง = ทั้งหมด): attendances · time_corrections · early_leave_requests · leave_requests (เพิ่ม 22 ธ.ค. AP11)
 *   ลบแถวการลงเวลาแล้วคำขอแก้เวลาของแถวนั้นถูกลบตามเสมอ (cascade) จึงนับ time_corrections รวมไปด้วยอัตโนมัติ
 * - ใบลา (ผู้ใช้สั่ง 22 ธ.ค. 2569 · AP11): ลบทั้งใบทุกสถานะเมื่อมีวันลาอยู่ในช่วง · ใบที่อนุมัติแล้วคืนวันรับค่าจ้างให้ LEAVE_QUOTA.used_days
 *   ลบไฟล์แนบและประวัติการอนุมัติด้วย · ย้อนกลับไม่ได้
 * ลบการลงเวลาโดยไม่กรองสถานะ (หรือเลือกสถานะขาดงาน) บันทึก ATTENDANCE_PURGE_RANGE ให้ช่วงนั้นไม่นับขาดงาน (absenceRange · test-plan AP8–AP10)
 * ลบประวัติการอนุมัติของคำขอที่ถูกลบไปด้วย · ยอดสายสะสมและขาดครึ่งเช้าคำนวณจากแถวการลงเวลา จึงลดลงตามโดยไม่ต้องแก้ที่อื่น
 * dry_run = true นับจำนวนโดยไม่ลบ · การลบจริงต้องส่ง confirm = true และบันทึก AUDIT_LOG 1 รายการ (target_id 0 = ลบหลายแถว)
 */
class AttendancePurgeController extends Controller
{
    public const TYPES = ['attendances', 'time_corrections', 'early_leave_requests', 'leave_requests'];

    /** สถานะที่เป็นแถวการลงเวลาจริง */
    public const ATTENDANCE_STATUSES = [Attendance::ON_TIME, Attendance::LATE, Attendance::ABSENT_HALF_MORNING];

    public const STATUS_ABSENT = 'absent';

    public const STATUS_LEAVE = 'leave';

    public const STATUSES = [...self::ATTENDANCE_STATUSES, self::STATUS_ABSENT, self::STATUS_LEAVE];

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

        $absenceRange = $this->absenceRange($filters);

        if ($request->boolean('dry_run')) {
            $ids = $this->targetIds($filters, lock: false);

            return ['data' => $this->summary($filters, $this->counts($ids), $absenceRange)];
        }

        $files = [];
        $correctionIds = [];
        $earlyLeaveIds = [];
        $counts = DB::transaction(function () use ($filters, $actor, $absenceRange, &$files, &$correctionIds, &$earlyLeaveIds) {
            $ids = $this->targetIds($filters, lock: true);
            $correctionIds = $ids['time_corrections'];
            $earlyLeaveIds = $ids['early_leave_requests'];

            foreach ([
                ApprovalLog::TYPE_TIME_CORRECTION => $ids['time_corrections'],
                ApprovalLog::TYPE_EARLY_LEAVE => $ids['early_leave_requests'],
                ApprovalLog::TYPE_LEAVE => $ids['leave_requests'],
            ] as $type => $list) {
                foreach ($list->chunk(500) as $chunk) {
                    ApprovalLog::where('request_type', $type)->whereIn('request_id', $chunk)->delete();
                }
            }
            $files = $this->deleteLeaves($ids['leave_requests']);
            foreach ($ids['early_leave_requests']->chunk(500) as $chunk) {
                EarlyLeaveRequest::whereIn('id', $chunk)->delete();
            }
            foreach ($ids['time_corrections']->chunk(500) as $chunk) {
                TimeCorrection::whereIn('id', $chunk)->delete();
            }
            foreach ($ids['attendances']->chunk(500) as $chunk) {
                Attendance::whereIn('id', $chunk)->delete();
            }

            if ($absenceRange !== null) {
                AttendancePurgeRange::create([
                    'company_id' => $filters['company_id'],
                    'employee_ids' => $filters['employee_ids'] === [] ? null : $filters['employee_ids'],
                    'date_from' => $absenceRange['from'],
                    'date_to' => $absenceRange['to'],
                    'purged_by' => $actor->id,
                    'purged_at' => now(),
                ]);
            }

            $counts = $this->counts($ids);
            AuditTrail::record($actor, AuditTrail::DELETE, 'ATTENDANCE', 0, $filters + $counts + ['absence_range' => $absenceRange],
                null, $filters['company_id'], 'ล้างข้อมูลการลงเวลาตามตัวกรองที่เลือก');

            return $counts;
        });

        // ลบไฟล์แนบหลัง commit เพื่อไม่ให้ไฟล์หายเมื่อ transaction ถูกย้อนกลับ
        Storage::disk('local')->delete($files['files'] ?? []);
        foreach ($files['folders'] ?? [] as $folder) {
            Storage::disk('local')->deleteDirectory($folder);
        }
        CorrectionEvidence::deleteFiles($correctionIds);
        CorrectionEvidence::deleteFiles($earlyLeaveIds, EarlyLeaveRequest::class);

        $message = in_array('attendances', $filters['types'], true)
            ? "ล้างข้อมูลการลงเวลาแล้ว {$counts['attendances']} รายการ"
            : "ล้างข้อมูลแล้ว คำขอแก้เวลา {$counts['time_corrections']} รายการ · คำขอออกก่อนเวลา {$counts['early_leave_requests']} รายการ";
        if ($counts['leave_requests'] > 0) {
            $message .= " · ใบลา {$counts['leave_requests']} รายการ";
        }

        return ['message' => $message, 'data' => $this->summary($filters, $counts, $absenceRange)];
    }

    /**
     * ช่วงที่ไม่นับขาดงานหลังล้าง (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan AP8–AP10)
     * บันทึกเมื่อลบการลงเวลาโดยไม่กรองสถานะ หรือเลือกสถานะขาดงาน (กรองสถานะอื่น = ลบบางแถว วันที่ขาดจริงยังต้องนับขาดงาน)
     * วันสิ้นสุดไม่เกินวันที่ล้าง วันหลังจากนั้นจึงยังนับขาดงานตามปกติ · ทุกช่วงเวลา = ตั้งแต่แรกถึงวันที่ล้าง
     *
     * @return array{from: ?string, to: string}|null
     */
    private function absenceRange(array $filters): ?array
    {
        if (! in_array('attendances', $filters['types'], true)
            || ($filters['statuses'] !== [] && ! in_array(self::STATUS_ABSENT, $filters['statuses'], true))) {
            return null;
        }
        $today = now()->toDateString();
        if ($filters['all_dates']) {
            return ['from' => null, 'to' => $today];
        }
        if ($filters['date_from'] > $today) {
            return null;
        }

        return ['from' => $filters['date_from'], 'to' => min($filters['date_to'], $today)];
    }

    /**
     * id ที่จะถูกลบของแต่ละประเภทตามตัวกรอง
     *
     * @return array{attendances: Collection<int, int>, time_corrections: Collection<int, int>, early_leave_requests: Collection<int, int>, leave_requests: Collection<int, int>}
     */
    private function targetIds(array $filters, bool $lock): array
    {
        $types = $filters['types'];
        $scope = fn (Builder $q) => $q
            ->when(! $filters['all_dates'], fn (Builder $w) => $w
                ->whereDate('work_date', '>=', $filters['date_from'])->whereDate('work_date', '<=', $filters['date_to']))
            ->when($filters['company_id'] !== null, fn (Builder $w) => $w->whereHas('employee.org', fn (Builder $o) => $o->where('company_id', $filters['company_id'])))
            ->when($filters['employee_ids'] !== [], fn (Builder $w) => $w->whereIn('employee_id', $filters['employee_ids']));

        // null = ไม่กรองสถานะ · เลือกเฉพาะขาดงานหรือลา = ไม่มีแถวการลงเวลาที่ตรง (whereIn ค่าว่างไม่คืนแถว)
        // แถว "ลาครึ่งเช้า" (ลาแล้วมาทำงานช่วงบ่าย · 24 ธ.ค. 2569) อยู่ในตัวเลือกลา
        $attendanceStatuses = $filters['statuses'] === [] ? null : [
            ...array_values(array_intersect(self::ATTENDANCE_STATUSES, $filters['statuses'])),
            ...(in_array(self::STATUS_LEAVE, $filters['statuses'], true) ? [Attendance::LEAVE_HALF_MORNING] : []),
        ];

        $attendanceQuery = $scope(Attendance::query())
            ->when($attendanceStatuses !== null, fn (Builder $w) => $w->whereIn('status', $attendanceStatuses));
        $matchedAttendanceIds = ($lock ? $attendanceQuery->lockForUpdate() : $attendanceQuery)->pluck('id');

        $earlyLeaveIds = collect();
        if (in_array('early_leave_requests', $types, true)) {
            $earlyQuery = $scope(EarlyLeaveRequest::query())
                // เลือกสถานะแล้ว ลบเฉพาะคำขอออกก่อนเวลาของวันที่แถวการลงเวลาตรงสถานะนั้น
                ->when($attendanceStatuses !== null, fn (Builder $w) => $w->whereExists(fn (QueryBuilder $s) => $s
                    ->select(DB::raw(1))->from('attendances')
                    ->whereColumn('attendances.employee_id', 'early_leave_requests.employee_id')
                    ->whereColumn('attendances.work_date', 'early_leave_requests.work_date')
                    ->whereIn('attendances.status', $attendanceStatuses)));
            $earlyLeaveIds = ($lock ? $earlyQuery->lockForUpdate() : $earlyQuery)->pluck('id');
        }

        // ใบลาทุกสถานะที่มีวันลาอยู่ในช่วง (ลบทั้งใบ) เมื่อไม่กรองสถานะหรือเลือกสถานะลา
        $leaveIds = collect();
        if (in_array('leave_requests', $types, true) && ($filters['statuses'] === [] || in_array(self::STATUS_LEAVE, $filters['statuses'], true))) {
            $leaveQuery = LeaveRequest::query()
                ->when(! $filters['all_dates'], fn (Builder $w) => $w
                    ->whereDate('start_date', '<=', $filters['date_to'])->whereDate('end_date', '>=', $filters['date_from']))
                ->when($filters['company_id'] !== null, fn (Builder $w) => $w->whereHas('employee.org', fn (Builder $o) => $o->where('company_id', $filters['company_id'])))
                ->when($filters['employee_ids'] !== [], fn (Builder $w) => $w->whereIn('employee_id', $filters['employee_ids']));
            $leaveIds = ($lock ? $leaveQuery->lockForUpdate() : $leaveQuery)->pluck('id');
        }

        return [
            'attendances' => in_array('attendances', $types, true) ? $matchedAttendanceIds : collect(),
            'time_corrections' => in_array('time_corrections', $types, true)
                ? TimeCorrection::whereIn('attendance_id', $matchedAttendanceIds)->pluck('id')
                : collect(),
            'early_leave_requests' => $earlyLeaveIds,
            'leave_requests' => $leaveIds,
        ];
    }

    /**
     * ลบใบลา: ใบที่อนุมัติแล้วคืนวันรับค่าจ้างให้ LEAVE_QUOTA ของปีที่ใบลาเริ่ม (วิธีเดียวกับ LeaveService::replaceHalfDay)
     * แถว ATTACHMENT ถูกลบตาม FK cascade · คืน path ไฟล์ให้ลบหลัง commit (แบบ EmployeeWriter::forceDelete)
     *
     * @param  Collection<int, int>  $leaveIds
     * @return array{files: list<string>, folders: list<string>}
     */
    private function deleteLeaves(Collection $leaveIds): array
    {
        if ($leaveIds->isEmpty()) {
            return ['files' => [], 'folders' => []];
        }
        $files = Attachment::whereIn('leave_request_id', $leaveIds)->pluck('file_url')->all();
        $folders = $leaveIds->map(fn ($id) => 'leave-certificates/'.$id)->all();

        $approved = LeaveRequest::with(['employee.employment', 'leaveType'])->whereIn('id', $leaveIds)
            ->where('status', LeaveRequest::APPROVED)->get()
            ->each(function (LeaveRequest $leave) {
                $quota = LeaveQuota::where('employee_id', $leave->employee_id)->where('leave_type_id', $leave->leave_type_id)
                    ->where('year', $leave->start_date->year)->lockForUpdate()->first();
                $quota?->update(['used_days' => max(0, $quota->used_days - LeaveService::paidDaysOf($leave))]);
            });
        foreach ($leaveIds->chunk(500) as $chunk) {
            LeaveRequest::whereIn('id', $chunk)->delete();
        }
        // ใบลาถูกลบแล้ว วัน "ลาครึ่งเช้า" ที่ยังมีการลงเวลาอยู่กลับไปนับตามกติกา (test-plan ML3)
        $approved->each(fn (LeaveRequest $leave) => AttendanceRecorder::refreshStatusesFor($leave));

        return ['files' => $files, 'folders' => $folders];
    }

    /** @return array{attendances: int, time_corrections: int, early_leave_requests: int, leave_requests: int} */
    private function counts(array $ids): array
    {
        return array_map(fn (Collection $list) => $list->count(), $ids);
    }

    /** @return array<string, mixed> */
    private function summary(array $filters, array $counts, ?array $absenceRange): array
    {
        return $filters + [
            'company_name' => $filters['company_id'] !== null ? Company::find($filters['company_id'])?->name : null,
            // ช่วงที่จะไม่นับขาดงานหลังล้าง (null = ไม่มี) · หน้าจอกดล้างได้แม้ไม่มีแถวให้ลบเมื่อมีค่านี้
            'absence_range' => $absenceRange,
        ] + $counts;
    }
}
