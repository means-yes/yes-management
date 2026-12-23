<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** ER: COMPANY_LOGO · โลโก้ 1 รูปต่อบริษัท ใช้ในหัวอีเมลที่ระบบส่งออก (Feature 2 · 23 ธ.ค. 2569) */
class CompanyLogo extends Model
{
    protected $fillable = ['company_id', 'version', 'mime', 'content'];

    protected $hidden = ['content'];

    protected function casts(): array
    {
        return ['content' => 'encrypted'];
    }

    /** version เปลี่ยนทุกครั้งที่ตั้งโลโก้ใหม่ เบราว์เซอร์จึงแสดงรูปใหม่ทันที */
    public function url(): string
    {
        return "/api/v1/companies/{$this->company_id}/logo?v={$this->version}";
    }
}
