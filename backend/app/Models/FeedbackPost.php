<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Facades\DB;

/**
 * ER: FEEDBACK_POST · กระทู้ในกระดานข้อเสนอแนะ (Feature 15 · ผู้ดูแลโครงการตัดสิน 17 ธ.ค. 2569)
 * กระดานเดียวใช้ร่วมกันทั้ง 2 บริษัท จึงไม่มี scope แยกบริษัท (ข้อยกเว้นของ ADR-0006 ชั้นที่ 2)
 */
class FeedbackPost extends Model
{
    public const CATEGORIES = ['bug', 'feature', 'ui', 'general'];

    /** ค่าที่บันทึกเมื่อไม่ระบุหมวดหมู่ (หน้าจอไม่จำแนกแล้ว · ผู้ใช้สั่ง 24 ธ.ค. 2569) */
    public const DEFAULT_CATEGORY = 'general';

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

    /** บัญชีที่เปิดอ่านกระทู้นี้แล้ว (ER: FEEDBACK_POST_READ · 21 ธ.ค. 2569) */
    public function reads(): HasMany
    {
        return $this->hasMany(FeedbackPostRead::class);
    }

    /** กระทู้ที่บัญชีนี้ยังไม่เคยเปิดอ่าน */
    public function scopeUnreadBy(Builder $query, User $user): Builder
    {
        return $query->whereDoesntHave('reads', fn (Builder $q) => $q->where('user_id', $user->id));
    }

    /** บันทึกว่าบัญชีนี้อ่านกระทู้แล้ว · อ่านซ้ำไม่เปลี่ยนเวลาที่อ่านครั้งแรก */
    public function markReadBy(User $user): void
    {
        DB::table('feedback_post_reads')->insertOrIgnore([
            'feedback_post_id' => $this->id, 'user_id' => $user->id, 'read_at' => now(),
        ]);
    }

    public static function isModerator(User $user): bool
    {
        return $user->hasRole(...self::MODERATOR_ROLES);
    }
}
