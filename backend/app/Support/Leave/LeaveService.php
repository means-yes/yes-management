<?php

namespace App\Support\Leave;

use App\Exceptions\ApiException;
use App\Models\Attachment;
use App\Models\Employee;
use App\Models\Holiday;
use App\Models\LeaveQuota;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Team;
use App\Support\LeaveQuota\QuotaManager;
use Carbon\CarbonInterface;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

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

        return Holiday::where('calendar_id', $calendarId)
            ->whereBetween('holiday_date', [$start->toDateString(), $end->toDateString()])
            ->pluck('holiday_date')
            ->mapWithKeys(fn ($date) => [Carbon::parse($date)->format('Y-m-d') => true])
            ->all();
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
        );
    }

    /**
     * @param  array{leave_type_id: int, period: string, start_date: string, end_date: string, reason: string, replaces_leave_id?: int|null, period_change_reason?: string|null}  $data
     */
    public static function submit(Employee $employee, array $data, ?UploadedFile $certificate): LeaveRequest
    {
        $type = LeaveType::findOrFail($data['leave_type_id']);
        $start = Carbon::parse($data['start_date'])->startOfDay();
        $end = $data['period'] === 'full' ? Carbon::parse($data['end_date'])->startOfDay() : $start->copy();
        $year = $start->year;

        // A12 (ตกลง 10 ธ.ค. 2569): ยื่นได้ทั้งปีปัจจุบันและปีหน้า · ใบหนึ่งต้องอยู่ในปีเดียว เพราะโควตาแยกรายปี
        if ($end->lt($start) || $end->year !== $year || ! in_array($year, [now()->year, now()->year + 1], true)) {
            throw new ApiException(422, 'LEAVE_DATE_INVALID', 'ช่วงวันที่ลาต้องอยู่ในปีปัจจุบันหรือปีหน้า ภายในปีเดียวกัน (ลาคร่อมสิ้นปีให้แยกเป็น 2 ใบ) และวันสิ้นสุดต้องไม่ก่อนวันเริ่ม');
        }

        $days = LeaveDays::count($start, $end, $data['period'], self::holidays($employee, $start, $end), $type->counts_holidays);
        if ($days <= 0) {
            throw new ApiException(422, 'LEAVE_DATE_INVALID', 'ช่วงวันที่ที่เลือกเป็นวันหยุดทั้งหมด จึงไม่ต้องยื่นใบลา');
        }

        // Q10: ลาติดกันถึงจำนวนวันที่กำหนดต้องแนบใบรับรองแพทย์
        if ($type->cert_required_days !== null && $days >= $type->cert_required_days && $certificate === null) {
            throw new ApiException(422, 'MEDICAL_CERT_REQUIRED', 'ประเภทการลาและจำนวนวันที่เลือกจำเป็นต้องแนบไฟล์ใบรับรองแพทย์', [
                'medical_cert' => ["ลาตั้งแต่ {$type->cert_required_days} วันขึ้นไปต้องแนบใบรับรองแพทย์"],
            ]);
        }

        $quotas = QuotaManager::forYear($employee, $year);

        return DB::transaction(function () use ($employee, $type, $data, $start, $end, $days, $year, $quotas, $certificate) {
            // ลาครึ่งวันกลับไม่ทัน: ยกเลิกใบครึ่งวันเดิมก่อนตรวจ เพื่อไม่ให้นับซ้อนและคืนโควตาถ้าอนุมัติแล้ว
            $replaced = isset($data['replaces_leave_id'])
                ? self::replaceHalfDay($employee, (int) $data['replaces_leave_id'], $data['period'], $start, $end)
                : null;

            // ล็อกแถวโควตา เพื่อไม่ให้ยื่นพร้อมกัน 2 ใบแล้วใช้เกินสิทธิ์
            $quota = LeaveQuota::whereKey($quotas->firstWhere('leave_type_id', $type->id)?->id)->lockForUpdate()->first();

            self::ensureNoOwnOverlap($employee, $start, $end, $data['period']);

            // Q8, Q12, Q13: คงเหลือหักใบลาที่ยังรออนุมัติของประเภทเดียวกันด้วย
            $reserved = LeaveRequest::with(['employee.employment', 'leaveType'])
                ->where('employee_id', $employee->id)->where('leave_type_id', $type->id)
                ->whereIn('status', [LeaveRequest::PENDING, LeaveRequest::NEED_REASON])
                ->whereYear('start_date', $year)->get()
                ->sum(fn (LeaveRequest $l) => self::daysOf($l));
            $available = ($quota?->remaining() ?? 0) - $reserved;
            if ($days > $available) {
                throw new ApiException(422, 'LEAVE_QUOTA_EXCEEDED', 'วันลาคงเหลือไม่เพียงพอสำหรับช่วงวันที่ที่ท่านเลือก', [
                    'start_date' => [sprintf('ลาได้อีก %s วัน แต่ช่วงที่เลือกใช้ %s วัน', self::fmt(max(0, $available)), self::fmt($days))],
                ]);
            }

            // Q9: คนในทีมเดียวกันลาซ้อนไม่ได้ ยกเว้นประเภทที่ team_overlap_ok (ลาป่วย ลาคลอด)
            if (! $type->team_overlap_ok) {
                self::ensureNoTeamOverlap($employee, $start, $end, $data['period']);
            }

            $leave = LeaveRequest::create([
                'employee_id' => $employee->id,
                'leave_type_id' => $type->id,
                'start_date' => $start->toDateString(),
                'end_date' => $end->toDateString(),
                'period' => $data['period'],
                'days' => $days,
                'original_period' => $replaced?->period,
                'period_change_reason' => $replaced !== null ? trim((string) ($data['period_change_reason'] ?? '')) : null,
                'reason' => trim($data['reason']),
                'status' => LeaveRequest::PENDING,
            ]);

            if ($certificate !== null) {
                self::storeCertificate($leave, $certificate);
            }

            return $leave;
        });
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
        ]);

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
        if ($old->period === 'full' || $period !== 'full') {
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
            $quota?->update(['used_days' => max(0, $quota->used_days - self::daysOf($old))]);
        }
        $old->update(['status' => LeaveRequest::CANCELLED]);

        return $old;
    }

    /** @return list<int> ทีมที่พนักงานสังกัดและทีมที่เป็น Lead */
    public static function teamIdsOf(Employee $employee): array
    {
        return Team::where('lead_employee_id', $employee->id)->pluck('id')
            ->push($employee->org?->team_id)->filter()->unique()->values()->all();
    }

    private static function ensureNoOwnOverlap(Employee $employee, CarbonInterface $start, CarbonInterface $end, string $period): void
    {
        $clash = LeaveRequest::where('employee_id', $employee->id)
            ->whereIn('status', LeaveRequest::ACTIVE_STATUSES)
            ->whereDate('start_date', '<=', $end->toDateString())->whereDate('end_date', '>=', $start->toDateString())
            ->get()
            ->contains(fn (LeaveRequest $l) => LeaveDays::overlaps($start, $end, $period, $l->start_date, $l->end_date, $l->period));

        if ($clash) {
            throw new ApiException(422, 'LEAVE_DATE_INVALID', 'ท่านมีใบลาในช่วงวันที่นี้อยู่แล้ว');
        }
    }

    private static function ensureNoTeamOverlap(Employee $employee, CarbonInterface $start, CarbonInterface $end, string $period): void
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
            ->first(fn (LeaveRequest $l) => LeaveDays::overlaps($start, $end, $period, $l->start_date, $l->end_date, $l->period));

        if ($clash !== null) {
            throw new ApiException(422, 'LEAVE_TEAM_OVERLAP', 'มีเพื่อนร่วมทีมลาในช่วงวันที่ดังกล่าวแล้ว และประเภทการลานี้ไม่อนุญาตให้ลาซ้อนในทีม');
        }
    }

    /** เก็บใน disk local (ไม่เปิดเป็น URL สาธารณะ) และเข้ารหัสเนื้อไฟล์ด้วย APP_KEY ตามข้อกำหนดข้อมูลส่วนบุคคล */
    private static function storeCertificate(LeaveRequest $leave, UploadedFile $file): void
    {
        $path = 'leave-certificates/'.$leave->id.'/'.Str::uuid().'.enc';
        Storage::disk('local')->put($path, Crypt::encrypt($file->get()));

        Attachment::create([
            'leave_request_id' => $leave->id,
            'file_url' => $path,
            'original_name' => mb_substr($file->getClientOriginalName(), 0, 255),
            'uploaded_at' => now(),
        ]);
    }

    private static function fmt(float $days): string
    {
        return rtrim(rtrim(number_format($days, 1, '.', ''), '0'), '.');
    }
}
