<?php

namespace App\Support\Employees;

use App\Models\Employee;
use App\Models\EmployeeProfile;
use App\Models\Employment;
use App\Models\Role;
use App\Models\SystemSetting;
use App\Models\User;
use App\Support\RoleCatalog;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator as ValidatorInstance;

/**
 * ตรวจข้อมูลฟอร์มพนักงาน 3 หน้า (Feature 3) ที่เดียว ใช้ทั้งตอนตรวจทีละหน้า เพิ่ม แก้ และรับกลับเข้าทำงาน
 * หน้า 1 = profile · หน้า 2 = contact, addresses, emergency_contacts · หน้า 3 = employment
 * ตอนเพิ่มและตอนแก้ไม่บังคับกรอก (ตกลง 16 ธ.ค. 2569) ยกเว้นช่องที่ระบบใช้คำนวณ และอีเมลบริษัทของพนักงานที่มีบัญชีแล้ว
 * เลขบัตร หนังสือเดินทาง และใบขับขี่ ถ้าไม่ส่งมาหรือว่างจะคงค่าเดิม เพราะ API ไม่ส่งเลขเต็มให้หน้าจอ
 */
class EmployeeValidator
{
    public const STEPS = [
        1 => ['profile'],
        2 => ['contact', 'addresses', 'emergency_contacts'],
        3 => ['employment'],
    ];

    public const MODE_CREATE = 'create';

    public const MODE_UPDATE = 'update';

    public const MODE_REHIRE = 'rehire';

    /**
     * @param  list<int>  $steps
     * @return array<string, mixed> ข้อมูลที่ผ่านการตรวจ พร้อมเลขที่จัดรูปแบบแล้ว
     */
    public static function validate(array $input, User $actor, array $steps, string $mode, ?Employee $existing = null): array
    {
        $input = self::normalize($input);
        $intern = self::isInternForm($input, $mode, $existing);
        if ($mode === self::MODE_CREATE) {
            $input = self::applyCreateDefaults($input, $actor, $intern);
        }
        if (in_array(3, $steps, true)) {
            $input = $intern ? self::applyInternFields($input, $mode, $existing) : self::dropInternFields($input, $mode, $existing);
            if ($mode === self::MODE_UPDATE) {
                $input = self::lockWorkTimes($input, $existing);
            }
        }
        if ($mode !== self::MODE_REHIRE && in_array(2, $steps, true)) {
            $input = self::dropBlankRows($input);
        }
        $rules = [];
        foreach ($steps as $step) {
            $rules += match ($step) {
                1 => self::profileRules(),
                2 => self::contactRules($existing),
                3 => self::employmentRules($input, $actor, $mode, $intern, $existing),
            };
        }

        $validator = Validator::make($input, $rules, self::messages(), self::attributes());
        $validator->after(fn (ValidatorInstance $v) => self::crossChecks($v, $input, $steps, $mode, $existing, $intern));

        return $validator->validate();
    }

    /**
     * ฟอร์มนักศึกษาฝึกงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569): เพิ่มและรับกลับเข้าทำงานดูจาก role_code = INTERN ที่หน้าจอส่งมา
     * ตอนแก้ (ส่ง role_code ไม่ได้) ดูจากพนักงานเดิม (Employee::isIntern)
     */
    public static function isInternForm(array $input, string $mode, ?Employee $existing): bool
    {
        // ประเภทพนักงาน intern ที่ส่งมาตอนเพิ่ม / รับกลับ ถือเป็นฟอร์มนักศึกษาฝึกงานด้วย (21 ธ.ค. 2569) · เดิมหน้าจอส่ง role EMP มา
        // ทำให้เกิด Intern ที่บัญชีเป็น Employee จึงบังคับ role INTERN ให้ใน applyInternFields
        return $mode === self::MODE_UPDATE
            ? (bool) $existing?->isIntern()
            : data_get($input, 'employment.role_code') === Role::INTERN
                || data_get($input, 'employment.employee_type') === Employment::INTERN;
    }

    /**
     * ฟอร์มนักศึกษาฝึกงานไม่มีช่องประเภทพนักงาน ระดับตำแหน่ง อัตรากำลัง และวันสิ้นสุดสัญญาจ้าง
     * ระบบตั้งประเภทพนักงานเป็น intern (จึงไม่เปิดรอบทดลองงาน) และล้างช่องที่ซ่อน แม้หน้าจอจะส่งค่ามา
     * ประเภทการจ้างงานว่าง = ไม่ได้รับค่าจ้าง
     *
     * วันสิ้นสุดการฝึกงานคำนวณเองเสมอ (ผู้ใช้สั่ง 21 ธ.ค. 2569) ค่าที่หน้าจอส่งมาไม่ถูกใช้:
     * วันเริ่มฝึกงาน + (internship_days − 1) ด้วยสูตรเดียวกับทดลองงาน (InternshipPeriod → ProbationSchedule)
     * วันเริ่มฝึกงาน = วันเริ่มงานเสมอ รวมพนักงานที่แปลงมา (ผู้ใช้สั่ง 24 ธ.ค. 2569 · test-plan IN15, IN39)
     * เทียบกับวันเริ่มฝึกงานที่เก็บไว้ ไม่ใช่ดูว่าวันเริ่มงานถูกแก้หรือไม่ แถวที่สองวันไม่ตรงกันอยู่ก่อนจึงถูกปรับให้ตรงเมื่อบันทึก
     */
    private static function applyInternFields(array $input, string $mode = self::MODE_CREATE, ?Employee $existing = null): array
    {
        data_set($input, 'employment.employee_type', Employment::INTERN);
        if ($mode !== self::MODE_UPDATE) {
            data_set($input, 'employment.role_code', Role::INTERN);
        }
        foreach (['job_level', 'manpower_type', 'contract_end_date'] as $field) {
            data_set($input, "employment.{$field}", null);
        }
        if (blank(data_get($input, 'employment.employment_type'))) {
            $current = $mode === self::MODE_UPDATE ? $existing?->employment?->employment_type : null;
            data_set($input, 'employment.employment_type',
                in_array($current, array_keys(EmployeeOptions::INTERN_EMPLOYMENT_TYPES), true) ? $current : 'unpaid');
        }

        $start = data_get($input, 'employment.start_date');
        $companyId = (int) (data_get($input, 'employment.company_id') ?? $existing?->org?->company_id);

        // วิธีกำหนดวันสิ้นสุด (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan IN26–IN30): auto = คำนวณจากจำนวนวันของบริษัท (เหมือนเดิม)
        // custom = ใช้วันสิ้นสุดที่หน้าจอส่งมา ว่าง = ยังไม่ทราบ · ไม่ส่งมา = เพิ่มใหม่ใช้ auto / แก้ไขคงวิธีเดิมและวันสิ้นสุดเดิม
        $stored = $mode === self::MODE_UPDATE ? $existing?->employment : null;
        $storedMode = $stored?->internship_end_mode ?: Employment::END_AUTO;
        $requested = data_get($input, 'employment.internship_end_mode');
        $sent = filled($requested);
        if ($sent && ! in_array($requested, [Employment::END_AUTO, Employment::END_CUSTOM], true)) {
            return $input; // ค่าไม่ถูกต้อง ให้กฎ Rule::in แจ้ง error
        }
        $endMode = $sent ? $requested : $storedMode;
        data_set($input, 'employment.internship_end_mode', $endMode);

        // วันเริ่มฝึกงานใช้วันเริ่มงานเสมอ · $moved = ต่างจากวันเริ่มฝึกงานที่เก็บไว้ จึงต้องคำนวณวันสิ้นสุดใหม่ (auto)
        $moved = false;
        if ($stored !== null) {
            $internStart = $stored->internship_start_date?->format('Y-m-d') ?? $existing->org?->start_date?->format('Y-m-d');
            $moved = is_string($start) && $start !== $internStart;
            $internStart = $moved ? $start : $internStart;
        } else {
            $internStart = is_string($start) ? $start : null;
        }
        data_set($input, 'employment.internship_start_date', $internStart);

        if ($endMode === Employment::END_CUSTOM) {
            // หน้าจอไม่ได้ส่งวิธีกำหนดมา (แก้ช่องอื่น) คงวันสิ้นสุดเดิม · ส่งมา = ใช้ค่าที่ส่ง ว่างได้
            $end = $sent ? data_get($input, 'employment.internship_end_date') : $stored?->internship_end_date?->format('Y-m-d');
            data_set($input, 'employment.internship_end_date', blank($end) ? null : $end);

            return $input;
        }

        // auto ที่วิธีเดิมเป็น auto และวันเริ่มไม่เลื่อน: คงวันสิ้นสุดเดิม (แถวเก่าที่ว่างคำนวณตอนแสดงผล)
        if ($stored !== null && $storedMode === Employment::END_AUTO && ! $moved) {
            data_set($input, 'employment.internship_end_date', $stored->internship_end_date?->format('Y-m-d'));

            return $input;
        }

        $days = SystemSetting::forCompany($companyId)?->internship_days;
        data_set($input, 'employment.internship_end_date',
            $days !== null && is_string($internStart) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $internStart) === 1 && strtotime($internStart) !== false
                ? InternshipPeriod::window($internStart, $days, 0)['end_date']
                : null);

        return $input;
    }

    /**
     * ฟอร์มพนักงานทั่วไปไม่มีวันเริ่มและวันสิ้นสุดการฝึกงาน
     * ยกเว้นแถวเก่าที่ประเภทพนักงานเป็น intern แต่บัญชีไม่ใช่ role Intern และยังส่ง intern เดิมมา (ไม่ได้แก้ช่องนี้)
     * คงวันฝึกงานที่เก็บไว้ ไม่ล้างทิ้งตอนแก้ช่องอื่น (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan IN23)
     */
    private static function dropInternFields(array $input, string $mode = self::MODE_CREATE, ?Employee $existing = null): array
    {
        if (self::isUnchanged($input, 'employee_type', $mode, $existing)
            && $existing->employment->employee_type === Employment::INTERN) {
            data_set($input, 'employment.internship_start_date', $existing->employment->internship_start_date?->format('Y-m-d'));
            data_set($input, 'employment.internship_end_date', $existing->employment->internship_end_date?->format('Y-m-d'));
            data_set($input, 'employment.internship_end_mode', $existing->employment->internship_end_mode ?: Employment::END_AUTO);

            return $input;
        }
        if (is_array(data_get($input, 'employment'))) {
            data_set($input, 'employment.internship_start_date', null);
            data_set($input, 'employment.internship_end_date', null);
            data_set($input, 'employment.internship_end_mode', Employment::END_AUTO);
        }

        return $input;
    }

    /**
     * แก้ข้อมูลพนักงานแล้วเวลาเข้า-ออกงานล็อกตามเวลาของบริษัทเท่านั้น (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan E12)
     * ค่าที่หน้าจอส่งมาไม่ถูกใช้ อ่าน SYSTEM_SETTING.work_start / work_end ตอนบันทึกทุกครั้ง · บริษัทยังไม่ตั้งกติกาให้ crossChecks แจ้ง error
     */
    private static function lockWorkTimes(array $input, ?Employee $existing): array
    {
        $companyId = $existing?->org?->company_id;
        $setting = $companyId !== null ? SystemSetting::forCompany($companyId) : null;
        if ($setting !== null && is_array(data_get($input, 'employment'))) {
            data_set($input, 'employment.work_in_time', substr((string) $setting->work_start, 0, 5));
            data_set($input, 'employment.work_out_time', substr((string) $setting->work_end, 0, 5));
        }

        return $input;
    }

    private static function normalize(array $input): array
    {
        foreach (['profile.national_id', 'profile.passport_no', 'employment.license_no'] as $key) {
            if (data_get($input, $key) !== null) {
                data_set($input, $key, SensitiveNumber::normalize(data_get($input, $key)));
            }
        }
        if (is_string(data_get($input, 'contact.email'))) {
            data_set($input, 'contact.email', strtolower(trim(data_get($input, 'contact.email'))));
        }

        return $input;
    }

    /**
     * ฟอร์มเพิ่มพนักงานไม่บังคับกรอกทุกช่อง (ตกลง 16 ธ.ค. 2569) จึงเติมค่าตั้งต้นให้ช่องที่ระบบต้องใช้คำนวณ
     * ค่าเวลาอ่านจาก SYSTEM_SETTING ของบริษัทตอนบันทึกทุกครั้ง ไม่ใส่ค่าตายตัว (CLAUDE.md กติกาค่ากติกา)
     */
    private static function applyCreateDefaults(array $input, User $actor, bool $intern = false): array
    {
        $fill = function (string $key, mixed $value) use (&$input) {
            if (blank(data_get($input, $key))) {
                data_set($input, $key, $value);
            }
        };

        // สัญชาติว่าง: มีเฉพาะเลขหนังสือเดินทาง = ต่างชาติ นอกนั้นถือเป็นคนไทย (ทดลองงาน 119 วัน)
        $foreign = blank(data_get($input, 'profile.national_id')) && filled(data_get($input, 'profile.passport_no'));
        $fill('profile.nationality_type', $foreign ? EmployeeProfile::FOREIGN : EmployeeProfile::THAI);

        // บริษัทว่าง = บริษัทของผู้บันทึก (HR และ Admin เพิ่มได้เฉพาะบริษัทตนอยู่แล้ว)
        $fill('employment.company_id', $actor->companyId());
        $fill('employment.role_code', Role::EMPLOYEE);
        // นักศึกษาฝึกงานได้ค่าของตนเองใน applyInternFields (ไม่ใช่พนักงานทดลองงาน)
        if (! $intern) {
            $fill('employment.employee_type', 'probationary');
            $fill('employment.employment_type', 'monthly');
            $fill('employment.manpower_type', 'new');
        }
        $fill('employment.start_date', now('Asia/Bangkok')->toDateString());

        $setting = SystemSetting::forCompany((int) data_get($input, 'employment.company_id'));
        if ($setting !== null) {
            $fill('employment.work_in_time', substr((string) $setting->work_start, 0, 5));
            $fill('employment.work_out_time', substr((string) $setting->work_end, 0, 5));
        }

        return $input;
    }

    /** ที่อยู่และผู้ติดต่อฉุกเฉินที่ทุกช่องว่าง = ไม่มีข้อมูล ไม่ต้องสร้างแถว (ทั้งตอนเพิ่มและตอนแก้) */
    private static function dropBlankRows(array $input): array
    {
        $fill = function (string $key, mixed $value) use (&$input) {
            if (blank(data_get($input, $key))) {
                data_set($input, $key, $value);
            }
        };
        $hasValue = fn ($row) => is_array($row) && collect($row)->except('country')->filter(fn ($v) => filled($v))->isNotEmpty();
        foreach (['current', 'registered'] as $type) {
            if (! $hasValue(data_get($input, "addresses.{$type}"))) {
                data_set($input, "addresses.{$type}", null);
            }
        }
        if (is_array(data_get($input, 'addresses.current'))) {
            $fill('addresses.current.country', 'Thailand');
        }
        $input['emergency_contacts'] = array_values(array_filter((array) ($input['emergency_contacts'] ?? []), $hasValue));

        return $input;
    }

    /**
     * หน้า 1 ใช้ตอนเพิ่มและตอนแก้ ไม่บังคับกรอกทั้งคู่ (ตกลง 16 ธ.ค. 2569) ช่องว่างกลับมาเติมทีหลังได้ แต่ถ้ากรอกต้องถูกรูปแบบ
     * เลขบัตรและหนังสือเดินทางที่ไม่ส่งมาหรือว่าง = คงเลขเดิม (EmployeeWriter::saveProfile) เพราะ API ไม่ส่งเลขเต็มให้หน้าจอ
     */
    private static function profileRules(): array
    {
        return [
            'profile' => ['nullable', 'array'],
            // สัญชาติใช้คำนวณทดลองงาน ตอนเพิ่มเติมค่าตั้งต้นให้ ตอนแก้หน้าจอส่งค่าเดิมมา
            'profile.nationality_type' => ['required', Rule::in(array_keys(EmployeeOptions::NATIONALITY_TYPES))],
            // ระบุสัญชาติของพนักงานต่างชาติ เช่น เมียนมา (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan E13) · คนไทยไม่เก็บ (EmployeeWriter::saveProfile)
            'profile.nationality' => ['nullable', 'string', 'max:100'],
            'profile.title_prefix' => ['nullable', Rule::in(array_keys(EmployeeOptions::TITLE_PREFIXES))],
            'profile.first_name_th' => ['nullable', 'string', 'max:100'],
            'profile.last_name_th' => ['nullable', 'string', 'max:100'],
            'profile.first_name_en' => ['nullable', 'string', 'max:100'],
            'profile.last_name_en' => ['nullable', 'string', 'max:100'],
            'profile.nickname_th' => ['nullable', 'string', 'max:50'],
            'profile.nickname_en' => ['nullable', 'string', 'max:50'],
            // มหาวิทยาลัยของนักศึกษาฝึกงาน (25 ธ.ค. 2569 · test-plan UN1) · ไม่ส่งมา = คงค่าเดิม
            'profile.university_name' => ['nullable', 'string', 'max:150'],
            'profile.birth_date' => ['nullable', 'date_format:Y-m-d', 'before:today', 'after:1900-01-01'],
            'profile.gender' => ['nullable', Rule::in(array_keys(EmployeeOptions::GENDERS))],
            'profile.national_id' => ['nullable', 'regex:/^\d{13}$/'],
            'profile.passport_no' => ['nullable', 'regex:/^[A-Z0-9]{6,20}$/'],
        ];
    }

    /** หน้า 2 ใช้ตอนเพิ่มและตอนแก้ ไม่บังคับกรอกทั้งคู่ (ตกลง 16 ธ.ค. 2569) */
    private static function contactRules(?Employee $existing): array
    {
        $rules = [
            'contact' => ['nullable', 'array'],
            // อีเมลบริษัทว่างได้ ระบบจะยังไม่สร้างบัญชีและไม่ส่งอีเมลเชิญ (EmployeeWriter::create / update)
            // แต่พนักงานที่มีบัญชีแล้วต้องมีอีเมลเสมอ เพราะเป็นชื่อที่ใช้เข้าระบบ
            'contact.email' => [
                $existing?->user !== null ? 'required' : 'nullable', 'email:rfc', 'max:255',
                Rule::unique('users', 'email')->ignore($existing?->user?->id),
            ],
            'contact.work_phone' => ['nullable', 'string', 'max:50'],
            'contact.personal_email' => ['nullable', 'email:rfc', 'max:255'],
            'contact.personal_phone' => ['nullable', 'regex:/^[0-9+\-\s()]{8,20}$/'],
            'contact.line_id' => ['nullable', 'string', 'max:100'],
            'addresses' => ['nullable', 'array'],
            'addresses.current' => ['nullable', 'array'],
            'addresses.current.country' => ['required_with:addresses.current', 'nullable', 'string', 'max:100'],
            // ทะเบียนบ้านไม่บังคับ เพราะพนักงานต่างชาติอาจไม่มีทะเบียนบ้านในไทย
            'addresses.registered' => ['nullable', 'array'],
            'emergency_contacts' => ['nullable', 'array', 'max:3'],
            'emergency_contacts.*.first_name' => ['nullable', 'string', 'max:100'],
            'emergency_contacts.*.last_name' => ['nullable', 'string', 'max:100'],
            'emergency_contacts.*.relationship' => ['nullable', 'string', 'max:100'],
            'emergency_contacts.*.phone' => ['nullable', 'regex:/^[0-9+\-\s()]{8,20}$/'],
        ];
        foreach (['current', 'registered'] as $type) {
            $rules += [
                "addresses.{$type}.address_line" => ['nullable', 'string', 'max:500'],
                "addresses.{$type}.subdistrict" => ['nullable', 'string', 'max:100'],
                "addresses.{$type}.district" => ['nullable', 'string', 'max:100'],
                "addresses.{$type}.province" => ['nullable', 'string', 'max:100'],
                "addresses.{$type}.postal_code" => ['nullable', 'string', 'max:20'],
            ];
        }

        return $rules;
    }

    /**
     * ตอนแก้ข้อมูล ช่องที่ส่งค่าเดิมกลับมา (ไม่ได้แก้) ถือว่าผ่าน แม้ค่าเดิมจะไม่อยู่ในตัวเลือกของฟอร์มตอนนี้
     * เช่น แถวเก่าที่ประเภทพนักงานเป็น intern แต่บัญชีเป็น Lead ยังแก้ชื่อหรือช่องอื่นได้ (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan IN23)
     * เปลี่ยนเป็นค่าใหม่ที่ไม่อยู่ในตัวเลือกยังได้ 422 ตามเดิม
     *
     * @param  list<string>  $allowed
     * @return list<string>
     */
    private static function allowUnchanged(array $allowed, array $input, string $field, string $mode, ?Employee $existing): array
    {
        return self::isUnchanged($input, $field, $mode, $existing)
            ? [...$allowed, (string) $existing->employment->{$field}]
            : $allowed;
    }

    /** ค่าที่ส่งมาเท่ากับค่าที่เก็บไว้ในรอบการจ้างปัจจุบัน (ตอนแก้ข้อมูลเท่านั้น) */
    private static function isUnchanged(array $input, string $field, string $mode, ?Employee $existing): bool
    {
        $stored = $existing?->employment?->{$field};
        $sent = data_get($input, "employment.{$field}");

        return $mode === self::MODE_UPDATE && filled($stored) && is_string($sent) && $sent === (string) $stored;
    }

    private static function employmentRules(array $input, User $actor, string $mode, bool $intern = false, ?Employee $existing = null): array
    {
        $in = fn (array $allowed, string $field) => Rule::in(self::allowUnchanged($allowed, $input, $field, $mode, $existing));
        $companyId = (int) data_get($input, 'employment.company_id');
        $inCompany = fn (string $table) => Rule::exists($table, 'id')->where('company_id', $companyId);
        // ADR-0006 ชั้นที่ 2: HR และ Admin เพิ่มพนักงานได้เฉพาะบริษัทตน
        $companyRule = $actor->isSuperAdmin() ? Rule::exists('companies', 'id') : Rule::in([$actor->companyId()]);
        // ตอนเพิ่มและตอนแก้ไม่บังคับ (ตกลง 16 ธ.ค. 2569) · รับกลับเข้าทำงานเป็นรอบการจ้างใหม่จึงยังต้องระบุ
        $orgPresence = $mode === self::MODE_REHIRE ? 'required' : 'nullable';
        // ฟอร์มนักศึกษาฝึกงาน (21 ธ.ค. 2569): ไม่มีระดับตำแหน่ง ประเภทพนักงาน อัตรากำลัง วันสิ้นสุดสัญญาจ้าง (ล้างใน applyInternFields)
        // ประเภทการจ้างงานเป็น ได้รับ / ไม่ได้รับค่าจ้าง · ต้องมีวันสิ้นสุดการฝึกงาน (ระบบเติมค่าเริ่มต้นให้เมื่อว่าง)
        $typeRules = $intern ? [
            'employment.job_level' => ['nullable'],
            'employment.employee_type' => ['required', Rule::in([Employment::INTERN])],
            'employment.employment_type' => ['required', $in(array_keys(EmployeeOptions::INTERN_EMPLOYMENT_TYPES), 'employment_type')],
            'employment.manpower_type' => ['nullable'],
            'employment.contract_end_date' => ['nullable'],
            // ตั้งค่าใน applyInternFields · auto คำนวณเอง (ค่าที่หน้าจอส่งมาไม่ถูกใช้ ว่าง = บริษัทยังไม่ได้ตั้งจำนวนวัน ตรวจใน internshipChecks)
            // custom ใช้วันที่หน้าจอส่งมา ต้องไม่ก่อนวันเริ่มฝึกงาน ว่าง = ยังไม่ทราบ (22 ธ.ค. 2569)
            'employment.internship_start_date' => ['nullable', 'date_format:Y-m-d'],
            'employment.internship_end_date' => array_values(array_filter([
                'nullable', 'date_format:Y-m-d',
                preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) data_get($input, 'employment.internship_start_date')) === 1
                    ? 'after_or_equal:employment.internship_start_date' : null,
            ])),
            'employment.internship_end_mode' => ['required', Rule::in([Employment::END_AUTO, Employment::END_CUSTOM])],
        ] : [
            'employment.job_level' => [$orgPresence, $in(array_keys(EmployeeOptions::JOB_LEVELS), 'job_level')],
            // นักศึกษาฝึกงานเลือกจากช่องนี้ไม่ได้ ต้องใช้การแปลงประเภทที่ POST /employees/{id}/convert-type เพื่อเปลี่ยน role และวันฝึกงานพร้อมกัน
            // ยกเว้นส่งค่าเดิมกลับมา (แถวเก่าที่เป็น intern แต่บัญชีไม่ใช่ Intern · allowUnchanged)
            'employment.employee_type' => ['required', $in(EmployeeOptions::regularEmployeeTypes(), 'employee_type')],
            'employment.employment_type' => ['required', $in(array_keys(EmployeeOptions::EMPLOYMENT_TYPES), 'employment_type')],
            'employment.manpower_type' => ['required', $in(array_keys(EmployeeOptions::MANPOWER_TYPES), 'manpower_type')],
            'employment.contract_end_date' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:employment.start_date'],
            // ค่ามาจาก dropInternFields เท่านั้น (ล้างเป็น null หรือคงค่าเดิมของแถวเก่า) ต้องมีกฎเพื่อให้ผ่านไปถึง EmployeeWriter
            'employment.internship_start_date' => ['nullable'],
            'employment.internship_end_date' => ['nullable'],
            'employment.internship_end_mode' => ['nullable'],
        ];

        return [
            'employment' => ['required', 'array'],
            'employment.company_id' => ['required', 'integer', $companyRule],
            'employment.position_id' => [$orgPresence, 'integer', $inCompany('positions')],
            'employment.team_id' => ['nullable', 'integer', $inCompany('teams')],
            // ไม่บังคับแล้ว เพราะ check in ได้ทุกจุดของบริษัท · ยังรับค่าจากหน้าเว็บรุ่นเก่าได้แต่ไม่เก็บ (EmployeeWriter)
            'employment.location_id' => ['nullable', 'integer', $inCompany('office_locations')],
            'employment.work_place' => ['nullable', Rule::in(array_keys(EmployeeOptions::WORK_PLACES))],
            // ต้องลงเวลาหรือไม่ (17 ธ.ค. 2569) ไม่ส่งมา = คงค่าเดิม หรือต้องลงเวลาสำหรับพนักงานใหม่ · Work From Home ไม่ต้องลงเวลาเสมอ
            'employment.require_attendance' => ['sometimes', 'nullable', 'boolean'],
            'employment.start_date' => ['required', 'date_format:Y-m-d'],
            'employment.supervisor_id' => ['nullable', 'integer'],
            'employment.calendar_id' => ['nullable', 'integer', $inCompany('holiday_calendars')],
            ...$typeRules,
            'employment.license_no' => ['nullable', 'regex:/^[A-Z0-9]{5,20}$/'],
            'employment.work_in_time' => ['required', 'date_format:H:i'],
            'employment.work_out_time' => ['required', 'date_format:H:i', 'after:employment.work_in_time'],
            // role ระดับ Admin / Super admin ต้องแต่งตั้งจากหน้าต่างพิเศษใน Feature 1 ที่บังคับระบุเหตุผล
            'employment.role_code' => $mode === self::MODE_UPDATE
                ? ['prohibited']
                : ['required', Rule::in(RoleCatalog::GENERAL_ROLES)],
        ];
    }

    /** @param list<int> $steps */
    private static function crossChecks(ValidatorInstance $v, array $input, array $steps, string $mode, ?Employee $existing, bool $intern = false): void
    {
        if (in_array(1, $steps, true) && ! $v->errors()->has('profile.national_id')) {
            $nationalId = data_get($input, 'profile.national_id');
            if (is_string($nationalId)
                && EmployeeProfile::where('national_id_hash', SensitiveNumber::nationalIdHash($nationalId))
                    ->when($existing, fn ($q) => $q->where('employee_id', '!=', $existing->id))
                    ->exists()) {
                $v->errors()->add('profile.national_id', 'เลขบัตรประชาชนนี้มีอยู่ในระบบแล้ว');
            }
        }

        if (in_array(2, $steps, true) && $existing?->user && ! $existing->user->hasPendingSetup()
            && ! $v->errors()->has('contact.email') && data_get($input, 'contact.email') !== $existing->user->email) {
            $v->errors()->add('contact.email', 'เปลี่ยนอีเมลบริษัทไม่ได้ เพราะพนักงานตั้งรหัสผ่านและใช้อีเมลนี้เข้าระบบแล้ว');
        }

        if (in_array(3, $steps, true) && ! $v->errors()->has('employment.company_id')) {
            self::employmentChecks($v, $input, $mode, $existing);
            if ($intern) {
                self::internshipChecks($v, $input);
            }
        }
    }

    /**
     * วันสิ้นสุดการฝึกงานคำนวณจาก internship_days ของบริษัท (อ่านจาก SYSTEM_SETTING ทุกครั้ง · 21 ธ.ค. 2569)
     * ว่างเพราะบริษัทยังไม่ได้ตั้งจำนวนวัน → แจ้งให้ Super admin ตั้งค่าก่อน
     */
    private static function internshipChecks(ValidatorInstance $v, array $input): void
    {
        // กำหนดวันสิ้นสุดเอง (22 ธ.ค. 2569) ไม่ใช้จำนวนวันของบริษัท จึงเพิ่มได้แม้บริษัทยังไม่ตั้ง · แถวเก่า (auto + วันสิ้นสุดว่าง) ที่บริษัทตั้งจำนวนวันแล้วไม่ถือเป็น error
        if ($v->errors()->hasAny(['employment.start_date', 'employment.internship_end_date', 'employment.internship_end_mode'])
            || filled(data_get($input, 'employment.internship_end_date'))
            || data_get($input, 'employment.internship_end_mode') === Employment::END_CUSTOM
            || SystemSetting::forCompany((int) data_get($input, 'employment.company_id'))?->internship_days !== null) {
            return;
        }
        $v->errors()->add('employment.internship_end_date', 'บริษัทนี้ยังไม่ได้ตั้งจำนวนวันฝึกงาน กรุณาให้ Super admin ตั้งค่าที่หน้าตั้งค่าระบบก่อน');
    }

    private static function employmentChecks(ValidatorInstance $v, array $input, string $mode, ?Employee $existing): void
    {
        $companyId = (int) data_get($input, 'employment.company_id');

        // test-plan E4: 1 คนสังกัด 1 บริษัท การย้ายบริษัททำได้โดยบันทึกลาออกแล้วรับกลับเข้าทำงานในบริษัทใหม่ (รอบการจ้างใหม่)
        if ($mode === self::MODE_UPDATE && $existing?->org && $existing->org->company_id !== $companyId) {
            $v->errors()->add('employment.company_id', 'เปลี่ยนบริษัทของพนักงานไม่ได้ ให้บันทึกลาออกแล้วรับกลับเข้าทำงานในบริษัทใหม่ เพื่อแยกรอบการจ้าง');

            return;
        }

        // เวลาเข้างานรายคนอยู่ระหว่างเวลาเปิดรับ check in กับเวลาเข้างานของบริษัท อ่านจาก SYSTEM_SETTING ทุกครั้ง
        $setting = SystemSetting::forCompany($companyId);
        $workIn = data_get($input, 'employment.work_in_time');
        if ($setting === null) {
            $v->errors()->add('employment.company_id', 'บริษัทนี้ยังไม่ได้ตั้งค่ากติกาทั้งบริษัท กรุณาให้ Super admin ตั้งค่าที่หน้าตั้งค่าระบบก่อน');
        } elseif (is_string($workIn) && ! $v->errors()->has('employment.work_in_time')) {
            $open = substr($setting->checkin_open_time, 0, 5);
            $start = substr($setting->work_start, 0, 5);
            if ($workIn < $open || $workIn > $start) {
                $v->errors()->add('employment.work_in_time', "เวลาเข้างานต้องอยู่ระหว่าง {$open} ถึง {$start} น. ตามกติกาของบริษัท");
            }
        }

        $supervisorId = data_get($input, 'employment.supervisor_id');
        if ($supervisorId !== null && ! $v->errors()->has('employment.supervisor_id')) {
            $valid = Employee::query()
                ->whereKey((int) $supervisorId)
                ->where('status', Employee::STATUS_ACTIVE)
                ->whereHas('org', fn ($q) => $q->where('company_id', $companyId))
                ->when($existing, fn ($q) => $q->whereKeyNot($existing->id))
                ->exists();
            if (! $valid) {
                $v->errors()->add('employment.supervisor_id', 'ประธานเจ้าหน้าที่บริหารต้องเป็นพนักงานที่ยังทำงานอยู่ในบริษัทเดียวกัน และไม่ใช่ตัวพนักงานเอง');
            }
        }
    }

    private static function messages(): array
    {
        return [
            'required' => 'กรุณาระบุ:attribute',
            'required_with' => 'กรุณาระบุ:attribute',
            'in' => ':attributeไม่ถูกต้อง กรุณาเลือกจากรายการ',
            'exists' => 'ไม่พบ:attributeที่เลือกในบริษัทนี้',
            'max' => ':attributeยาวเกินกำหนด',
            'email' => 'รูปแบบ:attributeไม่ถูกต้อง',
            'date_format' => 'รูปแบบ:attributeไม่ถูกต้อง',
            'boolean' => ':attributeไม่ถูกต้อง กรุณาเลือกจากรายการ',
            'prohibited' => 'แก้ role ที่หน้าบัญชีผู้ใช้และ Role แทน',
            'contact.email.unique' => 'อีเมลบริษัทนี้มีบัญชีอยู่แล้ว',
            'profile.national_id.regex' => 'เลขบัตรประชาชนต้องเป็นตัวเลข 13 หลัก',
            'profile.passport_no.regex' => 'เลขหนังสือเดินทางต้องเป็นตัวอักษรภาษาอังกฤษหรือตัวเลข 6–20 ตัว',
            'profile.birth_date.before' => 'วันเกิดต้องก่อนวันนี้',
            'profile.birth_date.after' => 'วันเกิดไม่ถูกต้อง',
            'regex' => 'รูปแบบ:attributeไม่ถูกต้อง',
            'emergency_contacts.max' => 'ระบุผู้ติดต่อกรณีฉุกเฉินได้ไม่เกิน 3 คน',
            'employment.company_id.in' => 'เพิ่มพนักงานได้เฉพาะบริษัทของท่าน',
            'employment.employee_type.in' => 'ประเภทพนักงานไม่ถูกต้อง · การเปลี่ยนเป็นนักศึกษาฝึกงานให้ใช้ปุ่มแปลงประเภทพนักงาน',
            'employment.company_id.required' => 'กรุณาเลือกบริษัท เพราะบัญชีของท่านไม่ได้สังกัดบริษัทใด',
            'employment.role_code.in' => 'role ของพนักงานใหม่เลือกได้เฉพาะ Employee, Lead หรือ Intern',
            'employment.contract_end_date.after_or_equal' => 'วันสิ้นสุดสัญญาต้องไม่ก่อนวันเริ่มงาน',
            'employment.internship_end_date.after_or_equal' => 'วันสิ้นสุดการฝึกงานต้องไม่ก่อนวันเริ่มฝึกงาน',
            'employment.internship_end_mode.*' => 'กรุณาเลือกวิธีกำหนดวันสิ้นสุดการฝึกงาน (ตามค่าบริษัท หรือกำหนดเอง)',
            'employment.work_out_time.after' => 'เวลาออกงานต้องหลังเวลาเข้างาน',
        ];
    }

    private static function attributes(): array
    {
        return [
            'profile' => 'ข้อมูลพนักงาน', 'profile.nationality_type' => 'สัญชาติ', 'profile.nationality' => 'ระบุสัญชาติ', 'profile.title_prefix' => 'คำนำหน้า',
            'profile.first_name_th' => 'ชื่อภาษาไทย', 'profile.last_name_th' => 'นามสกุลภาษาไทย',
            'profile.first_name_en' => 'ชื่อภาษาอังกฤษ', 'profile.last_name_en' => 'นามสกุลภาษาอังกฤษ',
            'profile.nickname_th' => 'ชื่อเล่นภาษาไทย', 'profile.nickname_en' => 'ชื่อเล่นภาษาอังกฤษ',
            'profile.university_name' => 'ชื่อมหาวิทยาลัย',
            'profile.birth_date' => 'วันเกิด', 'profile.gender' => 'เพศ',
            'contact' => 'ข้อมูลการติดต่อ', 'contact.email' => 'อีเมลบริษัท', 'contact.work_phone' => 'เบอร์ที่ทำงาน',
            'contact.personal_email' => 'อีเมลส่วนตัว', 'contact.personal_phone' => 'เบอร์มือถือ', 'contact.line_id' => 'LINE ID',
            'addresses' => 'ที่อยู่', 'addresses.current' => 'ที่อยู่ปัจจุบัน', 'addresses.current.country' => 'ประเทศ',
            'addresses.*.address_line' => 'บ้านเลขที่ หมู่ ซอย ถนน', 'addresses.*.subdistrict' => 'แขวง / ตำบล',
            'addresses.*.district' => 'เขต / อำเภอ', 'addresses.*.province' => 'จังหวัด', 'addresses.*.postal_code' => 'รหัสไปรษณีย์',
            'emergency_contacts' => 'ผู้ติดต่อกรณีฉุกเฉิน', 'emergency_contacts.*.first_name' => 'ชื่อผู้ติดต่อกรณีฉุกเฉิน',
            'emergency_contacts.*.last_name' => 'นามสกุลผู้ติดต่อกรณีฉุกเฉิน', 'emergency_contacts.*.relationship' => 'ความสัมพันธ์',
            'emergency_contacts.*.phone' => 'เบอร์โทรผู้ติดต่อกรณีฉุกเฉิน',
            'employment' => 'ข้อมูลการจ้างงาน', 'employment.company_id' => 'บริษัท', 'employment.position_id' => 'ตำแหน่งงาน',
            'employment.team_id' => 'ทีม', 'employment.location_id' => 'จุดลงเวลา', 'employment.work_place' => 'สถานที่ทำงาน', 'employment.require_attendance' => 'เงื่อนไขการลงเวลา', 'employment.job_level' => 'ระดับตำแหน่ง',
            'employment.start_date' => 'วันเริ่มงาน', 'employment.supervisor_id' => 'ประธานเจ้าหน้าที่บริหาร', 'employment.calendar_id' => 'ปฏิทินวันหยุด',
            'employment.employee_type' => 'ประเภทพนักงาน', 'employment.employment_type' => 'ประเภทการจ้าง',
            'employment.manpower_type' => 'ประเภทกำลังคน', 'employment.contract_end_date' => 'วันสิ้นสุดสัญญาจ้าง',
            'employment.license_no' => 'เลขที่ใบขับขี่', 'employment.work_in_time' => 'เวลาเข้างาน',
            'employment.work_out_time' => 'เวลาออกงาน', 'employment.role_code' => 'role ของบัญชี',
            'employment.internship_end_date' => 'วันสิ้นสุดการฝึกงาน',
            'employment.internship_end_mode' => 'วิธีกำหนดวันสิ้นสุดการฝึกงาน',
        ];
    }
}
