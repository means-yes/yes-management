<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** ER: APPROVAL_LOG (Feature 7) · request_type = leave / time_correction / asset / early_leave · action = approve / reject / ask_reason */
class ApprovalLog extends Model
{
    public const TYPE_LEAVE = 'leave';

    public const TYPE_TIME_CORRECTION = 'time_correction';

    public const TYPE_ASSET = 'asset';

    /** คำขอออกก่อนเวลา (Feature 4 · 16 ธ.ค. 2569) */
    public const TYPE_EARLY_LEAVE = 'early_leave';

    /** คำขอลาออก (Feature 3 · 18 ธ.ค. 2569) อนุมัติได้เฉพาะ Super admin */
    public const TYPE_RESIGNATION = 'resignation';

    public const APPROVE = 'approve';

    public const REJECT = 'reject';

    public const ASK_REASON = 'ask_reason';

    public $timestamps = false;

    protected $fillable = ['actor_id', 'request_type', 'request_id', 'action', 'comment', 'acted_at'];

    protected function casts(): array
    {
        return ['acted_at' => 'datetime', 'request_id' => 'integer'];
    }

    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }

    public function scopeFor(Builder $query, string $type, int $id): Builder
    {
        return $query->where('request_type', $type)->where('request_id', $id);
    }

    /** ความเห็นล่าสุดของผู้อนุมัติที่พนักงานต้องเห็น (ปฏิเสธ หรือขอเหตุผลเพิ่ม) */
    public static function latestComment(string $type, int $id): ?string
    {
        return static::for($type, $id)->whereIn('action', [self::REJECT, self::ASK_REASON])
            ->whereNotNull('comment')->orderByDesc('id')->value('comment');
    }
}
