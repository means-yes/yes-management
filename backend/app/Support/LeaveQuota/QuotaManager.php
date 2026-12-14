<?php

namespace App\Support\LeaveQuota;

use App\Exceptions\ApiException;
use App\Models\Employee;
use App\Models\LeaveQuota;
use App\Models\LeaveType;
use App\Models\Probation;
use App\Models\User;
use App\Support\AuditTrail;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * สร้างและอ่านโควตาวันลารายปี (Feature 6)
 * โควตาของปีหนึ่งสร้างเมื่อมีการอ่านครั้งแรก ปีใหม่จึงเริ่มยอดใหม่เองหลัง 31 ธ.ค. 23:59:59 (Q4) โดยไม่ต้องมีคำสั่งรายปี
 * แถว auto ของปีปัจจุบันคำนวณใหม่ทุกครั้งที่อ่าน เพื่อให้ผลของการผ่านทดลองงาน ครบ 1 ปี และค่าที่แก้ใน LEAVE_TYPE มีผลทันที
 * ยังไม่ยกพักร้อนข้ามปี (carried_days = 0) เพราะวันหมดอายุยังรอทีมตัดสินใจ (er-diagram.md หัวข้อ ก. และ ง.)
 */
class QuotaManager
{
    /**
     * @return list<int> ปีที่ดูโควตาได้ ตั้งแต่ปีที่เริ่มรอบการจ้างปัจจุบันถึงปีหน้า
     *                   ปีหน้าเปิดเพื่อให้ยื่นลาล่วงหน้าได้ (er-diagram.md A12 · ตกลง 10 ธ.ค. 2569)
     */
    public static function availableYears(Employee $employee): array
    {
        $current = now()->year;
        $last = $current + 1;
        $start = $employee->currentPeriod?->start_date?->year ?? $current;
        $stored = LeaveQuota::where('employee_id', $employee->id)->pluck('year')->all();

        // ปีปัจจุบันอยู่ในรายการเสมอ แม้วันเริ่มงานจะอยู่ปีหน้า (เช่น listener หลังผ่านทดลองงานอ่านโควตาปีปัจจุบัน)
        $years = array_unique([...range(min($start, $current), $last), ...$stored]);
        rsort($years);

        return array_values(array_filter($years, fn (int $y) => $y <= $last));
    }

    /** @return Collection<int, LeaveQuota> */
    public static function forYear(Employee $employee, int $year): Collection
    {
        if (! in_array($year, self::availableYears($employee), true)) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', [
                'year' => ['ปีที่เลือกยังไม่มีโควตาวันลา'],
            ]);
        }

        // ปีปัจจุบันตัดสินจากวันนี้ · ปีก่อนจาก 31 ธ.ค. ของปีนั้น · ปีหน้าจาก 1 ม.ค. ของปีนั้น (ใช้สถานะทดลองงานปัจจุบัน)
        $isCurrent = $year === now()->year;
        $isFuture = $year > now()->year;
        $asOf = match (true) {
            $isCurrent => now(),
            $isFuture => Carbon::create($year, 1, 1),
            default => Carbon::create($year, 12, 31, 23, 59, 59),
        };
        $inProbation = self::inProbation($employee, $asOf, $isCurrent || $isFuture);
        // แถว auto ของปีปัจจุบันและปีหน้าคำนวณใหม่ทุกครั้ง เพราะสถานะทดลองงานและค่าใน LEAVE_TYPE อาจเปลี่ยนก่อนถึงปี
        $refresh = $isCurrent || $isFuture;
        $periodStart = $employee->currentPeriod?->start_date;
        $existing = LeaveQuota::where('employee_id', $employee->id)->where('year', $year)->get()->keyBy('leave_type_id');

        DB::transaction(function () use ($employee, $year, $refresh, $asOf, $inProbation, $periodStart, $existing) {
            foreach (LeaveType::orderBy('id')->get() as $type) {
                $entitled = QuotaRule::entitled(
                    $type->default_days,
                    $type->probation_exempt,
                    $type->name === QuotaRule::VACATION_NAME,
                    $inProbation,
                    $periodStart,
                    $asOf,
                );

                $quota = $existing->get($type->id);
                if ($quota === null) {
                    LeaveQuota::firstOrCreate(
                        ['employee_id' => $employee->id, 'leave_type_id' => $type->id, 'year' => $year],
                        ['entitled_days' => $entitled, 'source' => LeaveQuota::AUTO],
                    );
                } elseif ($refresh && $quota->source === LeaveQuota::AUTO && $quota->entitled_days !== $entitled) {
                    $quota->update(['entitled_days' => $entitled]);
                }
            }
        });

        return LeaveQuota::with('leaveType')->where('employee_id', $employee->id)->where('year', $year)->orderBy('leave_type_id')->get();
    }

    /** ทดลองงานอยู่ ณ วันที่ใช้ตัดสิน · ปีปัจจุบันดูสถานะจริง ปีก่อนดูว่า 31 ธ.ค. ยังอยู่ในช่วงทดลองงานหรือไม่ */
    public static function inProbation(Employee $employee, CarbonInterface $asOf, bool $isCurrent = true): bool
    {
        $query = Probation::where('employee_id', $employee->id);
        if ($isCurrent) {
            return $query->where('status', Probation::STATUS_IN)->exists();
        }

        return $query->whereDate('start_date', '<=', $asOf->toDateString())->whereDate('end_date', '>=', $asOf->toDateString())->exists();
    }

    /**
     * HR ปรับยอดสิทธิ์ทั้งปี (entitled_days) · mode = set (ตั้งค่าใหม่) หรือ delta (บวก/ลบ) · ต้องเป็นทวีคูณของ 0.5 วัน
     * ยอดสิทธิ์และคงเหลือต้องไม่ติดลบ แถวที่ปรับแล้วเป็น manual และระบบไม่คำนวณทับอีก
     */
    public static function adjust(LeaveQuota $quota, string $mode, float $value, string $reason, User $actor): LeaveQuota
    {
        $next = $mode === 'set' ? $value : $quota->entitled_days + $value;

        if ($next < 0 || $next + $quota->carried_days - $quota->used_days < 0) {
            throw new ApiException(422, 'QUOTA_NEGATIVE_NOT_ALLOWED', 'ไม่สามารถปรับยอดให้วันลาคงเหลือน้อยกว่า 0 วันได้');
        }

        $old = $quota->only(['entitled_days', 'source']);
        $quota->update(['entitled_days' => $next, 'source' => LeaveQuota::MANUAL]);

        AuditTrail::record($actor, AuditTrail::UPDATE, 'LEAVE_QUOTA', $quota->id, $old,
            $quota->only(['entitled_days', 'source']), $quota->employee?->org?->company_id, $reason);

        return $quota;
    }
}
