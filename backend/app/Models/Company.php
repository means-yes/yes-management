<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

// ER: COMPANY · บริษัทแต่ละ branch บันทึกครั้งเดียวแล้วเลือกใช้ซ้ำในหน้า 3 ของฟอร์มพนักงาน
class Company extends Model
{
    use HasFactory;

    protected $fillable = [
        'name', 'branch', 'address', 'phone', 'email', 'email_primary_color',
        // ปรับแต่งอีเมลส่งออก (App\Support\Mail\EmailTheme)
        'email_button_color', 'email_button_text_color', 'email_header_text_color', 'email_background_color', 'email_text_color',
        'email_header_align', 'email_header_content', 'email_logo_size', 'email_button_shape', 'email_button_width',
        'email_font_size', 'email_contact', 'email_sender_name', 'email_signature', 'email_footer_text',
    ];

    /** โลโก้ ไม่โหลดตัวรูป (content) เพราะใช้สร้าง URL ในรายการเท่านั้น */
    public function logo(): HasOne
    {
        return $this->hasOne(CompanyLogo::class)->select(['id', 'company_id', 'version']);
    }

    public function employeeOrgs(): HasMany
    {
        return $this->hasMany(EmployeeOrg::class);
    }

    public function positions(): HasMany
    {
        return $this->hasMany(Position::class);
    }

    public function teams(): HasMany
    {
        return $this->hasMany(Team::class);
    }

    public function officeLocations(): HasMany
    {
        return $this->hasMany(OfficeLocation::class);
    }

    public function systemSetting(): HasOne
    {
        return $this->hasOne(SystemSetting::class);
    }

    /** ADR-0006 ชั้นที่ 2: Super admin เห็นทุกบริษัท คนอื่นเห็นเฉพาะบริษัทที่ตนสังกัด */
    public function scopeVisibleTo(Builder $query, User $actor): Builder
    {
        if ($actor->isSuperAdmin()) {
            return $query;
        }

        return $query->whereKey($actor->companyId() ?? 0);
    }

    public function label(): string
    {
        return "{$this->name} — {$this->branch}";
    }
}
