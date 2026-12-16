<?php

namespace App\Support\Employees;

use App\Models\Employee;
use App\Models\EmployeeProfile;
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
 * ตอนแก้ (มี $existing) เลขบัตร หนังสือเดินทาง และใบขับขี่ไม่บังคับ ถ้าไม่ส่งมาจะคงค่าเดิม เพราะ API ไม่ส่งเลขเต็มให้หน้าจอ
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
        if ($mode === self::MODE_CREATE) {
            $input = self::applyCreateDefaults($input, $actor);
        }
        $rules = [];
        foreach ($steps as $step) {
            $rules += match ($step) {
                1 => self::profileRules($input, $mode, $existing),
                2 => self::contactRules($mode, $existing),
                3 => self::employmentRules($input, $actor, $mode),
            };
        }

        $validator = Validator::make($input, $rules, self::messages(), self::attributes());
        $validator->after(fn (ValidatorInstance $v) => self::crossChecks($v, $input, $steps, $mode, $existing));

        return $validator->validate();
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
    private static function applyCreateDefaults(array $input, User $actor): array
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
        $fill('employment.employee_type', 'probationary');
        $fill('employment.employment_type', 'monthly');
        $fill('employment.manpower_type', 'new');
        $fill('employment.start_date', now('Asia/Bangkok')->toDateString());

        $setting = SystemSetting::forCompany((int) data_get($input, 'employment.company_id'));
        if ($setting !== null) {
            $fill('employment.work_in_time', substr((string) $setting->work_start, 0, 5));
            $fill('employment.work_out_time', substr((string) $setting->work_end, 0, 5));
        }

        // ที่อยู่และผู้ติดต่อฉุกเฉินที่ทุกช่องว่าง = ไม่มีข้อมูล ไม่ต้องสร้างแถว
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

    private static function profileRules(array $input, string $mode, ?Employee $existing): array
    {
        $nationality = data_get($input, 'profile.nationality_type');
        $stored = $existing?->profile;
        // ตอนแก้ บังคับกรอกเลขเฉพาะเมื่อยังไม่เคยมีเลขของสัญชาตินั้น (เช่น เปลี่ยนจากต่างชาติเป็นคนไทย)
        // ตอนเพิ่มไม่บังคับ (16 ธ.ค. 2569) ช่องว่างกลับมาเติมที่หน้าแก้ไขพนักงานได้
        $needsId = $nationality === EmployeeProfile::THAI && $mode !== self::MODE_CREATE && $stored?->national_id === null;
        $needsPassport = $nationality === EmployeeProfile::FOREIGN && $mode !== self::MODE_CREATE && $stored?->passport_no === null;
        $req = $mode === self::MODE_CREATE ? 'nullable' : 'required';

        return [
            'profile' => [$req, 'array'],
            'profile.nationality_type' => ['required', Rule::in(array_keys(EmployeeOptions::NATIONALITY_TYPES))],
            'profile.title_prefix' => [$req, Rule::in(array_keys(EmployeeOptions::TITLE_PREFIXES))],
            'profile.first_name_th' => [$req, 'string', 'max:100'],
            'profile.last_name_th' => [$req, 'string', 'max:100'],
            'profile.first_name_en' => [$req, 'string', 'max:100'],
            'profile.last_name_en' => [$req, 'string', 'max:100'],
            'profile.nickname_th' => ['nullable', 'string', 'max:50'],
            'profile.nickname_en' => ['nullable', 'string', 'max:50'],
            'profile.birth_date' => [$req, 'date_format:Y-m-d', 'before:today', 'after:1900-01-01'],
            'profile.gender' => [$req, Rule::in(array_keys(EmployeeOptions::GENDERS))],
            'profile.national_id' => [$needsId ? 'required' : 'nullable', 'regex:/^\d{13}$/'],
            'profile.passport_no' => [$needsPassport ? 'required' : 'nullable', 'regex:/^[A-Z0-9]{6,20}$/'],
        ];
    }

    private static function contactRules(string $mode, ?Employee $existing): array
    {
        $create = $mode === self::MODE_CREATE;
        $req = $create ? 'nullable' : 'required';
        $address = fn (string $presence) => [
            'address_line' => [$presence, 'string', 'max:500'],
            'subdistrict' => [$presence, 'string', 'max:100'],
            'district' => [$presence, 'string', 'max:100'],
            'province' => [$presence, 'string', 'max:100'],
            'postal_code' => [$presence, 'string', 'max:20'],
        ];
        $rules = [
            'contact' => [$req, 'array'],
            // ตอนเพิ่ม อีเมลบริษัทว่างได้ ระบบจะยังไม่สร้างบัญชีและไม่ส่งอีเมลเชิญ (EmployeeWriter::create)
            'contact.email' => [
                $req, 'email:rfc', 'max:255',
                Rule::unique('users', 'email')->ignore($existing?->user?->id),
            ],
            'contact.work_phone' => ['nullable', 'string', 'max:50'],
            'contact.personal_email' => [$req, 'email:rfc', 'max:255'],
            'contact.personal_phone' => [$req, 'regex:/^[0-9+\-\s()]{8,20}$/'],
            'contact.line_id' => ['nullable', 'string', 'max:100'],
            'addresses' => [$req, 'array'],
            'addresses.current' => [$req, 'array'],
            'addresses.current.country' => [$create ? 'required_with:addresses.current' : 'required', 'nullable', 'string', 'max:100'],
            // ทะเบียนบ้านไม่บังคับ เพราะพนักงานต่างชาติอาจไม่มีทะเบียนบ้านในไทย
            'addresses.registered' => ['nullable', 'array'],
            'emergency_contacts' => $create ? ['nullable', 'array', 'max:3'] : ['required', 'array', 'min:1', 'max:3'],
            'emergency_contacts.*.first_name' => [$req, 'string', 'max:100'],
            'emergency_contacts.*.last_name' => [$req, 'string', 'max:100'],
            'emergency_contacts.*.relationship' => [$req, 'string', 'max:100'],
            'emergency_contacts.*.phone' => [$req, 'regex:/^[0-9+\-\s()]{8,20}$/'],
        ];
        foreach ($address($create ? 'nullable' : 'required') as $field => $rule) {
            $rules["addresses.current.{$field}"] = $rule;
        }
        foreach ($address($create ? 'nullable' : 'required_with:addresses.registered') as $field => $rule) {
            $rules["addresses.registered.{$field}"] = $rule;
        }

        return $rules;
    }

    private static function employmentRules(array $input, User $actor, string $mode): array
    {
        $companyId = (int) data_get($input, 'employment.company_id');
        $inCompany = fn (string $table) => Rule::exists($table, 'id')->where('company_id', $companyId);
        // ADR-0006 ชั้นที่ 2: HR และ Admin เพิ่มพนักงานได้เฉพาะบริษัทตน
        $companyRule = $actor->isSuperAdmin() ? Rule::exists('companies', 'id') : Rule::in([$actor->companyId()]);

        return [
            'employment' => ['required', 'array'],
            'employment.company_id' => ['required', 'integer', $companyRule],
            'employment.position_id' => [$mode === self::MODE_CREATE ? 'nullable' : 'required', 'integer', $inCompany('positions')],
            'employment.team_id' => ['nullable', 'integer', $inCompany('teams')],
            // ไม่บังคับแล้ว เพราะ check in ได้ทุกจุดของบริษัท · ยังรับค่าจากหน้าเว็บรุ่นเก่าได้แต่ไม่เก็บ (EmployeeWriter)
            'employment.location_id' => ['nullable', 'integer', $inCompany('office_locations')],
            'employment.work_place' => ['nullable', Rule::in(array_keys(EmployeeOptions::WORK_PLACES))],
            'employment.job_level' => [$mode === self::MODE_CREATE ? 'nullable' : 'required', Rule::in(array_keys(EmployeeOptions::JOB_LEVELS))],
            'employment.start_date' => ['required', 'date_format:Y-m-d'],
            'employment.supervisor_id' => ['nullable', 'integer'],
            'employment.calendar_id' => ['nullable', 'integer', $inCompany('holiday_calendars')],
            'employment.employee_type' => ['required', Rule::in(array_keys(EmployeeOptions::EMPLOYEE_TYPES))],
            'employment.employment_type' => ['required', Rule::in(array_keys(EmployeeOptions::EMPLOYMENT_TYPES))],
            'employment.manpower_type' => ['required', Rule::in(array_keys(EmployeeOptions::MANPOWER_TYPES))],
            'employment.contract_end_date' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:employment.start_date'],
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
    private static function crossChecks(ValidatorInstance $v, array $input, array $steps, string $mode, ?Employee $existing): void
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
        }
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
                $v->errors()->add('employment.supervisor_id', 'ผู้บังคับบัญชาต้องเป็นพนักงานที่ยังทำงานอยู่ในบริษัทเดียวกัน และไม่ใช่ตัวพนักงานเอง');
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
            'prohibited' => 'แก้ role ที่หน้าบัญชีผู้ใช้และ Role แทน',
            'contact.email.unique' => 'อีเมลบริษัทนี้มีบัญชีอยู่แล้ว',
            'profile.national_id.required' => 'กรุณาระบุเลขบัตรประชาชนสำหรับพนักงานคนไทย',
            'profile.national_id.regex' => 'เลขบัตรประชาชนต้องเป็นตัวเลข 13 หลัก',
            'profile.passport_no.required' => 'กรุณาระบุเลขหนังสือเดินทางสำหรับพนักงานชาวต่างชาติ',
            'profile.passport_no.regex' => 'เลขหนังสือเดินทางต้องเป็นตัวอักษรภาษาอังกฤษหรือตัวเลข 6–20 ตัว',
            'profile.birth_date.before' => 'วันเกิดต้องก่อนวันนี้',
            'profile.birth_date.after' => 'วันเกิดไม่ถูกต้อง',
            'regex' => 'รูปแบบ:attributeไม่ถูกต้อง',
            'emergency_contacts.min' => 'กรุณาระบุผู้ติดต่อกรณีฉุกเฉินอย่างน้อย 1 คน',
            'emergency_contacts.max' => 'ระบุผู้ติดต่อกรณีฉุกเฉินได้ไม่เกิน 3 คน',
            'employment.company_id.in' => 'เพิ่มพนักงานได้เฉพาะบริษัทของท่าน',
            'employment.company_id.required' => 'กรุณาเลือกบริษัท เพราะบัญชีของท่านไม่ได้สังกัดบริษัทใด',
            'employment.role_code.in' => 'role ของพนักงานใหม่เลือกได้เฉพาะ Employee หรือ Lead',
            'employment.contract_end_date.after_or_equal' => 'วันสิ้นสุดสัญญาต้องไม่ก่อนวันเริ่มงาน',
            'employment.work_out_time.after' => 'เวลาออกงานต้องหลังเวลาเข้างาน',
        ];
    }

    private static function attributes(): array
    {
        return [
            'profile' => 'ข้อมูลพนักงาน', 'profile.nationality_type' => 'สัญชาติ', 'profile.title_prefix' => 'คำนำหน้า',
            'profile.first_name_th' => 'ชื่อภาษาไทย', 'profile.last_name_th' => 'นามสกุลภาษาไทย',
            'profile.first_name_en' => 'ชื่อภาษาอังกฤษ', 'profile.last_name_en' => 'นามสกุลภาษาอังกฤษ',
            'profile.nickname_th' => 'ชื่อเล่นภาษาไทย', 'profile.nickname_en' => 'ชื่อเล่นภาษาอังกฤษ',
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
            'employment.team_id' => 'ทีม', 'employment.location_id' => 'จุดลงเวลา', 'employment.work_place' => 'สถานที่ทำงาน', 'employment.job_level' => 'ระดับตำแหน่ง',
            'employment.start_date' => 'วันเริ่มงาน', 'employment.supervisor_id' => 'ผู้บังคับบัญชา', 'employment.calendar_id' => 'ปฏิทินวันหยุด',
            'employment.employee_type' => 'ประเภทพนักงาน', 'employment.employment_type' => 'ประเภทการจ้าง',
            'employment.manpower_type' => 'ประเภทกำลังคน', 'employment.contract_end_date' => 'วันสิ้นสุดสัญญาจ้าง',
            'employment.license_no' => 'เลขที่ใบขับขี่', 'employment.work_in_time' => 'เวลาเข้างาน',
            'employment.work_out_time' => 'เวลาออกงาน', 'employment.role_code' => 'role ของบัญชี',
        ];
    }
}
