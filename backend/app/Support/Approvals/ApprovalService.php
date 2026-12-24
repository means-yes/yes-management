<?php

namespace App\Support\Approvals;

use App\Exceptions\ApiException;
use App\Models\ApprovalLog;
use App\Models\Attendance;
use App\Models\LeaveQuota;
use App\Models\LeaveRequest;
use App\Models\SystemSetting;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Support\Attendance\AttendanceRecorder;
use App\Support\Leave\LeaveService;
use App\Support\LeaveQuota\QuotaManager;
use App\Support\Notifications\RequestAlerts;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * อนุมัติ ปฏิเสธ และขอเหตุผลเพิ่ม (Feature 7) · ทุกการดำเนินการบันทึกลง APPROVAL_LOG (test-plan A3)
 * ใบลาทั่วไปอนุมัติได้เฉพาะ Super admin (ตรวจที่ route · test-plan A1) และห้ามตัดสินคำขอของตนเอง
 * คำขอหลายขั้นตรวจผู้อนุมัติของขั้นที่นี่ ไม่พึ่ง route อย่างเดียว: ใบลาของ Intern Lead → HR (InternLeaveFlow)
 * และคำขอแก้เวลา Lead → HR / Admin → Super admin (TimeCorrectionFlow)
 */
class ApprovalService
{
    /** กำหนดอนุมัติ = วันสิ้นเดือนของคำขอ ลบ approval_deadline_days ของบริษัท (อ่านจาก SYSTEM_SETTING ทุกครั้ง) */
    public static function deadline(CarbonInterface $requestDate, ?int $companyId): ?string
    {
        $days = $companyId !== null ? SystemSetting::forCompany($companyId)?->approval_deadline_days : null;

        return $days === null ? null : Carbon::parse($requestDate)->endOfMonth()->subDays($days)->toDateString();
    }

    public static function decideLeave(LeaveRequest $leave, string $action, ?string $comment, User $actor): LeaveRequest
    {
        return DB::transaction(function () use ($leave, $action, $comment, $actor) {
            $leave = LeaveRequest::with(['employee.employment', 'employee.currentPeriod', 'employee.org', 'leaveType'])->lockForUpdate()->findOrFail($leave->id);
            self::ensureNotSelf($leave->employee_id, $actor);

            $allowed = $action === ApprovalLog::REJECT ? [LeaveRequest::PENDING, LeaveRequest::NEED_REASON] : [LeaveRequest::PENDING];
            if (! in_array($leave->status, $allowed, true)) {
                throw new ApiException(409, 'REQUEST_ALREADY_DECIDED', 'คำขอนี้ไม่อยู่ในสถานะที่ดำเนินการได้แล้ว');
            }

            // ใบลาของ Intern (21 ธ.ค. 2569): ตัดสินได้เฉพาะผู้อนุมัติของขั้นปัจจุบัน · อนุมัติขั้น Lead = ส่งต่อขั้น HR โดยยังไม่หักโควตา
            $step = InternLeaveFlow::currentStep($leave);
            if ($step !== null) {
                if (! InternLeaveFlow::canDecide($leave, $actor)) {
                    throw new ApiException(403, 'NOT_CURRENT_APPROVER', $step === LeaveRequest::STEP_LEAD
                        ? 'ใบลานี้รอหัวหน้าทีมของนักศึกษาฝึกงานอนุมัติก่อน ท่านจึงยังดำเนินการไม่ได้'
                        : 'ใบลานี้รอฝ่ายบุคคลของบริษัทอนุมัติ ท่านจึงดำเนินการไม่ได้');
                }
                if ($step !== $leave->approval_step) {
                    $leave->update(['approval_step' => $step]);
                }
                if ($step === LeaveRequest::STEP_LEAD && $action === ApprovalLog::APPROVE) {
                    $leave->update(['approval_step' => LeaveRequest::STEP_HR, 'lead_approver_id' => $actor->id, 'lead_approved_at' => now()]);
                    self::log($actor, ApprovalLog::TYPE_LEAVE, $leave->id, $action, $comment);

                    return $leave;
                }
            }

            match ($action) {
                ApprovalLog::APPROVE => self::approveLeave($leave, $actor),
                ApprovalLog::REJECT => $leave->update(['status' => LeaveRequest::REJECTED, 'approver_id' => $actor->id]),
                ApprovalLog::ASK_REASON => self::askReason($leave),
            };

            self::log($actor, ApprovalLog::TYPE_LEAVE, $leave->id, $action, $comment);

            return $leave;
        });
    }

    public static function decideCorrection(TimeCorrection $correction, string $action, ?string $comment, User $actor): TimeCorrection
    {
        return DB::transaction(function () use ($correction, $action, $comment, $actor) {
            $correction = TimeCorrection::with('attendance.employee')->lockForUpdate()->findOrFail($correction->id);
            self::ensureNotSelf($correction->attendance->employee_id, $actor);

            $allowed = $action === ApprovalLog::REJECT ? TimeCorrection::OPEN_STATUSES : [TimeCorrection::PENDING];
            if (! in_array($correction->status, $allowed, true)) {
                throw new ApiException(409, 'REQUEST_ALREADY_DECIDED', 'คำขอนี้ไม่อยู่ในสถานะที่ดำเนินการได้แล้ว');
            }

            // 3 ขั้น Lead → HR / Admin → Super admin (24 ธ.ค. 2569): ตัดสินได้เฉพาะผู้อนุมัติของขั้นปัจจุบัน
            $step = TimeCorrectionFlow::currentStep($correction);
            if (! TimeCorrectionFlow::canDecide($correction, $actor)) {
                throw new ApiException(403, 'NOT_CURRENT_APPROVER', match ($step) {
                    TimeCorrection::STEP_LEAD => 'คำขอนี้รอหัวหน้าทีมของพนักงานอนุมัติก่อน ท่านจึงยังดำเนินการไม่ได้',
                    TimeCorrection::STEP_HR => 'คำขอนี้รอฝ่ายบุคคลของบริษัทอนุมัติ ท่านจึงดำเนินการไม่ได้',
                    default => 'คำขอนี้รอประธานเจ้าหน้าที่บริหารอนุมัติ ท่านจึงดำเนินการไม่ได้',
                });
            }
            $correction->fill(['approval_step' => $step]);

            match ($action) {
                ApprovalLog::APPROVE => self::approveCorrection($correction, $step, $actor),
                ApprovalLog::REJECT => $correction->update(['status' => TimeCorrection::REJECTED, 'approver_id' => $actor->id]),
                ApprovalLog::ASK_REASON => self::askReason($correction),
            };

            self::log($actor, ApprovalLog::TYPE_TIME_CORRECTION, $correction->id, $action, $comment);

            return $correction;
        });
    }

    /** อนุมัติขั้น 1 และ 2 = ส่งต่อขั้นถัดไปที่มีผู้อนุมัติ โดยยังไม่เปลี่ยนเวลา · ขั้น Super admin จึงใช้เวลาที่ขอแก้กับ ATTENDANCE */
    private static function approveCorrection(TimeCorrection $correction, string $step, User $actor): void
    {
        if ($step === TimeCorrection::STEP_SA) {
            self::applyCorrection($correction);
            $correction->update(['status' => TimeCorrection::APPROVED, 'approver_id' => $actor->id]);

            return;
        }

        $next = $step === TimeCorrection::STEP_LEAD ? TimeCorrection::STEP_HR : TimeCorrection::STEP_SA;
        $correction->update([
            'approval_step' => TimeCorrectionFlow::resolve($next, $correction->attendance->employee),
            "{$step}_approver_id" => $actor->id,
            "{$step}_approved_at" => now(),
        ]);
    }

    /** อนุมัติแล้วหักโควตาของปีที่เริ่มลา · ตรวจคงเหลืออีกครั้ง เพราะ HR อาจปรับยอดหลังยื่น */
    private static function approveLeave(LeaveRequest $leave, User $actor): void
    {
        $days = LeaveService::daysOf($leave);
        $year = $leave->start_date->year;
        $quotaId = QuotaManager::forYear($leave->employee, $year)->firstWhere('leave_type_id', $leave->leave_type_id)?->id;
        $quota = LeaveQuota::whereKey($quotaId)->lockForUpdate()->first();

        if ($quota === null) {
            throw new ApiException(409, 'LEAVE_QUOTA_EXCEEDED', 'วันลาคงเหลือของพนักงานไม่เพียงพอสำหรับใบลานี้แล้ว');
        }

        // แยกวันรับค่าจ้างจากคงเหลือ ณ ตอนอนุมัติ ส่วนที่เกินเป็นไม่รับค่าจ้าง ได้ไม่เกินวันลาสูงสุดต่อปี (ทีมตกลง 11 ธ.ค. 2569)
        $paid = round(min($days, max(0.0, $quota->remaining())), 3);
        $unpaid = round($days - $paid, 3);
        if ($unpaid > 0) {
            $cap = LeaveService::yearCap($leave->leaveType, $quota);
            $approved = LeaveRequest::with(['employee.employment', 'leaveType'])
                ->where('employee_id', $leave->employee_id)->where('leave_type_id', $leave->leave_type_id)
                ->where('status', LeaveRequest::APPROVED)->whereYear('start_date', $year)->get()
                ->sum(fn (LeaveRequest $l) => LeaveService::daysOf($l));
            if (! LeaveService::allowsUnpaid($leave->leaveType) || ($cap !== null && $approved + $days > $cap + 0.0001)) {
                throw new ApiException(409, 'LEAVE_QUOTA_EXCEEDED', 'วันลาคงเหลือของพนักงานไม่เพียงพอสำหรับใบลานี้แล้ว');
            }
        }

        $quota->update(['used_days' => $quota->used_days + $paid]);
        $leave->update(['status' => LeaveRequest::APPROVED, 'approver_id' => $actor->id, 'paid_days' => $paid, 'unpaid_days' => $unpaid]);
        // วันที่ check in ไว้ก่อนใบลาอนุมัติเปลี่ยนจากขาดครึ่งเช้าเป็นลาครึ่งเช้า (24 ธ.ค. 2569 · ML3)
        AttendanceRecorder::refreshStatusesFor($leave);
    }

    /** ขอเหตุผลเพิ่มได้เมื่อพนักงานยังมีสิทธิ์แก้เหตุผล มิฉะนั้นพนักงานจะแก้ไม่ได้และคำขอค้าง */
    private static function askReason(LeaveRequest|TimeCorrection $request): void
    {
        if ($request->reason_edit_count >= LeaveRequest::REASON_EDIT_LIMIT) {
            throw new ApiException(409, 'REASON_EDIT_LIMIT_REACHED', 'พนักงานแก้เหตุผลครบจำนวนครั้งแล้ว กรุณาอนุมัติหรือปฏิเสธ');
        }
        $request->update(['status' => $request::NEED_REASON]);
    }

    /** ใช้เวลาที่ขอแก้กับ ATTENDANCE และคำนวณสถานะสายใหม่จากกติกาปัจจุบัน */
    private static function applyCorrection(TimeCorrection $correction): void
    {
        /** @var Attendance $attendance */
        $attendance = Attendance::with('employee.org', 'employee.employment')->lockForUpdate()->findOrFail($correction->attendance_id);
        $values = [];

        if ($correction->new_check_in !== null) {
            ['setting' => $setting] = AttendanceRecorder::rulesFor($attendance->employee);
            $values['check_in'] = $correction->new_check_in;
            $values['status'] = AttendanceRecorder::statusFor($attendance->employee, $correction->new_check_in, $setting);
        }
        if ($correction->new_check_out !== null) {
            $values['check_out'] = $correction->new_check_out;
        }

        $attendance->update($values);
    }

    private static function ensureNotSelf(int $employeeId, User $actor): void
    {
        if ($employeeId === $actor->employee_id) {
            throw new ApiException(403, 'CANNOT_DECIDE_SELF', 'ไม่สามารถอนุมัติหรือปฏิเสธคำขอของตนเองได้');
        }
    }

    private static function log(User $actor, string $type, int $id, string $action, ?string $comment): void
    {
        ApprovalLog::create([
            'actor_id' => $actor->id,
            'request_type' => $type,
            'request_id' => $id,
            'action' => $action,
            'comment' => $comment !== null && trim($comment) !== '' ? trim($comment) : null,
            'acted_at' => now(),
        ]);
        RequestAlerts::decided($type, $id, $action);
    }
}
