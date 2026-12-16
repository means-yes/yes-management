<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * ฟอร์มเพิ่มพนักงานไม่บังคับกรอกทุกช่อง (ตกลง 16 ธ.ค. 2569 · feature-summary.md Feature 3)
 * ช่องที่ไม่มีค่าตั้งต้นที่เหมาะสมจึงรับค่าว่าง แล้วค่อยกลับมาเติมที่หน้าแก้ไขพนักงาน
 * ช่องที่ระบบใช้คำนวณ (สัญชาติ ประเภทพนักงาน วันเริ่มงาน เวลาเข้า-ออกงาน) ยังไม่รับค่าว่าง Backend เติมค่าตั้งต้นให้ (EmployeeValidator)
 */
return new class extends Migration
{
    /** @var array<string, array<string, string>> ตาราง => [คอลัมน์ => ชนิด:ความยาว] */
    private const COLUMNS = [
        'employee_profiles' => [
            'title_prefix' => 'string:20', 'first_name_th' => 'string:255', 'last_name_th' => 'string:255',
            'first_name_en' => 'string:255', 'last_name_en' => 'string:255', 'birth_date' => 'date', 'gender' => 'string:10',
        ],
        'employee_contacts' => ['personal_email' => 'string:255', 'personal_phone' => 'string:30'],
        'employee_addresses' => [
            'address_line' => 'text', 'subdistrict' => 'string:100', 'district' => 'string:100',
            'province' => 'string:100', 'postal_code' => 'string:20',
        ],
        'emergency_contacts' => [
            'first_name' => 'string:255', 'last_name' => 'string:255', 'relationship' => 'string:100', 'phone' => 'string:30',
        ],
    ];

    public function up(): void
    {
        $this->alter(nullable: true);
    }

    public function down(): void
    {
        // คืนเป็นไม่รับค่าว่าง: เติมค่าแทนที่ก่อน มิฉะนั้นแถวที่เป็น null จะทำให้ migration ล้ม
        foreach (self::COLUMNS as $table => $columns) {
            foreach ($columns as $column => $type) {
                DB::table($table)->whereNull($column)->update([$column => $type === 'date' ? '1900-01-01' : '']);
            }
        }
        $this->alter(nullable: false);
    }

    private function alter(bool $nullable): void
    {
        foreach (self::COLUMNS as $table => $columns) {
            Schema::table($table, function (Blueprint $blueprint) use ($columns, $nullable) {
                foreach ($columns as $column => $type) {
                    [$kind, $length] = array_pad(explode(':', $type), 2, null);
                    $definition = match ($kind) {
                        'string' => $blueprint->string($column, (int) $length),
                        'text' => $blueprint->text($column),
                        'date' => $blueprint->date($column),
                    };
                    $definition->nullable($nullable)->change();
                }
            });
        }
    }
};
