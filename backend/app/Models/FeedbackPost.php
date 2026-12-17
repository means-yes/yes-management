<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * ER: FEEDBACK_POST · กระทู้ในกระดานข้อเสนอแนะ (Feature 15 · ผู้ดูแลโครงการตัดสิน 17 ธ.ค. 2569)
 * กระดานเดียวใช้ร่วมกันทั้ง 2 บริษัท จึงไม่มี scope แยกบริษัท (ข้อยกเว้นของ ADR-0006 ชั้นที่ 2)
 */
class FeedbackPost extends Model
{
    public const CATEGORIES = ['bug', 'feature', 'ui', 'general'];

    public const OPEN = 'open';

    public const IN_PROGRESS = 'in_progress';

    public const RESOLVED = 'resolved';

    public const CLOSED = 'closed';

    public const STATUSES = [self::OPEN, self::IN_PROGRESS, self::RESOLVED, self::CLOSED];

    /** role ที่ดูแลกระทู้: เปลี่ยนสถานะ ปักหมุด ลบของผู้อื่น และตอบในกระทู้ที่ปิดแล้ว */
    public const MODERATOR_ROLES = [Role::SUPER_ADMIN, Role::ADMIN, Role::HR];

    protected $fillable = ['author_id', 'category', 'status', 'is_pinned', 'title', 'body'];

    protected function casts(): array
    {
        return ['is_pinned' => 'boolean'];
    }

    public function author(): BelongsTo
    {
        return $this->belongsTo(User::class, 'author_id');
    }

    public function replies(): HasMany
    {
        return $this->hasMany(FeedbackReply::class);
    }

    public static function isModerator(User $user): bool
    {
        return $user->hasRole(...self::MODERATOR_ROLES);
    }
}
