<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** ER: USER_AVATAR · รูปโปรไฟล์ 1 รูปต่อบัญชี ตัวรูปเข้ารหัสในฐานข้อมูล (Feature 1 · 23 ธ.ค. 2569) */
class UserAvatar extends Model
{
    protected $fillable = ['user_id', 'version', 'content'];

    protected $hidden = ['content'];

    protected function casts(): array
    {
        return ['content' => 'encrypted'];
    }

    /** version เปลี่ยนทุกครั้งที่ตั้งรูปใหม่ เบราว์เซอร์จึงแสดงรูปใหม่ทันที */
    public function url(): string
    {
        return "/api/v1/avatars/{$this->version}";
    }

    /** URL รูปของบัญชี · ยังไม่ตั้งรูป = null */
    public static function urlFor(int $userId): ?string
    {
        return static::query()->select(['id', 'version'])->firstWhere('user_id', $userId)?->url();
    }
}
