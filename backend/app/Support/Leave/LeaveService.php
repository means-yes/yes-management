<?php

namespace App\Support\Leave;

use App\Exceptions\ApiException;
use App\Models\ApprovalLog;
use App\Models\Employee;
use App\Models\Holiday;
use App\Models\LeaveQuota;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\SystemSetting;
use App\Models\Team;
use App\Support\Approvals\ApprovalSteps;
use App\Support\AttachmentFiles;
use App\Support\Attendance\AttendanceRecorder;
use App\Support\LeaveQuota\QuotaManager;
use App\Support\LeaveQuota\QuotaRule;
use App\Support\Notifications\RequestAlerts;
use Carbon\CarbonInterface;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * ยื่นใบลาและตรวจเงื่อนไขก่อนส่ง (Feature 5 · test-plan Q6–Q14)
 * Backend คำนวณจำนวนวันเองเสมอ ไม่เชื่อ total_days ที่หน้าจอส่งมา
 * กติกาอ่านจาก LEAVE_TYPE, LEAVE_QUOTA และปฏิทินวันหยุดของพนักงานทุกครั้ง
 */
class LeaveService
{
    /** @return array<string, true> วันหยุดในปฏิทินของพนักงาน ช่วงวันที่ที่ระบุ */
    public static function holidays(Employee $employee, CarbonInterface $start, CarbonInterface $end): array
    {
        $calendarId = $employee->employment?->calendar_id;
        if ($calendarId === null) {
            return [];
        }

        return Holiday::ofCalendarSeries($calendarId)
            ->whereBetween('holiday_date', [$start->toDateString(), $end->toDateString()])
            ->pluck('holiday_date')
            ->mapWithKeys(fn ($date) => [Carbon::parse($date)->format('Y-m-d') => true])
            ->all();
    }

    /** วันลารับค่าจ้างของใบ · ใบที่ยื่นก่อนแยกรับ/ไม่รับค่าจ้าง (11 ธ.ค. 2569) นับเป็นรับค่าจ้างทั้งใบ */
    public static function paidDaysOf(LeaveRequest $leave): float
    {
        return $leave->paid_days ?? self::daysOf($leave);
    }

    /** ประเภทนี้มีลาไม่รับค่าจ้างหรือไม่: max_days ว่าง (ไม่จำกัด) หรือมากกว่าวันรับค่าจ้าง */
    public static function allowsUnpaid(LeaveType $type): bool
    {
        return $type->max_days === null || $type->max_days > $type->default_days;
    }

    /**
     * วันลาสูงสุดต่อปีของพนักงานในประเภทนี้ (รวมไม่รับค่าจ้าง) · null = ไม่จำกัด
     * - ยังไม่มีสิทธิ์ประเภทนี้ (โควตารับค่าจ้างเป็น 0 เพราะทดลองงานหรืออายุงานไม่ถึง · test-plan Q1–Q3): ลาไม่รับค่าจ้างก็ไม่ได้
     * - ประเภทที่ไม่มีลาไม่รับค่าจ้าง: เท่าวันรับค่าจ้างของพนักงาน (รวมยอดที่ HR ปรับ)
     * - HR ปรับโควตาเกิน max_days ได้ เพดานจึงเป็นค่าที่มากกว่า
     */
    public static function yearCap(LeaveType $type, ?LeaveQuota $quota): ?float
    {
        $paidEntitled = $quota !== null ? $quota->entitled_days + $quota->carried_days : 0.0;
        if ($paidEntitled <= 0 && $type->default_days > 0) {
            return 0.0;
        }
        if (! self::allowsUnpaid($type)) {
            return $paidEntitled;
        }

        return $type->max_days === null ? null : max($type->max_days, $paidEntitled);
    }

    /** จำนวนวันที่หักตอนยื่น (A3) · ใบที่ยื่นก่อนมีคอลัมน์ days คำนวณจากปฏิทินแทน */
    public static function daysOf(LeaveRequest $leave): float
    {
        if ($leave->days !== null) {
            return $leave->days;
        }

        return LeaveDays::count(
            $leave->start_date, $leave->end_date, $leave->period,
            self::holidays($leave->employee, $leave->start_date, $leave->end_date),
            (bool) $leave->leaveType?->counts_holidays,
            countsWeekends: false,
        );
    }

    /**
     * วันที่ใบลานี้ใช้จริง เฉพาะช่วง $from–$to · คำนวณจากช่วงเต็มของใบก่อนแล้วจึงตัด เพื่อให้รู้ว่าใบคร่อมเสาร์-อาทิตย์
     * ใบที่ยื่นก่อนกติกานับเสาร์-อาทิตย์ที่คร่อม (28 ธ.ค. 2569) คงวันเดิม เพราะโควตาหักตาม days ที่เก็บไว้แล้ว
     *
     * @param  array<string, true>  $holidays  วันหยุดที่คลุมช่วงเต็มของใบลา
     * @return list<string>
     */
    public static function chargedDates(LeaveRequest $leave, array $holidays, CarbonInterface $from, CarbonInterface $to): array
    {
        $dates = fn (bool $countsWeekends) => LeaveDays::chargeableDates(
            $leave->start_date, $leave->end_date, $holidays, (bool) $leave->leaveType?->counts_holidays, $countsWeekends,
        );
        $workdays = $dates(false);
        $used = $leave->days !== null && $leave->days > count($workdays) ? $dates(true) : $workdays;
        [$first, $last] = [$from->toDateString(), $to->toDateString()];

        return array_values(array_filter($used, fn (string $date) => $date >= $first && $date <= $last));
    }

    /** ช่วงเวลาของใบลาไม่ถึงวัน ตามกติกาบริษัทของพนักงาน (ใช้ตรวจลาซ้อน) */
    private static function windowOf(LeaveRequest $leave, ?SystemSetting $setting): ?array
    {
        return LeaveDays::window($leave->period, $leave->start_time, $leave->end_time, $setting);
    }

    /**
     * ลารายชั่วโมง: วันเดียว ภายในเวลางานของบริษัท ช่วงละเต็มชั่วโมง อย่างน้อย 1 ชั่วโมง และน้อยกว่าชั่วโมงทำงานต่อวัน
     *
     * @return array{0: string, 1: string, 2: float} [start_time, end_time, hours]
     */
    private static function hourlyRange(array $data, ?SystemSetting $setting): array
    {
        if ($setting?->leave_hours_per_day === null) {
            throw new ApiException(409, 'LEAVE_RULES_MISSING', 'บริษัทของท่านยังไม่ได้ตั้งชั่วโมงทำงานต่อวันสำหรับลารายชั่วโมง กรุณาติดต่อผู้ดูแลระบบ');
        }
        $invalid = fn (string $message) => new ApiException(422, 'LEAVE_TIME_INVALID', $message, ['end_time' => [$message]]);

        $from = LeaveDays::minutes($data['start_time']);
        $to = LeaveDays::minutes($data['end_time']);
        $workStart = substr($setting->work_start, 0, 5);
        $workEnd = substr($setting->work_end, 0, 5);
        if ($from < LeaveDays::minutes($workStart) || $to > LeaveDays::minutes($workEnd)) {
            throw $invalid("เวลาลาต้องอยู่ในเวลางาน {$workStart}–{$workEnd} น.");
        }
        if ($to <= $from || ($to - $from) % 60 !== 0) {
            throw $invalid('เวลาสิ้นสุดต้องหลังเวลาเริ่ม และห่างกันเป็นจำนวนเต็มชั่วโมง');
        }
        $hours = ($to - $from) / 60;
        if ($hours >= $setting->leave_hours_per_day) {
            throw $invalid(sprintf('ลา %s ชั่วโมงเท่ากับเวลางาน 1 วันขึ้นไป กรุณาเลือกลาเต็มวัน', self::fmt($hours)));
        }

        return [$data['start_time'].':00', $data['end_time'].':00', (float) $hours];
    }

    /**
     * @param  array{leave_type_id: int, period: string, start_date: string, end_date: string, start_time?: string|null, end_time?: string|null, reason: string, replaces_leave_id?: int|null, period_change_reason?: string|null}  $data
     * @param  list<UploadedFile>  $certificates
     */
    public static function submit(Employee $employee, array $data, array $certificates): LeaveRequest
    {
        $type = LeaveType::findOrFail($data['leave_type_id']);
        if (! QuotaRule::allows($type, $employee)) {
            $isIntern = $employee->isIntern();
            $detail = match (true) {
                $isIntern => 'นักศึกษาฝึกงานยื่นได้เฉพาะประเภทการลาสำหรับนักศึกษาฝึกงาน',
                (bool) $type->intern_only => 'ประเภทการลานี้ใช้ได้เฉพาะนักศึกษาฝึกงาน',
                default => 'ลาคลอดใช้ได้เฉพาะพนักงานหญิง',
            };
            throw new ApiException(422, 'LEAVE_TYPE_NOT_ALLOWED', 'ประเภทการลานี้ไม่สามารถใช้กับบัญชีของท่านได้', [
                'leave_type_id' => [$detail],
            ]);
        }
        $start = Carbon::parse($data['start_date'])->startOfDay();
        // ใบไม่ถึงวัน (ครึ่งวัน รายชั่วโมง) อยู่ในวันเดียวเสมอ
        $end = $data['period'] === 'full' ? Carbon::parse($data['end_date'])->startOfDay() : $start->copy();
        $year = $start->year;
        $setting = SystemSetting::forCompany($employee->org?->company_id ?? 0);
        [$startTime, $endTime, $hours] = $data['period'] === 'hourly' ? self::hourlyRange($data, $setting) : [null, null, null];

        // A12 (ตกลง 10 ธ.ค. 2569): ยื่นได้ทั้งปีปัจจุบันและปีหน้า · ใบหนึ่งต้องอยู่ในปีเดียว เพราะโควตาแยกรายปี
        if ($end->lt($start) || $end->year !== $year || ! in_array($year, [now()->year, now()->year + 1], true)) {
            throw new ApiException(422, 'LEAVE_DATE_INVALID', 'ช่วงวันที่ลาต้องอยู่ในปีปัจจุบันหรือปีหน้า ภายในปีเดียวกัน (ลาคร่อมสิ้นปีให้แยกเป็น 2 ใบ) และวันสิ้นสุดต้องไม่ก่อนวันเริ่ม');
        }

        $days = LeaveDays::count($start, $end, $data['period'], self::holidays($employee, $start, $end), $type->counts_holidays,
            $hours, $setting?->leave_hours_per_day);
        if ($days <= 0) {
            throw new ApiException(422, 'LEAVE_DATE_INVALID', 'ช่วงวันที่ที่เลือกเป็นวันหยุดทั้งหมด จึงไม่ต้องยื่นใบลา');
        }

        // Q10: ลาติดกันถึงจำนวนวันที่กำหนดต้องแนบใบรับรองแพทย์
        if ($type->cert_required_days !== null && $days >= $type->cert_required_days && $certificates === []) {
            throw new ApiException(422, 'MEDICAL_CERT_REQUIRED', 'ประเภทการลาและจำนวนวันที่เลือกจำเป็นต้องแนบไฟล์ใบรับรองแพทย์', [
                'medical_cert' => ["ลาตั้งแต่ {$type->cert_required_days} วันขึ้นไปต้องแนบใบรับรองแพทย์"],
            ]);
        }

        $quotas = QuotaManager::forYear($employee, $year);

        $window = LeaveDays::window($data['period'], $startTime, $endTime, $setting);

        return AttachmentFiles::save(function () use ($employee, $type, $data, $start, $end, $days, $year, $quotas, $setting, $window, $startTime, $endTime, $hours) {
            // ลาครึ่งวันกลับไม่ทัน: ยกเลิกใบครึ่งวันเดิมก่อนตรวจ เพื่อไม่ให้นับซ้อนและคืนโควตาถ้าอนุมัติแล้ว
            $replaced = isset($data['replaces_leave_id'])
                ? self::replaceHalfDay($employee, (int) $data['replaces_leave_id'], $data['period'], $start, $end)
                : null;

            // ล็อกแถวโควตา เพื่อไม่ให้ยื่นพร้อมกัน 2 ใบแล้วใช้เกินสิทธิ์
            $quota = LeaveQuota::whereKey($quotas->firstWhere('leave_type_id', $type->id)?->id)->lockForUpdate()->first();

            self::ensureNoOwnOverlap($employee, $start, $end, $data['period'], $window, $setting);

            // Q8, Q12, Q13: วันรับค่าจ้างคงเหลือหักใบลาที่ยังรออนุมัติของประเภทเดียวกันด้วย
            $active = LeaveRequest::with(['employee.employment', 'leaveType'])
                ->where('employee_id', $employee->id)->where('leave_type_id', $type->id)
                ->whereIn('status', LeaveRequest::ACTIVE_STATUSES)
                ->whereYear('start_date', $year)->get();
            $reservedPaid = $active->whereIn('status', [LeaveRequest::PENDING, LeaveRequest::NEED_REASON])
                ->sum(fn (LeaveRequest $l) => self::paidDaysOf($l));
            $paidAvailable = max(0.0, ($quota?->remaining() ?? 0) - $reservedPaid);

            // ส่วนที่เกินวันรับค่าจ้างเป็นลาไม่รับค่าจ้าง ได้ไม่เกินวันลาสูงสุดต่อปีของประเภทนี้ (ทีมตกลง 11 ธ.ค. 2569)
            $cap = self::yearCap($type, $quota);
            $allowed = match (true) {
                $cap === null => INF,
                // ไม่มีลาไม่รับค่าจ้าง หรือยังไม่มีสิทธิ์: ใช้ได้เท่าวันรับค่าจ้างคงเหลือ (Q8)
                $cap <= 0.0 || ! self::allowsUnpaid($type) => min($paidAvailable, max(0.0, $cap)),
                default => max(0.0, $cap - $active->sum(fn (LeaveRequest $l) => self::daysOf($l))),
            };
            if ($days > $allowed + 0.0001) {
                throw new ApiException(422, 'LEAVE_QUOTA_EXCEEDED', 'วันลาคงเหลือไม่เพียงพอสำหรับช่วงวันที่ที่ท่านเลือก', [
                    'start_date' => [sprintf('ลาได้อีก %s วัน แต่ช่วงที่เลือกใช้ %s วัน', self::fmt($allowed), self::fmt($days))],
                ]);
            }
            $paid = round(min($days, $paidAvailable), 3);

            // Q9: คนในทีมเดียวกันลาซ้อนไม่ได้ ยกเว้นประเภทที่ team_overlap_ok (ลาป่วย ลาคลอด)
            if (! $type->team_overlap_ok) {
                self::ensureNoTeamOverlap($employee, $start, $end, $data['period'], $window, $setting);
            }

            $leave = LeaveRequest::create([
                'employee_id' => $employee->id,
                'leave_type_id' => $type->id,
                'start_date' => $start->toDateString(),
                'end_date' => $end->toDateString(),
                'period' => $data['period'],
                'start_time' => $startTime,
                'end_time' => $endTime,
                'hours' => $hours,
                'days' => $days,
                // แยกตอนยื่นเพื่อแสดงผล · คำนวณใหม่อีกครั้งตอนอนุมัติ เพราะโควตาอาจเปลี่ยนระหว่างรอ
                'paid_days' => $paid,
                'unpaid_days' => round($days - $paid, 3),
                'original_period' => $replaced?->period,
                'period_change_reason' => $replaced !== null ? trim((string) ($data['period_change_reason'] ?? '')) : null,
                'reason' => trim($data['reason']),
                'status' => LeaveRequest::PENDING,
                // มีค่าเฉพาะใบลาของ Intern (ApprovalSteps::start ตั้งขั้นจริงต่อจากนี้) · ใบลาทั่วไปเป็น NULL เสมอ
                'approval_step' => $employee->isIntern() ? LeaveRequest::STEP_LEAD : null,
            ]);
            ApprovalSteps::start($leave);
            RequestAlerts::submitted(ApprovalLog::TYPE_LEAVE, $leave->id);

            return $leave;
        }, $certificates, self::putCertificate(...));
    }

    /**
     * ผู้ยื่นแก้เหตุผลและไฟล์แนบก่อนอนุมัติขั้นแรก (25 ธ.ค. 2569 · test-plan LE1–LE5) · ประเภทและวันลาแก้ไม่ได้ และไม่แจ้งเตือนผู้อนุมัติ
     *
     * @param  list<UploadedFile>  $certificates  ไฟล์ใหม่แทนไฟล์เดิมทั้งชุด · [] = ใช้ไฟล์เดิม
     */
    public static function edit(LeaveRequest $leave, string $reason, array $certificates): void
    {
        AttachmentFiles::save(function () use ($leave, $reason) {
            // ล็อกแถวเดียวกับ ApprovalService::decideLeave เพื่อไม่ให้แก้ชนกับการอนุมัติ
            $leave = LeaveRequest::lockForUpdate()->findOrFail($leave->id);
            if (! $leave->canBeEdited()) {
                throw new ApiException(409, 'REQUEST_NOT_EDITABLE', 'แก้ไขได้เฉพาะใบลาที่ยังไม่ผ่านการพิจารณาขั้นแรก');
            }
            $leave->update(['reason' => trim($reason), 'edited_at' => now()]);

            return $leave;
        }, $certificates, self::putCertificate(...));
    }

    public static function editReason(LeaveRequest $leave, string $reason): LeaveRequest
    {
        if ($leave->status !== LeaveRequest::NEED_REASON) {
            throw new ApiException(409, 'LEAVE_NOT_EDITABLE', 'แก้เหตุผลได้เฉพาะใบลาที่ผู้อนุมัติขอเหตุผลเพิ่ม');
        }
        if ($leave->reason_edit_count >= LeaveRequest::REASON_EDIT_LIMIT) {
            throw new ApiException(422, 'LEAVE_REASON_EDIT_LIMIT_EXCEEDED', 'ท่านใช้สิทธิ์แก้ไขเหตุผลการลาครบตามจำนวนครั้งที่บริษัทกำหนดแล้ว');
        }

        $leave->update([
            'reason' => trim($reason),
            'reason_edit_count' => $leave->reason_edit_count + 1,
            'status' => LeaveRequest::PENDING,
            'edited_at' => now(),
        ]);
        RequestAlerts::submitted(ApprovalLog::TYPE_LEAVE, $leave->id);

        return $leave;
    }

    /** พนักงานยกเลิกใบลาของตนเองได้ก่อนอนุมัติ (A3) · ยังไม่หักโควตา จึงไม่ต้องคืน */
    public static function cancel(LeaveRequest $leave): LeaveRequest
    {
        return DB::transaction(function () use ($leave) {
            $leave = LeaveRequest::lockForUpdate()->findOrFail($leave->id);
            if (! in_array($leave->status, LeaveRequest::CANCELLABLE_STATUSES, true)) {
                throw new ApiException(422, 'LEAVE_CANNOT_CANCEL', 'ยกเลิกได้เฉพาะใบลาที่ยังไม่ได้รับการพิจารณา ใบลาที่อนุมัติแล้วกรุณาติดต่อฝ่ายบุคคล');
            }
            $leave->update(['status' => LeaveRequest::CANCELLED]);

            return $leave;
        });
    }

    /**
     * ลาครึ่งวันกลับไม่ทัน (Feature 5): ยกเลิกใบครึ่งวันเดิมของวันเดียวกัน แล้วให้ใบเต็มวันใหม่แทน
     * ใบเดิมที่อนุมัติแล้วถูกคืน used_days ใน LEAVE_QUOTA ด้วย เพราะใบใหม่จะหักใหม่เมื่ออนุมัติ
     */
    private static function replaceHalfDay(Employee $employee, int $leaveId, string $period, CarbonInterface $start, CarbonInterface $end): LeaveRequest
    {
        $old = LeaveRequest::with(['employee.employment', 'leaveType'])->where('employee_id', $employee->id)->lockForUpdate()->find($leaveId);
        $invalid = fn (string $message) => new ApiException(422, 'LEAVE_REPLACE_INVALID', $message, ['replaces_leave_id' => [$message]]);

        if ($old === null) {
            throw new ApiException(404, 'LEAVE_NOT_FOUND', 'ไม่พบข้อมูลใบลาที่ต้องการดำเนินการ');
        }
        if (! in_array($old->period, ['am', 'pm'], true) || $period !== 'full') {
            throw $invalid('ยื่นแทนได้เฉพาะใบลาครึ่งวัน และใบใหม่ต้องเป็นเต็มวัน');
        }
        if (! in_array($old->status, LeaveRequest::REPLACEABLE_STATUSES, true)) {
            throw $invalid('ใบลาครึ่งวันนี้ไม่อยู่ในสถานะที่ยื่นแทนได้');
        }
        if ($old->start_date->lt($start) || $old->start_date->gt($end)) {
            throw $invalid('ใบเต็มวันต้องครอบคลุมวันที่ของใบลาครึ่งวันเดิม');
        }

        if ($old->status === LeaveRequest::APPROVED) {
            $quota = LeaveQuota::where('employee_id', $employee->id)->where('leave_type_id', $old->leave_type_id)
                ->where('year', $old->start_date->year)->lockForUpdate()->first();
            // คืนเฉพาะวันรับค่าจ้าง เพราะ used_days นับเฉพาะส่วนนี้
            $quota?->update(['used_days' => max(0, $quota->used_days - self::paidDaysOf($old))]);
        }
        $old->update(['status' => LeaveRequest::CANCELLED]);
        // ใบเดิมไม่มีผลแล้ว: วันที่ check in ไว้กลับไปนับตามกติกาจนกว่าใบใหม่จะอนุมัติ (ML3)
        AttendanceRecorder::refreshStatusesFor($old);

        return $old;
    }

    /** @return list<int> ทีมที่พนักงานสังกัดและทีมที่เป็น Lead */
    public static function teamIdsOf(Employee $employee): array
    {
        return Team::where('lead_employee_id', $employee->id)->pluck('id')
            ->push($employee->org?->team_id)->filter()->unique()->values()->all();
    }

    private static function ensureNoOwnOverlap(Employee $employee, CarbonInterface $start, CarbonInterface $end, string $period, ?array $window, ?SystemSetting $setting): void
    {
        $clash = LeaveRequest::where('employee_id', $employee->id)
            ->whereIn('status', LeaveRequest::ACTIVE_STATUSES)
            ->whereDate('start_date', '<=', $end->toDateString())->whereDate('end_date', '>=', $start->toDateString())
            ->get()
            ->contains(fn (LeaveRequest $l) => LeaveDays::overlaps($start, $end, $period, $l->start_date, $l->end_date, $l->period,
                $window, self::windowOf($l, $setting)));

        if ($clash) {
            throw new ApiException(422, 'LEAVE_DATE_INVALID', 'ท่านมีใบลาในช่วงวันที่นี้อยู่แล้ว');
        }
    }

    private static function ensureNoTeamOverlap(Employee $employee, CarbonInterface $start, CarbonInterface $end, string $period, ?array $window, ?SystemSetting $setting): void
    {
        $teamId = $employee->org?->team_id;
        if ($teamId === null) {
            return;
        }

        $clash = LeaveRequest::with('employee.profile', 'employee.user')
            ->where('employee_id', '!=', $employee->id)
            ->whereHas('employee.org', fn ($q) => $q->where('team_id', $teamId))
            ->whereHas('leaveType', fn ($q) => $q->where('team_overlap_ok', false))
            ->whereIn('status', LeaveRequest::ACTIVE_STATUSES)
            ->whereDate('start_date', '<=', $end->toDateString())->whereDate('end_date', '>=', $start->toDateString())
            ->get()
            // คนในทีมเดียวกันอยู่บริษัทเดียวกัน จึงใช้กติกาเวลาชุดเดียวกัน
            ->first(fn (LeaveRequest $l) => LeaveDays::overlaps($start, $end, $period, $l->start_date, $l->end_date, $l->period,
                $window, self::windowOf($l, $setting)));

        if ($clash !== null) {
            throw new ApiException(422, 'LEAVE_TEAM_OVERLAP', 'มีเพื่อนร่วมทีมลาในช่วงวันที่ดังกล่าวแล้ว และประเภทการลานี้ไม่อนุญาตให้ลาซ้อนในทีม');
        }
    }

    /**
     * แนบไฟล์ภายหลังได้ 1 ครั้ง (ครั้งละหลายไฟล์ได้) · เกณฑ์เดียวกับ can_attach ที่หน้าจอใช้ (LeaveRequest::canAttachFile)
     *
     * @param  list<UploadedFile>  $certificates
     */
    public static function attachCertificate(LeaveRequest $leave, array $certificates): void
    {
        AttachmentFiles::save(function () use ($leave) {
            // ล็อกใบลา เพื่อไม่ให้กดส่งซ้ำแล้วไฟล์ชุดหลังแทนชุดแรก
            $leave = LeaveRequest::lockForUpdate()->findOrFail($leave->id);
            if (! $leave->canAttachFile()) {
                throw new ApiException(409, 'LEAVE_CANNOT_ATTACH', match (true) {
                    ! in_array($leave->status, LeaveRequest::ACTIVE_STATUSES, true) => 'แนบไฟล์ไม่ได้ เพราะใบลานี้ถูกปฏิเสธหรือยกเลิกแล้ว',
                    $leave->attachments->isNotEmpty() => 'ใบลานี้มีไฟล์แนบอยู่แล้ว',
                    default => 'แนบไฟล์ได้เฉพาะใบลาที่ยังไม่ผ่านการอนุมัติขั้นแรก',
                });
            }
            $leave->update(['edited_at' => now()]);

            return $leave;
        }, $certificates, self::putCertificate(...));
    }

    /** @return array{file_url: string, original_name: string} */
    private static function putCertificate(LeaveRequest $leave, UploadedFile $file): array
    {
        return [
            'file_url' => AttachmentFiles::putEncrypted('leave-certificates/'.$leave->id, $file->get()),
            'original_name' => mb_substr($file->getClientOriginalName(), 0, 255),
        ];
    }

    public static function fmt(float $days): string
    {
        return rtrim(rtrim(number_format($days, 3, '.', ''), '0'), '.');
    }
}
