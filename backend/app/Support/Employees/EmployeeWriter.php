<?php

namespace App\Support\Employees;

use App\Exceptions\ApiException;
use App\Models\ApprovalLog;
use App\Models\Asset;
use App\Models\AssetRequest;
use App\Models\Attachment;
use App\Models\Attendance;
use App\Models\Company;
use App\Models\EarlyLeaveRequest;
use App\Models\EmergencyContact;
use App\Models\Employee;
use App\Models\EmployeeAddress;
use App\Models\EmployeeOrg;
use App\Models\EmployeeProfile;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\LeaveRequest;
use App\Models\Role;
use App\Models\SystemSetting;
use App\Models\Team;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Notifications\AccountSetupNotification;
use App\Support\AccountSessions;
use App\Support\Attendance\CorrectionEvidence;
use App\Support\AuditTrail;
use App\Support\Organization\TeamLeadSync;
use App\Support\Probation\ProbationManager;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * บันทึกข้อมูลพนักงานทุกตารางใน transaction เดียว (Feature 3)
 * AUDIT_LOG เก็บเฉพาะชื่อ field ที่เปลี่ยนสำหรับเลขบัตร หนังสือเดินทาง และใบขับขี่ ไม่เก็บค่าจริง
 */
class EmployeeWriter
{
    private const MASKED = '(มีการเปลี่ยนแปลง)';

    /** @param array<string, mixed> $data ข้อมูลที่ผ่าน EmployeeValidator ครบ 3 หน้า */
    public static function create(array $data, User $actor): Employee
    {
        $employee = DB::transaction(function () use ($data, $actor) {
            $employee = Employee::create(['employee_code' => EmployeeCode::next(), 'status' => Employee::STATUS_ACTIVE]);

            self::saveProfile($employee, $data['profile']);
            self::saveContact($employee, $data);
            self::saveEmployment($employee, $data['employment']);
            $period = EmploymentPeriod::create([
                'employee_id' => $employee->id,
                'company_id' => $data['employment']['company_id'],
                'start_date' => $data['employment']['start_date'],
            ]);
            ProbationManager::startFor($employee, $period, $actor); // Feature 8

            // บัญชียังไม่มีรหัสผ่านจนพนักงานตั้งเองจากลิงก์ในอีเมล (Feature 1)
            // ไม่ได้ระบุอีเมลบริษัท (ฟอร์มไม่บังคับกรอก 16 ธ.ค. 2569) = ยังไม่สร้างบัญชีและไม่ส่งอีเมลเชิญ
            $email = $data['contact']['email'] ?? null;
            if ($email !== null) {
                $user = User::create([
                    'employee_id' => $employee->id,
                    'role_id' => Role::where('code', $data['employment']['role_code'])->value('id'),
                    'email' => $email,
                    'is_active' => true,
                ]);
                $user->notify((new AccountSetupNotification)->afterCommit());
                // เพิ่มพนักงานเป็น Lead ในทีมที่ยังไม่มีหัวหน้า = ตั้งเป็นหัวหน้าทีม (test-plan TL3)
                TeamLeadSync::afterRoleChange($user, null, $data['employment']['role_code'], $actor);
            }

            AuditTrail::record($actor, AuditTrail::CREATE, 'EMPLOYEE', $employee->id, null, [
                'employee_code' => $employee->employee_code,
                'name' => $employee->profile->fullNameTh(),
                'email' => $email,
                'role' => $data['employment']['role_code'],
            ], (int) $data['employment']['company_id']);

            return $employee;
        });

        return $employee;
    }

    /** แก้เฉพาะหน้าที่ส่งมา · @param array<string, mixed> $data */
    public static function update(Employee $employee, array $data, User $actor): void
    {
        DB::transaction(function () use ($employee, $data, $actor) {
            $old = [];
            $new = [];
            $collect = function (string $section, Model $model) use (&$old, &$new) {
                foreach ($model->getDirty() as $field => $value) {
                    if (in_array($field, ['employee_id', 'national_id_hash', 'updated_at', 'created_at'], true)) {
                        continue;
                    }
                    $sensitive = in_array($field, [...EmployeeProfile::SENSITIVE, 'license_no'], true);
                    $old["{$section}.{$field}"] = $sensitive ? null : $model->getOriginal($field);
                    $new["{$section}.{$field}"] = $sensitive ? self::MASKED : $value;
                }
            };

            if (isset($data['profile'])) {
                self::saveProfile($employee, $data['profile'], $collect);
            }
            if (isset($data['contact']) && self::saveContact($employee, $data, $collect)) {
                $old['emergency_contacts'] = null;
                $new['emergency_contacts'] = 'แก้ไขเป็น '.count($data['emergency_contacts']).' คน';
            }
            // พนักงานที่เพิ่มโดยยังไม่มีอีเมลบริษัท: เติมอีเมลแล้วสร้างบัญชี Employee และส่งลิงก์ตั้งรหัสผ่าน (role แก้ได้ที่หน้าบัญชีผู้ใช้)
            // นักศึกษาฝึกงาน (employee_type = intern) ได้บัญชี Intern เพื่อให้กติกาการลาตรงกับฟอร์มที่บันทึกไว้ (21 ธ.ค. 2569)
            if (isset($data['contact']['email']) && $employee->user === null) {
                $user = User::create([
                    'employee_id' => $employee->id,
                    'role_id' => Role::where('code', $employee->isIntern() ? Role::INTERN : Role::EMPLOYEE)->value('id'),
                    'email' => $data['contact']['email'],
                    'is_active' => $employee->status === Employee::STATUS_ACTIVE,
                ]);
                $employee->setRelation('user', $user);
                $user->notify((new AccountSetupNotification)->afterCommit());
                $old['account.email'] = null;
                $new['account.email'] = $user->email;
            }
            if (isset($data['employment'])) {
                if ($employee->currentPeriod !== null) {
                    ProbationManager::guardTypeChange($employee, $employee->currentPeriod, $data['employment']['employee_type']);
                }
                self::saveEmployment($employee, $data['employment'], $collect);
                // EMPLOYEE_ORG.start_date ต้องตรงกับ start_date ของรอบปัจจุบัน (er-diagram.md EMPLOYMENT_PERIOD)
                $period = $employee->currentPeriod;
                $period?->update(['start_date' => $data['employment']['start_date']]);
                if ($period !== null) {
                    // Feature 8: เปลี่ยนเป็นพนักงานทดลองงานแล้วเริ่มนับ แก้วันเริ่มงานแล้วคำนวณวันครบใหม่
                    // และเปลี่ยนเป็นประเภทอื่นแล้วปิดรอบที่ค้างเป็นผ่าน ให้หน้าทดลองงานตรงกับหน้าพนักงาน
                    ProbationManager::startFor($employee, $period, $actor);
                    ProbationManager::reschedule($period, $actor);
                    ProbationManager::closeIfNoLongerProbationary($employee, $period, $actor);
                }
            }

            if ($new !== []) {
                AuditTrail::record($actor, AuditTrail::UPDATE, 'EMPLOYEE', $employee->id,
                    ['employee_code' => $employee->employee_code] + $old, ['employee_code' => $employee->employee_code] + $new,
                    $employee->org?->company_id);
            }
        });
    }

    /**
     * ตั้งวันเริ่มงานของนักศึกษาฝึกงานให้ตรงกับวันเริ่มฝึกงาน (ผู้ใช้สั่ง 24 ธ.ค. 2569 · test-plan IN39)
     * เขียน EMPLOYEE_ORG.start_date และ start_date ของรอบการจ้างปัจจุบันพร้อมกัน เรียกภายใน transaction ของผู้เรียก
     * ใช้เมื่อวันเริ่มฝึกงานถูกกำหนดจากที่อื่นนอกจากฟอร์มแก้ไขพนักงาน (แปลงประเภท · หน้าทดลองงาน)
     *
     * @return bool วันเริ่มงานเปลี่ยนหรือไม่
     */
    public static function alignStartDate(Employee $employee, string $start): bool
    {
        $org = $employee->org;
        $period = $employee->currentPeriod;
        if ($org?->start_date?->format('Y-m-d') === $start && ($period === null || $period->start_date->format('Y-m-d') === $start)) {
            return false;
        }

        // รอบการจ้างต้องไม่ทับกับรอบก่อน กติกาเดียวกับการรับกลับเข้าทำงาน (rehire)
        $lastEnd = $employee->periods()->max('end_date');
        if ($lastEnd !== null && $start <= substr((string) $lastEnd, 0, 10)) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
                ['internship_start_date' => ['วันเริ่มฝึกงานต้องหลังวันสิ้นสุดการจ้างรอบก่อน']]);
        }

        $org?->update(['start_date' => $start]);
        $period?->update(['start_date' => $start]);

        return true;
    }

    /**
     * บันทึกการลาออก: ปิดรอบการจ้าง ปิดบัญชี และออกจากระบบทุกอุปกรณ์ทันที (test-plan R11)
     *
     * @param  array{end_date: string, end_reason: string, note?: string|null}  $data
     */
    public static function resign(Employee $employee, array $data, User $actor): void
    {
        $period = $employee->currentPeriod;
        if ($employee->status === Employee::STATUS_RESIGNED || $period === null) {
            throw new ApiException(409, 'EMPLOYEE_ALREADY_RESIGNED', 'พนักงานคนนี้บันทึกลาออกไปแล้ว');
        }
        if ($data['end_date'] < $period->start_date->format('Y-m-d')) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
                ['end_date' => ['วันที่สิ้นสุดการจ้างต้องไม่ก่อนวันเริ่มงานของรอบปัจจุบัน']]);
        }

        DB::transaction(function () use ($employee, $period, $data, $actor) {
            $period->update(['end_date' => $data['end_date'], 'end_reason' => $data['end_reason']]);
            $employee->update(['status' => Employee::STATUS_RESIGNED]);
            $user = $employee->user;
            if ($user !== null) {
                $user->update(['is_active' => false]);
                AccountSessions::endAll($user);
            }

            AuditTrail::record($actor, AuditTrail::UPDATE, 'EMPLOYEE', $employee->id,
                ['employee_code' => $employee->employee_code, 'status' => Employee::STATUS_ACTIVE, 'account_active' => true],
                ['employee_code' => $employee->employee_code, 'status' => Employee::STATUS_RESIGNED, 'account_active' => false,
                    'end_date' => $data['end_date'], 'end_reason' => $data['end_reason']],
                $employee->org?->company_id, $data['note'] ?? null);
        });
    }

    /**
     * รับผู้ลาออกกลับเข้าทำงาน: ใช้รหัสและบัญชีเดิม เพิ่มรอบการจ้างใหม่ โดยรอบเดิมไม่ถูกเขียนทับ (test-plan E3)
     *
     * @param  array{employment: array<string, mixed>}  $data
     */
    public static function rehire(Employee $employee, array $data, User $actor): void
    {
        if ($employee->status !== Employee::STATUS_RESIGNED) {
            throw new ApiException(409, 'EMPLOYEE_NOT_RESIGNED', 'รับกลับเข้าทำงานได้เฉพาะพนักงานที่บันทึกลาออกแล้ว');
        }
        $lastEnd = $employee->periods()->max('end_date');
        if ($lastEnd !== null && $data['employment']['start_date'] <= $lastEnd) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
                ['employment.start_date' => ['วันเริ่มงานรอบใหม่ต้องหลังวันสิ้นสุดการจ้างรอบก่อน']]);
        }

        DB::transaction(function () use ($employee, $data, $actor) {
            $employment = $data['employment'];
            self::saveEmployment($employee, $employment);
            $period = EmploymentPeriod::create([
                'employee_id' => $employee->id,
                'company_id' => $employment['company_id'],
                'start_date' => $employment['start_date'],
            ]);
            // Feature 8: ทดลองงานรอบใหม่ผูกกับรอบการจ้างใหม่ ไม่รวมกับรอบก่อน (test-plan E5)
            ProbationManager::startFor($employee, $period, $actor);
            $employee->update(['status' => Employee::STATUS_ACTIVE]);
            $user = $employee->user;
            $oldRole = $user?->roleCode();
            $user?->update([
                'is_active' => true,
                'role_id' => Role::where('code', $employment['role_code'])->value('id'),
            ]);
            if ($user !== null) {
                // รับกลับเป็น Lead ในทีมที่ยังไม่มีหัวหน้า หรือรับกลับจาก Lead เป็น Employee (test-plan TL3)
                TeamLeadSync::afterRoleChange($user, $oldRole, $employment['role_code'], $actor);
            }

            AuditTrail::record($actor, AuditTrail::UPDATE, 'EMPLOYEE', $employee->id,
                ['employee_code' => $employee->employee_code, 'status' => Employee::STATUS_RESIGNED, 'account_active' => false],
                ['employee_code' => $employee->employee_code, 'status' => Employee::STATUS_ACTIVE, 'account_active' => true,
                    'company_id' => (int) $employment['company_id'], 'start_date' => $employment['start_date']],
                (int) $employment['company_id'], 'รับกลับเข้าทำงาน (รอบการจ้างใหม่)');
        });
    }

    /**
     * ย้ายพนักงานไปบริษัทอื่น (ตกลง 17 ธ.ค. 2569 · test-plan TR1–TR5) โดยนับอายุงานต่อเนื่อง
     * รอบการจ้างเดิมยังเปิดอยู่และเปลี่ยนเฉพาะบริษัท ทดลองงาน โควตาลา และประวัติลงเวลาจึงตามไปด้วย
     * ทีม ตำแหน่ง ปฏิทินวันหยุด และประธานเจ้าหน้าที่บริหารเป็นของบริษัทเดิมจึงล้างทิ้ง ให้ HR บริษัทใหม่กำหนดที่หน้าแก้ไข
     * ปลดจากหัวหน้าทีมและประธานเจ้าหน้าที่บริหารในบริษัทเดิม · เวลาเข้างานที่อยู่นอกช่วงของบริษัทใหม่ใช้เวลางานของบริษัทใหม่แทน
     *
     * @return bool เวลาเข้า-ออกงานถูกเปลี่ยนเป็นเวลางานของบริษัทใหม่หรือไม่
     */
    public static function transfer(Employee $employee, Company $company, SystemSetting $setting, User $actor, ?string $note): bool
    {
        return DB::transaction(function () use ($employee, $company, $setting, $actor, $note) {
            $org = $employee->org;
            $employment = $employee->employment;
            $from = $org->company;
            $old = [
                'company_id' => $from?->id, 'company' => $from?->name, 'team_id' => $org->team_id, 'position_id' => $org->position_id,
                'calendar_id' => $employment?->calendar_id, 'supervisor_id' => $employment?->supervisor_id,
                'work_in_time' => $employment?->work_in_time, 'work_out_time' => $employment?->work_out_time,
            ];

            $org->update(['company_id' => $company->id, 'team_id' => null, 'position_id' => null, 'location_id' => null]);
            $employee->currentPeriod?->update(['company_id' => $company->id]);

            // เวลาเข้างานรายคนต้องอยู่ระหว่างเวลาเปิดรับ check in กับเวลาเข้างานของบริษัท (อ่านจาก SYSTEM_SETTING ทุกครั้ง)
            $workIn = substr((string) $employment?->work_in_time, 0, 5);
            $resetTimes = $workIn < substr($setting->checkin_open_time, 0, 5) || $workIn > substr($setting->work_start, 0, 5);
            $employment?->update(['calendar_id' => null, 'supervisor_id' => null] + ($resetTimes
                ? ['work_in_time' => $setting->work_start, 'work_out_time' => $setting->work_end]
                : []));

            $ledTeams = Team::where('lead_employee_id', $employee->id)->update(['lead_employee_id' => null]);
            $subordinates = Employment::where('supervisor_id', $employee->id)->update(['supervisor_id' => null]);

            AuditTrail::record($actor, AuditTrail::UPDATE, 'EMPLOYEE', $employee->id,
                ['employee_code' => $employee->employee_code] + $old,
                ['employee_code' => $employee->employee_code, 'company_id' => $company->id, 'company' => $company->name,
                    'team_id' => null, 'position_id' => null, 'calendar_id' => null, 'supervisor_id' => null,
                    'work_in_time' => $employment?->work_in_time, 'work_out_time' => $employment?->work_out_time,
                    'released_team_leads' => $ledTeams, 'released_subordinates' => $subordinates],
                $from?->id, filled($note) ? 'ย้ายบริษัท: '.trim($note) : 'ย้ายบริษัท');

            return $resetTimes;
        });
    }

    /**
     * ลบพนักงานออกจากฐานข้อมูลถาวร (Super admin เท่านั้น ตรวจสิทธิ์ที่ EmployeeController::forceDelete)
     * ลบโปรไฟล์ บัญชี ลงเวลา ใบลาพร้อมไฟล์แนบ ทดลองงาน และคำขอทุกประเภทของคนนั้น รวมถึงประวัติการอนุมัติของคำขอเหล่านั้น
     * ประวัติที่คนนั้นเคยอนุมัติให้ผู้อื่นยังอยู่แต่ไม่ระบุผู้อนุมัติ (FK nullOnDelete) ทรัพย์สินที่ถืออยู่คืนเข้าคลัง
     * รหัสพนักงานว่างลงและนำไปใช้ใหม่ได้ (EmployeeCode::next สุ่มจากรหัสที่ยังไม่มีในตาราง employees)
     * AUDIT_LOG เก็บเฉพาะรหัส ชื่อ อีเมล และบริษัท ไม่เก็บเลขบัตรหรือข้อมูลส่วนบุคคลอื่น
     */
    public static function forceDelete(Employee $employee, User $actor, ?string $reason): void
    {
        $employee->loadMissing(['profile', 'user', 'org']);
        $files = [];
        $folders = [];
        $correctionIds = [];
        $earlyLeaveIds = [];

        DB::transaction(function () use ($employee, $actor, $reason, &$files, &$folders, &$correctionIds, &$earlyLeaveIds) {
            $leaveIds = LeaveRequest::where('employee_id', $employee->id)->pluck('id');
            $attendanceIds = Attendance::where('employee_id', $employee->id)->pluck('id');
            $correctionIds = TimeCorrection::whereIn('attendance_id', $attendanceIds)->pluck('id');
            $earlyLeaveIds = EarlyLeaveRequest::where('employee_id', $employee->id)->pluck('id');
            $requests = [
                ApprovalLog::TYPE_LEAVE => $leaveIds,
                ApprovalLog::TYPE_TIME_CORRECTION => $correctionIds,
                ApprovalLog::TYPE_ASSET => AssetRequest::where('employee_id', $employee->id)->pluck('id'),
                ApprovalLog::TYPE_EARLY_LEAVE => $earlyLeaveIds,
            ];
            foreach ($requests as $type => $ids) {
                if ($ids->isNotEmpty()) {
                    ApprovalLog::where('request_type', $type)->whereIn('request_id', $ids)->delete();
                }
            }
            $files = Attachment::whereIn('leave_request_id', $leaveIds)->pluck('file_url')->all();
            $folders = $leaveIds->map(fn ($id) => 'leave-certificates/'.$id)->all();

            $held = Asset::where('holder_id', $employee->id)->pluck('id');
            if ($held->isNotEmpty()) {
                Asset::whereIn('id', $held)->where('status', Asset::IN_USE)->update(['status' => Asset::AVAILABLE]);
                Asset::whereIn('id', $held)->update(['holder_id' => null, 'assigned_at' => null]);
            }

            $user = $employee->user;
            if ($user !== null) {
                AccountSessions::endAll($user);
                DB::table(config('auth.passwords.users.table', 'password_reset_tokens'))->where('email', $user->email)->delete();
                $user->delete();
            }
            EmployeeOrg::where('employee_id', $employee->id)->delete();
            $employee->delete();

            AuditTrail::record($actor, AuditTrail::DELETE, 'EMPLOYEE', $employee->id, [
                'employee_code' => $employee->employee_code,
                'name' => $employee->displayName(),
                'email' => $user?->email,
                'company_id' => $employee->org?->company_id,
            ], null, $employee->org?->company_id, $reason !== null && trim($reason) !== '' ? $reason : 'ลบพนักงานถาวร');
        });

        // ลบไฟล์หลัง commit เท่านั้น หาก transaction ล้ม ไฟล์ยังอยู่คู่กับข้อมูลเดิม
        Storage::disk('local')->delete($files);
        foreach ($folders as $folder) {
            Storage::disk('local')->deleteDirectory($folder);
        }
        CorrectionEvidence::deleteFiles($correctionIds);
        CorrectionEvidence::deleteFiles($earlyLeaveIds, EarlyLeaveRequest::class);
    }

    private static function saveProfile(Employee $employee, array $profile, ?callable $collect = null): void
    {
        $model = $employee->profile ?? new EmployeeProfile(['employee_id' => $employee->id]);
        $fields = collect($profile)->except(EmployeeProfile::SENSITIVE)->all();
        $model->fill($fields);

        $isThai = $profile['nationality_type'] === EmployeeProfile::THAI;
        // เก็บเฉพาะเลขของสัญชาติปัจจุบัน เพื่อไม่ให้เหลือเลขที่ไม่ได้ใช้ค้างอยู่ในฐานข้อมูล
        if ($isThai && ! empty($profile['national_id'])) {
            $model->fill(['national_id' => $profile['national_id'], 'national_id_hash' => SensitiveNumber::nationalIdHash($profile['national_id'])]);
        }
        if (! $isThai && ! empty($profile['passport_no'])) {
            $model->passport_no = $profile['passport_no'];
        }
        if ($isThai) {
            // คนไทยไม่ต้องระบุสัญชาติ (test-plan E13)
            $model->fill(['passport_no' => null, 'nationality' => null]);
        } else {
            $model->fill(['national_id' => null, 'national_id_hash' => null]);
        }

        $collect && $collect('profile', $model);
        $model->save();
        $employee->setRelation('profile', $model);
    }

    /** @return bool ผู้ติดต่อกรณีฉุกเฉินเปลี่ยนหรือไม่ */
    private static function saveContact(Employee $employee, array $data, ?callable $collect = null): bool
    {
        $contact = $employee->contact ?? $employee->contact()->make();
        $contact->fill(collect($data['contact'] ?? [])->except('email')->all());
        $collect && $collect('contact', $contact);
        $contact->save();

        $user = $employee->user;
        if ($user !== null && isset($data['contact']['email']) && $user->email !== $data['contact']['email']) {
            $user->email = $data['contact']['email'];
            $collect && $collect('account', $user);
            $user->save();
            // อีเมลเปลี่ยนได้เฉพาะบัญชีที่ยังไม่ตั้งรหัส จึงส่งลิงก์ตั้งรหัสผ่านไปที่อีเมลใหม่
            $user->notify((new AccountSetupNotification)->afterCommit());
        }

        $addresses = $data['addresses'] ?? [];
        foreach ([EmployeeAddress::CURRENT, EmployeeAddress::REGISTERED] as $type) {
            $values = $addresses[$type] ?? null;
            if ($values === null) {
                $employee->addresses()->where('address_type', $type)->delete();

                continue;
            }
            // ทะเบียนบ้านเป็นที่อยู่ในไทยเสมอ (er-diagram.md EMPLOYEE_ADDRESS)
            $values['country'] = $type === EmployeeAddress::REGISTERED ? 'Thailand' : $values['country'];
            $address = EmployeeAddress::firstOrNew(['employee_id' => $employee->id, 'address_type' => $type]);
            $address->fill(collect($values)->only(EmployeeAddress::FIELDS)->all());
            $collect && $collect("addresses.{$type}", $address);
            $address->save();
        }

        $before = $employee->emergencyContacts()->get(EmergencyContact::FIELDS)->toArray();
        $after = array_map(fn ($c) => collect($c)->only(EmergencyContact::FIELDS)->all(), $data['emergency_contacts'] ?? []);
        if ($before == $after) {
            return false;
        }
        $employee->emergencyContacts()->delete();
        foreach ($after as $contactPerson) {
            $employee->emergencyContacts()->create($contactPerson);
        }

        return true;
    }

    private static function saveEmployment(Employee $employee, array $employment, ?callable $collect = null): void
    {
        $org = $employee->org ?? $employee->org()->make();
        $org->fill([
            'company_id' => $employment['company_id'],
            'team_id' => $employment['team_id'] ?? null,
            'position_id' => $employment['position_id'] ?? null,
            // ไม่ผูกจุด check in รายคน (ตัดสินใจ 11 ธ.ค. 2569) สถานที่ทำงานคือบริษัทที่สังกัด
            'location_id' => null,
            // ไม่ส่งมา = คงค่าเดิม หรือบริษัทที่สังกัดสำหรับพนักงานใหม่ (ค่าเริ่มต้น) · wfh = Work From Home
            'work_place' => $employment['work_place'] ?? $org->work_place ?? EmployeeOrg::WORK_PLACE_OFFICE,
            // ไม่ส่งมา (หรือ null) = คงค่าเดิม หรือต้องลงเวลาสำหรับพนักงานใหม่ (17 ธ.ค. 2569)
            'require_attendance' => isset($employment['require_attendance'])
                ? (bool) $employment['require_attendance']
                : ($org->require_attendance ?? true),
            'job_level' => $employment['job_level'] ?? null,
            'start_date' => $employment['start_date'],
        ]);
        $collect && $collect('employment', $org);
        $org->save();
        $employee->setRelation('org', $org);

        $model = $employee->employment ?? $employee->employment()->make();
        $model->fill([
            'supervisor_id' => $employment['supervisor_id'] ?? null,
            'calendar_id' => $employment['calendar_id'] ?? null,
            'employee_type' => $employment['employee_type'],
            'employment_type' => $employment['employment_type'],
            // ฟอร์มนักศึกษาฝึกงานไม่มีอัตรากำลังและวันสิ้นสุดสัญญาจ้าง (NULL) แต่มีวันสิ้นสุดการฝึกงาน (21 ธ.ค. 2569)
            'manpower_type' => $employment['manpower_type'] ?? null,
            'contract_end_date' => $employment['contract_end_date'] ?? null,
            'internship_start_date' => $employment['internship_start_date'] ?? null,
            'internship_end_date' => $employment['internship_end_date'] ?? null,
            // auto = คำนวณจากจำนวนวันของบริษัท · custom = HR เลือกเอง (ว่าง = ยังไม่ทราบ) · ตั้งใน EmployeeValidator (22 ธ.ค. 2569)
            'internship_end_mode' => $employment['internship_end_mode'] ?? Employment::END_AUTO,
            'work_in_time' => $employment['work_in_time'].':00',
            'work_out_time' => $employment['work_out_time'].':00',
        ]);
        // วันสิ้นสุดการฝึกงานหรือวิธีกำหนดเปลี่ยน (แก้วันเริ่มงานของ Intern หรือ HR เลือกวันใหม่) ให้แจ้งเตือน HR ได้อีกครั้ง แบบเดียวกับ ProbationManager::reschedule
        if ($model->isDirty(['internship_end_date', 'internship_end_mode'])) {
            $model->internship_alerted_at = null;
        }
        if (array_key_exists('license_no', $employment) && $employment['license_no'] !== null) {
            $model->license_no = $employment['license_no'];
        }
        $collect && $collect('employment', $model);
        $model->save();
        $employee->setRelation('employment', $model);
    }
}
