<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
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
        'nickname_th', 'nickname_en', 'university_name', 'birth_date', 'gender', 'national_id', 'national_id_hash', 'passport_no',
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
     * ค้นชื่อพนักงานทั้งไทยและอังกฤษ (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan NS1) ใช้ร่วมกันทุกช่องค้นหาที่ค้นจากชื่อพนักงาน
     * ชื่อ นามสกุล ชื่อเล่น ทั้งสองภาษา และชื่อเต็มแบบมีเว้นวรรค ("สมชาย ใจดี", "John Smith") · ตัด % และ _ ออกจากความหมายพิเศษของ LIKE
     */
    public function scopeMatchingName(Builder $query, string $term): Builder
    {
        $like = self::likeTerm($term);

        return $query->where(fn (Builder $q) => $q
            ->where('first_name_th', 'like', $like)->orWhere('last_name_th', 'like', $like)
            ->orWhere('first_name_en', 'like', $like)->orWhere('last_name_en', 'like', $like)
            ->orWhere('nickname_th', 'like', $like)->orWhere('nickname_en', 'like', $like)
            ->orWhereRaw("CONCAT_WS(' ', first_name_th, last_name_th) LIKE ?", [$like])
            ->orWhereRaw("CONCAT_WS(' ', first_name_en, last_name_en) LIKE ?", [$like]));
    }

    /** คำค้นสำหรับ LIKE: ตัดช่องว่างหัวท้าย และ escape % _ \ ให้ค้นตามตัวอักษร */
    public static function likeTerm(string $term): string
    {
        return '%'.addcslashes(trim($term), '%_\\').'%';
    }

    /** คำนำหน้าไทยกับอังกฤษที่คู่กัน (ตรงกับ frontend/src/utils/titleGender.js) */
    public const PREFIX_TH_TO_EN = ['นาย' => 'Mr.', 'นาง' => 'Mrs.', 'นางสาว' => 'Ms.'];

    /**
     * บันทึกคำนำหน้าให้ตรงกับสัญชาติเสมอ: ไทยใช้ นาย / นาง / นางสาว · ต่างชาติใช้ Mr. / Mrs. / Ms.
     * (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan NK2) ไม่พึ่งฟอร์มหน้าจออย่างเดียว เพราะกรอกด่วนหรือ API อาจส่งค่าไม่ตรงมา
     */
    protected static function booted(): void
    {
        static::saving(function (self $profile): void {
            $profile->title_prefix = self::prefixInLanguage($profile->title_prefix, $profile->nationality_type === self::FOREIGN);
        });
    }

    /** แปลงคำนำหน้าเป็นภาษาที่ต้องการ ค่าที่ไม่อยู่ในตารางคงเดิม */
    public static function prefixInLanguage(?string $prefix, bool $english): ?string
    {
        $map = $english ? self::PREFIX_TH_TO_EN : array_flip(self::PREFIX_TH_TO_EN);

        return $prefix === null ? null : ($map[$prefix] ?? $prefix);
    }

    /**
     * ชื่อที่แสดงทั้งระบบ: คำนำหน้า + ชื่อไทย · ไม่มีชื่อไทย (ชาวต่างชาติ) ใช้คำนำหน้า + ชื่ออังกฤษ
     * คำนำหน้าตามภาษาของชื่อที่แสดง: ชื่อไทยใช้ "นาย" ชื่ออังกฤษใช้ "Mr." (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan NK2)
     * ไม่มีทั้งสองภาษาคืนค่าว่าง ไม่คืนคำนำหน้าลำพัง (บัค 22 ธ.ค. 2569 แสดงแค่ "Mr." · test-plan E14)
     */
    public function fullNameTh(): string
    {
        $thai = trim("{$this->first_name_th} {$this->last_name_th}");
        if ($thai !== '') {
            return trim(self::prefixInLanguage($this->title_prefix, false).$thai);
        }
        $english = trim("{$this->first_name_en} {$this->last_name_en}");

        return $english === '' ? '' : trim(self::prefixInLanguage($this->title_prefix, true).' '.$english);
    }
}
