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
        'employee_id', 'nationality_type', 'title_prefix', 'first_name_th', 'last_name_th', 'first_name_en', 'last_name_en',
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

    public function fullNameTh(): string
    {
        return trim("{$this->title_prefix}{$this->first_name_th} {$this->last_name_th}");
    }
}
