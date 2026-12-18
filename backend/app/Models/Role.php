<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Role extends Model
{
    use HasFactory;

    public const SUPER_ADMIN = 'SA';

    public const ADMIN = 'ADMIN';

    public const HR = 'HR';

    public const LEAD = 'LEAD';

    public const EMPLOYEE = 'EMP';

    /** ลำดับ role จากสูงไปต่ำ ใช้เรียงหน้าบัญชีผู้ใช้และหน้ารายชื่อพนักงาน (ผู้ใช้สั่ง 18 ธ.ค. 2569 · test-plan UL2, EO1) */
    public const RANK = [self::SUPER_ADMIN, self::ADMIN, self::HR, self::LEAD, self::EMPLOYEE];

    protected $fillable = ['code', 'name'];

    /**
     * SQL ของลำดับ role (1 = สูงสุด) จาก role_id ในคอลัมน์ที่ระบุ · ไม่มีบัญชีหรือไม่มี role = 9 (อยู่ท้ายสุด)
     * ใช้ subquery แทน join เพื่อไม่ให้ select และ paginate ของ query หลักเปลี่ยน
     */
    public static function rankSql(string $roleIdColumn): string
    {
        $cases = collect(self::RANK)->map(fn (string $code, int $i) => "WHEN '{$code}' THEN ".($i + 1))->implode(' ');

        return "COALESCE((SELECT CASE roles.code {$cases} END FROM roles WHERE roles.id = {$roleIdColumn}), 9)";
    }

    public function users(): HasMany
    {
        return $this->hasMany(User::class);
    }
}
