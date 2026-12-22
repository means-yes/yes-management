<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** ER: EMPLOYEE_PROFILE · ฟอร์มหน้า 1 · เลขบัตรประชาชนและหนังสือเดินทางเข้ารหัสด้วย APP_KEY */
class EmployeeProfile extends Model
{
    public const THAI = 'thai';

    public const FOREIGN = 'foreign';

    /** ห้ามนำค่าเหล่านี้ไปแสดงเต็มหรือบันทึกลง AUDIT_LOG */
    public const SENSITIVE = ['national_id', 'passport_no'];

    protected $fillable = [
        'employee_id', 'nationality_type', 'nationality', 'title_prefix', 'first_name_th', 'last_name_th', 'first_name_en', 'last_name_en',
        'nickname_th', 'nickname_en', 'birth_date', 'gender', 'national_id', 'national_id_hash', 'passport_no',
    ];

    protected $hidden = ['national_id', 'national_id_hash', 'passport_no'];

    protected function casts(): array
    {
        return [
            'birth_date' => 'date:Y-m-d',
            'national_id' => 'encrypted',
            'passport_no' => 'encrypted',
        ];
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    /**
     * ชื่อที่แสดงทั้งระบบ: คำนำหน้า + ชื่อไทย · ไม่มีชื่อไทย (ชาวต่างชาติ) ใช้คำนำหน้า + ชื่ออังกฤษ
     * ไม่มีทั้งสองภาษาคืนค่าว่าง ไม่คืนคำนำหน้าลำพัง (บัค 22 ธ.ค. 2569 แสดงแค่ "Mr." · test-plan E14)
     */
    public function fullNameTh(): string
    {
        $thai = trim("{$this->first_name_th} {$this->last_name_th}");
        if ($thai !== '') {
            return trim("{$this->title_prefix}{$thai}");
        }
        $english = trim("{$this->first_name_en} {$this->last_name_en}");

        return $english === '' ? '' : trim("{$this->title_prefix} {$english}");
    }
}
