<?php

namespace App\Support\Employees;

/**
 * ตัวเลือกของฟอร์มพนักงาน 3 หน้า (Feature 3) ตามค่าใน er-diagram.md
 * เก็บเป็นรหัสภาษาอังกฤษในฐานข้อมูล และส่งชื่อภาษาไทยให้หน้าจอผ่าน GET /employees/options เพื่อให้ 2 ฝั่งใช้รายการเดียวกัน
 */
class EmployeeOptions
{
    public const NATIONALITY_TYPES = ['thai' => 'คนไทย', 'foreign' => 'ชาวต่างชาติ'];

    public const TITLE_PREFIXES = ['นาย' => 'นาย', 'นาง' => 'นาง', 'นางสาว' => 'นางสาว', 'Mr.' => 'Mr.', 'Ms.' => 'Ms.', 'Mrs.' => 'Mrs.'];

    public const GENDERS = ['male' => 'ชาย', 'female' => 'หญิง', 'other' => 'อื่น ๆ'];

    /** 5 ระดับเดียวกับตาราง Role ใน Feature 1 (er-diagram.md EMPLOYEE_ORG.job_level) */
    public const JOB_LEVELS = [
        'ceo' => 'ประธานเจ้าหน้าที่บริหาร / CEO',
        'director' => 'ผู้อำนวยการ / Director',
        'manager' => 'ผู้จัดการ / Manager',
        'team_lead' => 'หัวหน้าทีม / Team Lead',
        'staff' => 'พนักงาน',
    ];

    public const EMPLOYEE_TYPES = [
        'permanent' => 'พนักงานประจำ',
        'part_time' => 'พนักงานพาร์ตไทม์',
        'probationary' => 'พนักงานทดลองงาน',
        'intern' => 'นักศึกษาฝึกงาน',
        'contract' => 'พนักงานสัญญาจ้าง',
    ];

    public const EMPLOYMENT_TYPES = ['hourly' => 'รายชั่วโมง', 'daily' => 'รายวัน', 'monthly' => 'รายเดือน'];

    /** ประเภทการจ้างงานของฟอร์มนักศึกษาฝึกงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569) เก็บในคอลัมน์ EMPLOYMENT.employment_type เดียวกัน */
    public const INTERN_EMPLOYMENT_TYPES = ['paid' => 'ได้รับค่าจ้าง', 'unpaid' => 'ไม่ได้รับค่าจ้าง'];

    public const MANPOWER_TYPES = ['new' => 'ใหม่', 'replacement' => 'ทดแทน'];

    /** สถานที่ทำงาน (EMPLOYEE_ORG.work_place) · office แสดงเป็นชื่อบริษัทที่สังกัดบนหน้าจอ */
    public const WORK_PLACES = ['office' => 'บริษัทที่สังกัด', 'wfh' => 'Work From Home'];

    public const END_REASONS = [
        'resigned' => 'ลาออก',
        'contract_end' => 'สิ้นสุดสัญญาจ้าง',
        'probation_failed' => 'ไม่ผ่านทดลองงาน',
        'terminated' => 'เลิกจ้าง',
    ];

    /** @return array<string, list<array{value: string, label: string}>> */
    public static function all(): array
    {
        $lists = [
            'nationality_types' => self::NATIONALITY_TYPES,
            'title_prefixes' => self::TITLE_PREFIXES,
            'genders' => self::GENDERS,
            'job_levels' => self::JOB_LEVELS,
            'employee_types' => self::EMPLOYEE_TYPES,
            'employment_types' => self::EMPLOYMENT_TYPES,
            'intern_employment_types' => self::INTERN_EMPLOYMENT_TYPES,
            'manpower_types' => self::MANPOWER_TYPES,
            'end_reasons' => self::END_REASONS,
            'work_places' => self::WORK_PLACES,
        ];

        return array_map(
            fn (array $list) => array_map(fn ($value, $label) => ['value' => (string) $value, 'label' => $label], array_keys($list), $list),
            $lists,
        );
    }

    /**
     * ประเภทพนักงานที่เลือกได้จากช่องประเภทพนักงาน (ไม่รวมนักศึกษาฝึกงาน · 21 ธ.ค. 2569)
     * นักศึกษาฝึกงานมาจากฟอร์มเพิ่มนักศึกษาฝึกงาน หรือการแปลงประเภทเท่านั้น เพราะต้องเปลี่ยน role และคำนวณวันฝึกงานพร้อมกัน
     *
     * @return list<string>
     */
    public static function regularEmployeeTypes(): array
    {
        return array_values(array_diff(array_keys(self::EMPLOYEE_TYPES), ['intern']));
    }

    public static function label(array $list, ?string $value): ?string
    {
        return $value === null ? null : ($list[$value] ?? $value);
    }

    /** ชื่อประเภทการจ้างงาน ทั้งแบบพนักงานทั่วไปและแบบนักศึกษาฝึกงาน */
    public static function employmentTypeLabel(?string $value): ?string
    {
        return self::label(self::EMPLOYMENT_TYPES + self::INTERN_EMPLOYMENT_TYPES, $value);
    }
}
