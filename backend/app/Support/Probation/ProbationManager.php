<?php

namespace App\Support\Probation;

use App\Events\ProbationPassed;
use App\Exceptions\ApiException;
use App\Models\Employee;
use App\Models\EmployeeProfile;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\Probation;
use App\Models\SystemSetting;
use App\Models\User;
use App\Support\AuditTrail;
use Illuminate\Support\Facades\DB;

/**
 * เริ่มรอบทดลองงานและบันทึกผล (Feature 8)
 * จำนวนวันและวันแจ้งเตือนอ่านจาก SYSTEM_SETTING ทุกครั้งที่สร้างรอบ (CLAUDE.md ห้าม hard-code)
 */
final class ProbationManager
{
    /** ประเภทพนักงานหลังผ่านทดลองงาน (รหัสใน EmployeeOptions::EMPLOYEE_TYPES) */
    private const PERMANENT = 'permanent';

    /**
     * เริ่มทดลองงานของรอบการจ้าง เมื่อประเภทพนักงานเป็น "พนักงานทดลองงาน"
     * คนไทยเริ่มรอบ 119 วัน คนต่างชาติเริ่มช่วงทดลอง 15 วันก่อน · เรียกซ้ำได้โดยไม่สร้างแถวซ้ำ
     * ต้องเรียกภายใน transaction ของการบันทึกพนักงาน
     */
    public static function startFor(Employee $employee, EmploymentPeriod $period, ?User $actor): ?Probation
    {
        // อ่านจากฐานข้อมูลตรง เพราะ relation ที่โหลดไว้อาจเป็นค่าก่อนบันทึกในรอบเดียวกัน
        if (Employment::where('employee_id', $employee->id)->value('employee_type') !== Employment::PROBATIONARY) {
            return null;
        }
        if (Probation::where('period_id', $period->id)->exists()) {
            return null;
        }

        $foreign = EmployeeProfile::where('employee_id', $employee->id)->value('nationality_type') === EmployeeProfile::FOREIGN;
        $stage = $foreign ? Probation::STAGE_PRE : Probation::STAGE_MAIN;

        return self::open($employee, $period, $stage, $period->start_date->format('Y-m-d'), $actor);
    }

    /**
     * บันทึกผลผ่านหรือไม่ผ่าน · ไม่มีการขยายเวลาทดลองงาน
     * ผ่านช่วง 15 วัน → เริ่มรอบ 119 วันวันถัดไป (test-plan P3) · ผ่านรอบ 119 วัน → เปลี่ยนประเภทพนักงานเป็นพนักงานประจำ
     * ให้ทุกหน้าตรงกัน (ตกลง 9 ธ.ค.) และส่ง ProbationPassed ให้ Feature 6 สร้างโควตาวันลา (test-plan P5)
     * ไม่ผ่าน → บันทึกผลเท่านั้น การสิ้นสุดการจ้างให้ HR บันทึกลาออกด้วยเหตุผล probation_failed
     */
    public static function recordResult(Probation $probation, string $status, ?string $result, User $actor): Probation
    {
        $employee = $probation->employee;
        if ($probation->status !== Probation::STATUS_IN) {
            throw new ApiException(409, 'PROBATION_ALREADY_DECIDED', 'รอบทดลองงานนี้บันทึกผลไปแล้ว');
        }
        if ($employee->status !== Employee::STATUS_ACTIVE || $probation->period->end_date !== null) {
            throw new ApiException(409, 'PROBATION_PERIOD_CLOSED', 'รอบการจ้างนี้สิ้นสุดแล้ว จึงบันทึกผลทดลองงานไม่ได้');
        }

        return DB::transaction(function () use ($probation, $employee, $status, $result, $actor) {
            $probation->update(['status' => $status, 'result' => $result]);
            $companyId = $probation->period->company_id;

            AuditTrail::record($actor, AuditTrail::UPDATE, 'PROBATION', $probation->id,
                ['employee_code' => $employee->employee_code, 'stage' => $probation->stage, 'status' => Probation::STATUS_IN],
                ['employee_code' => $employee->employee_code, 'stage' => $probation->stage, 'status' => $status],
                $companyId, $result);

            if ($status === Probation::STATUS_PASSED && $probation->stage === Probation::STAGE_PRE) {
                self::open($employee, $probation->period, Probation::STAGE_MAIN,
                    ProbationSchedule::nextStageStart($probation->end_date->format('Y-m-d')), $actor);
            }

            if ($status === Probation::STATUS_PASSED && $probation->stage === Probation::STAGE_MAIN) {
                $employment = $employee->employment;
                AuditTrail::record($actor, AuditTrail::UPDATE, 'EMPLOYMENT', $employment->id,
                    ['employee_type' => $employment->employee_type], ['employee_type' => self::PERMANENT], $companyId, 'ผ่านทดลองงาน');
                $employment->update(['employee_type' => self::PERMANENT]);
                DB::afterCommit(fn () => ProbationPassed::dispatch($probation->fresh()));
            }

            return $probation;
        });
    }

    /**
     * ตรวจการเปลี่ยนประเภทพนักงานก่อนบันทึก เพื่อไม่ให้หน้าพนักงานขัดกับหน้าทดลองงาน (ตกลง 9 ธ.ค.)
     * 1. ผ่านรอบ 119 วันแล้ว ห้ามเปลี่ยนกลับเป็นพนักงานทดลองงาน (กันฟอร์มที่เปิดค้างเขียนทับค่าใหม่)
     * 2. ชาวต่างชาติที่ยังอยู่ช่วงแรก 15 วัน ห้ามเปลี่ยนเป็นประเภทอื่น ต้องผ่านรอบ 119 วันก่อน
     */
    public static function guardTypeChange(Employee $employee, EmploymentPeriod $period, string $newType): void
    {
        $current = Employment::where('employee_id', $employee->id)->value('employee_type');
        if ($current === $newType) {
            return;
        }

        if ($newType === Employment::PROBATIONARY && Probation::where('period_id', $period->id)
            ->where('stage', Probation::STAGE_MAIN)->where('status', Probation::STATUS_PASSED)->exists()) {
            throw self::typeError('พนักงานผ่านทดลองงานแล้ว ไม่สามารถเปลี่ยนกลับเป็นพนักงานทดลองงานได้');
        }

        if ($current === Employment::PROBATIONARY && Probation::where('period_id', $period->id)
            ->where('stage', Probation::STAGE_PRE)->where('status', Probation::STATUS_IN)->exists()) {
            throw self::typeError('พนักงานยังอยู่ในช่วงทดลองงานแรกของชาวต่างชาติ ต้องผ่านรอบทดลองงานหลักก่อนจึงเปลี่ยนประเภทได้');
        }
    }

    private static function typeError(string $message): ApiException
    {
        return new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
            ['employment.employee_type' => [$message]]);
    }

    /**
     * HR เปลี่ยนประเภทพนักงานจาก "พนักงานทดลองงาน" เป็นประเภทอื่นที่หน้าพนักงาน (ขั้นตอนรับผ่านทดลองงานแบบ manual ตกลง 9 ธ.ค.)
     * รอบที่ยังไม่บันทึกผลของรอบการจ้างปัจจุบันถือว่าผ่าน เพื่อให้หน้าทดลองงานตรงกับหน้าพนักงาน
     * ไม่เริ่มรอบ 119 วันต่อ เพราะพนักงานไม่ได้อยู่ในช่วงทดลองงานแล้ว · ส่ง ProbationPassed ให้ Feature 6 สร้างโควตา
     * ต้องเรียกภายใน transaction ของการบันทึกพนักงาน
     */
    public static function closeIfNoLongerProbationary(Employee $employee, EmploymentPeriod $period, ?User $actor): void
    {
        $type = Employment::where('employee_id', $employee->id)->value('employee_type');
        if ($type === Employment::PROBATIONARY) {
            return;
        }

        $open = Probation::where('period_id', $period->id)->where('status', Probation::STATUS_IN)->get();
        foreach ($open as $probation) {
            $result = 'ผ่าน (เปลี่ยนประเภทพนักงานที่หน้าพนักงาน)';
            $probation->update(['status' => Probation::STATUS_PASSED, 'result' => $result]);
            AuditTrail::record($actor, AuditTrail::UPDATE, 'PROBATION', $probation->id,
                ['employee_code' => $employee->employee_code, 'stage' => $probation->stage, 'status' => Probation::STATUS_IN],
                ['employee_code' => $employee->employee_code, 'stage' => $probation->stage, 'status' => Probation::STATUS_PASSED, 'employee_type' => $type],
                $period->company_id, $result);
        }

        if ($open->isNotEmpty()) {
            $last = $open->last();
            DB::afterCommit(fn () => ProbationPassed::dispatch($last->fresh()));
        }
    }

    /**
     * แก้วันเริ่มงานของรอบปัจจุบัน: คำนวณวันครบของช่วงแรกใหม่ เฉพาะเมื่อยังไม่บันทึกผล
     * ใช้จำนวนวันเดิมของแถว (days) เพราะรอบเริ่มไปแล้ว · ถ้าวันแจ้งเตือนเปลี่ยน ให้แจ้งเตือนได้อีกครั้ง
     */
    public static function reschedule(EmploymentPeriod $period, ?User $actor): void
    {
        $stages = Probation::where('period_id', $period->id)->get();
        $first = $stages->first();
        $start = $period->start_date->format('Y-m-d');
        if ($stages->count() !== 1 || $first->status !== Probation::STATUS_IN || $first->start_date->format('Y-m-d') === $start) {
            return;
        }

        $alertDays = $first->end_date->diffInDays($first->alert_date, true);
        $old = ['start_date' => $first->start_date->format('Y-m-d'), 'end_date' => $first->end_date->format('Y-m-d')];
        $first->update(['start_date' => $start, 'alerted_at' => null, ...ProbationSchedule::compute($start, $first->days, (int) $alertDays)]);

        AuditTrail::record($actor, AuditTrail::UPDATE, 'PROBATION', $first->id, $old,
            ['start_date' => $start, 'end_date' => $first->end_date->format('Y-m-d')], $period->company_id, 'แก้วันเริ่มงาน');
    }

    private static function open(Employee $employee, EmploymentPeriod $period, string $stage, string $startDate, ?User $actor): Probation
    {
        [$days, $alertDays] = self::rules($period->company_id, $stage);
        $probation = Probation::create([
            'employee_id' => $employee->id,
            'period_id' => $period->id,
            'stage' => $stage,
            'status' => Probation::STATUS_IN,
            'days' => $days,
            'start_date' => $startDate,
            ...ProbationSchedule::compute($startDate, $days, $alertDays),
        ]);

        AuditTrail::record($actor, AuditTrail::CREATE, 'PROBATION', $probation->id, null, [
            'employee_code' => $employee->employee_code, 'stage' => $stage, 'days' => $days,
            'start_date' => $startDate, 'end_date' => $probation->end_date->format('Y-m-d'),
        ], $period->company_id);

        return $probation;
    }

    /** @return array{0: int, 1: int} [จำนวนวัน, วันแจ้งเตือนล่วงหน้า] */
    private static function rules(int $companyId, string $stage): array
    {
        $setting = SystemSetting::forCompany($companyId);
        [$daysField, $alertField] = $stage === Probation::STAGE_PRE
            ? ['pre_probation_days', 'pre_probation_alert_days']
            : ['probation_days', 'probation_alert_days'];

        if ($setting?->{$daysField} === null || $setting->{$alertField} === null) {
            throw new ApiException(409, 'PROBATION_RULES_MISSING',
                'บริษัทนี้ยังไม่ได้ตั้งจำนวนวันทดลองงาน กรุณาให้ Super admin ตั้งค่าในหน้าตั้งค่าระบบก่อน');
        }

        return [$setting->{$daysField}, $setting->{$alertField}];
    }
}
