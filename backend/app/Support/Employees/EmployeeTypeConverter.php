<?php

namespace App\Support\Employees;

use App\Exceptions\ApiException;
use App\Models\Employee;
use App\Models\Employment;
use App\Models\LeaveRequest;
use App\Models\Probation;
use App\Models\Role;
use App\Models\SystemSetting;
use App\Models\Team;
use App\Models\User;
use App\Support\AuditTrail;
use App\Support\Probation\ProbationManager;
use Illuminate\Support\Facades\DB;

/**
 * แปลงพนักงานเดิมเป็นนักศึกษาฝึกงาน และแปลงกลับเป็นพนักงานประจำ (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN11–IN18)
 *
 * ทำนอกฟอร์มแก้ไขปกติ เพราะต้องเปลี่ยน role ของบัญชีพร้อมประเภทพนักงาน (Employee ↔ Intern) และคำนวณวันฝึกงานใหม่
 * หน้าบัญชีผู้ใช้ยังเปลี่ยน role เข้าหรือออกจาก Intern ไม่ได้ (IN1) · การแปลงจึงเป็นทางเดียวที่เปลี่ยนได้ และบันทึกใน Audit Log ทุกครั้ง
 *
 * เงื่อนไขร่วม: พนักงานที่ยังทำงานอยู่ · บัญชี (ถ้ามี) เป็น role Employee หรือ Intern เท่านั้น · ไม่มีใบลาที่รออนุมัติ
 * เพราะใบลาค้างอยู่ใช้เส้นทางอนุมัติของ role เดิม (SA ขั้นเดียว หรือ Lead → HR สำหรับ Intern) ซึ่งจะไม่ตรงกับ role ใหม่
 */
final class EmployeeTypeConverter
{
    public const TO_INTERN = 'intern';

    public const TO_REGULAR = 'regular';

    /**
     * วันเริ่มรอบทดลองงานของรอบการจ้างนี้ (รอบแรกสุด · คนต่างชาติ = ช่วง 15 วัน) เฉพาะพนักงานที่ยังเป็นทดลองงาน
     * ใช้เป็นวันเริ่มฝึกงานเมื่อแปลงเป็นนักศึกษาฝึกงาน เพื่อนับเวลาที่ทดลองงานไปแล้วต่อ (ผู้ใช้สั่ง 22 ธ.ค. 2569 · IN31)
     */
    public static function probationStart(Employee $employee, int $periodId): ?string
    {
        if (Employment::where('employee_id', $employee->id)->value('employee_type') !== Employment::PROBATIONARY) {
            return null;
        }
        $start = Probation::where('period_id', $periodId)->min('start_date');

        return $start !== null ? substr((string) $start, 0, 10) : null;
    }

    /**
     * @param  array{to: string, internship_start_date?: ?string, internship_end_mode?: ?string, internship_end_date?: ?string, employment_type?: ?string, employee_type?: ?string, reason?: ?string}  $data
     */
    public static function convert(Employee $employee, array $data, User $actor): void
    {
        $employee->loadMissing(['user.role', 'employment', 'org', 'currentPeriod']);
        $period = $employee->currentPeriod;
        if ($employee->status !== Employee::STATUS_ACTIVE || $period === null || $employee->employment === null || $employee->org === null) {
            throw new ApiException(409, 'EMPLOYEE_RESIGNED', 'แปลงประเภทพนักงานที่ลาออกแล้วหรือยังไม่มีข้อมูลการจ้างไม่ได้');
        }

        $toIntern = $data['to'] === self::TO_INTERN;
        // ยึด role ของบัญชี (Employee::isIntern) เกณฑ์เดียวกับปุ่มในหน้ารายละเอียด (is_intern) · test-plan IN25
        // แถวเก่าที่ employee_type = intern แต่บัญชีเป็น Employee จึงแปลงเป็นนักศึกษาฝึกงานได้ ระบบตั้ง role และวันฝึกงานให้ตรงกัน
        $isIntern = $employee->isIntern();
        if ($toIntern && $isIntern) {
            throw new ApiException(422, 'CONVERT_ALREADY_INTERN', 'พนักงานคนนี้เป็นนักศึกษาฝึกงานอยู่แล้ว');
        }
        if (! $toIntern && ! $isIntern) {
            throw new ApiException(422, 'CONVERT_NOT_INTERN', 'พนักงานคนนี้ไม่ใช่นักศึกษาฝึกงาน จึงแปลงกลับเป็นพนักงานประจำไม่ได้');
        }

        $oldRole = $employee->user?->roleCode();
        $expectedRole = $toIntern ? Role::EMPLOYEE : Role::INTERN;
        if ($oldRole !== null && $oldRole !== $expectedRole) {
            throw new ApiException(422, 'CONVERT_ROLE_NOT_ALLOWED', $toIntern
                ? 'แปลงเป็นนักศึกษาฝึกงานได้เฉพาะพนักงานที่บัญชีเป็น Employee (หัวหน้าทีมและผู้ดูแลต้องเปลี่ยน role เป็น Employee ก่อน)'
                : 'แปลงกลับเป็นพนักงานประจำได้เฉพาะนักศึกษาฝึกงานที่บัญชีเป็น Intern');
        }
        if ($toIntern && Team::where('lead_employee_id', $employee->id)->exists()) {
            throw new ApiException(422, 'CONVERT_TEAM_LEAD', 'พนักงานคนนี้เป็นหัวหน้าทีมอยู่ กรุณาเปลี่ยนหัวหน้าทีมก่อนแปลงเป็นนักศึกษาฝึกงาน');
        }
        if (LeaveRequest::where('employee_id', $employee->id)->whereIn('status', [LeaveRequest::PENDING, LeaveRequest::NEED_REASON])->exists()) {
            throw new ApiException(409, 'CONVERT_PENDING_LEAVE', 'ยังมีใบลาที่รออนุมัติ กรุณาให้อนุมัติหรือปฏิเสธใบลาก่อนแปลงประเภทพนักงาน');
        }

        $companyId = (int) $employee->org->company_id;
        $setting = SystemSetting::forCompany($companyId);
        // กำหนดวันสิ้นสุดเอง (22 ธ.ค. 2569 · IN28) ไม่ใช้จำนวนวันของบริษัท จึงแปลงได้แม้บริษัทยังไม่ตั้ง
        $customEnd = ($data['internship_end_mode'] ?? null) === Employment::END_CUSTOM;
        if ($toIntern && ! $customEnd && $setting?->internship_days === null) {
            throw new ApiException(409, 'INTERNSHIP_RULES_MISSING', 'บริษัทนี้ยังไม่ได้ตั้งจำนวนวันฝึกงาน กรุณาให้ Super admin ตั้งค่าที่หน้าตั้งค่าระบบก่อน');
        }

        DB::transaction(function () use ($employee, $period, $data, $actor, $toIntern, $oldRole, $setting, $companyId, $customEnd) {
            $employment = $employee->employment;
            $org = $employee->org;
            $old = [
                'employee_type' => $employment->employee_type,
                'employment_type' => $employment->employment_type,
                'internship_start_date' => $employment->internship_start_date?->format('Y-m-d'),
                'internship_end_date' => $employment->internship_end_date?->format('Y-m-d'),
                'internship_end_mode' => $employment->internship_end_mode,
                'account.role' => $oldRole,
            ];

            if ($toIntern) {
                // ไม่ส่งวันเริ่ม: พนักงานทดลองงานอิงวันเริ่มรอบทดลองงาน (ผู้ใช้สั่ง 22 ธ.ค. 2569 · IN31) คนอื่นนับจากวันที่แปลง
                $start = $data['internship_start_date']
                    ?? self::probationStart($employee, $period->id)
                    ?? now('Asia/Bangkok')->toDateString();
                $originalStart = $org->start_date?->format('Y-m-d');
                if ($originalStart !== null && $start < $originalStart) {
                    throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
                        ['internship_start_date' => ['วันเริ่มฝึกงานต้องไม่ก่อนวันเริ่มงานเดิมของพนักงาน']]);
                }
                if ($customEnd) {
                    $endDate = $data['internship_end_date'] ?? null;
                    if ($endDate !== null && $endDate < $start) {
                        throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
                            ['internship_end_date' => ['วันสิ้นสุดการฝึกงานต้องไม่ก่อนวันเริ่มฝึกงาน']]);
                    }
                } else {
                    $endDate = InternshipPeriod::window($start, (int) $setting->internship_days, (int) $setting->internship_alert_days)['end_date'];
                }

                // รอบทดลองงานที่ยังไม่บันทึกผลถูกยกเลิก ไม่ใช่ "ผ่าน" เพราะ ProbationPassed จะสร้างโควตาลากิจและพักร้อนให้นักศึกษาฝึกงาน
                foreach (Probation::where('period_id', $period->id)->where('status', Probation::STATUS_IN)->get() as $probation) {
                    AuditTrail::record($actor, AuditTrail::DELETE, 'PROBATION', $probation->id,
                        ['employee_code' => $employee->employee_code, 'stage' => $probation->stage, 'status' => $probation->status],
                        [], $companyId, 'ยกเลิกรอบทดลองงานที่ยังไม่บันทึกผล (แปลงเป็นนักศึกษาฝึกงาน)');
                    $probation->delete();
                }

                // ช่องที่ฟอร์มนักศึกษาฝึกงานไม่มี ล้างเป็นค่าว่างเหมือนตอนเพิ่ม (EmployeeValidator::applyInternFields)
                $org->update(['job_level' => null]);
                $employment->forceFill([
                    'employee_type' => Employment::INTERN,
                    'employment_type' => $data['employment_type'] ?? 'unpaid',
                    'manpower_type' => null,
                    'contract_end_date' => null,
                    'internship_start_date' => $start,
                    'internship_end_date' => $endDate,
                    'internship_end_mode' => $customEnd ? Employment::END_CUSTOM : Employment::END_AUTO,
                    'internship_alert_days' => null,
                    'internship_alerted_at' => null,
                ])->save();
                $newRole = Role::INTERN;
            } else {
                $newType = $data['employee_type'];
                ProbationManager::guardTypeChange($employee, $period, $newType);

                $employment->forceFill([
                    'employee_type' => $newType,
                    'employment_type' => 'monthly',
                    'manpower_type' => 'new',
                    'internship_start_date' => null,
                    'internship_end_date' => null,
                    'internship_end_mode' => Employment::END_AUTO,
                    'internship_alert_days' => null,
                    'internship_alerted_at' => null,
                ])->save();
                // เปลี่ยนเป็นพนักงานทดลองงานแล้วเริ่มนับตามกติกาเดิม (นับจากวันเริ่มงานของรอบการจ้าง แก้วันเริ่มงานได้ที่หน้าแก้ไข)
                ProbationManager::startFor($employee, $period, $actor);
                $newRole = Role::EMPLOYEE;
            }

            if ($employee->user !== null) {
                $employee->user->role()->associate(Role::where('code', $newRole)->firstOrFail());
                $employee->user->save();
            }

            $employment->refresh();
            AuditTrail::record($actor, AuditTrail::UPDATE, 'EMPLOYEE', $employee->id,
                ['employee_code' => $employee->employee_code] + $old,
                ['employee_code' => $employee->employee_code] + [
                    'employee_type' => $employment->employee_type,
                    'employment_type' => $employment->employment_type,
                    'internship_start_date' => $employment->internship_start_date?->format('Y-m-d'),
                    'internship_end_date' => $employment->internship_end_date?->format('Y-m-d'),
                    'internship_end_mode' => $employment->internship_end_mode,
                    'account.role' => $employee->user !== null ? $newRole : null,
                ],
                $companyId,
                trim(($toIntern ? 'แปลงเป็นนักศึกษาฝึกงาน' : 'แปลงกลับเป็นพนักงานประจำ').' '.($data['reason'] ?? '')));
        });
    }
}
