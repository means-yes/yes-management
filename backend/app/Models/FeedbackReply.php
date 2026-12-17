<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** ER: FEEDBACK_REPLY · คำตอบในกระทู้ข้อเสนอแนะ (Feature 15 · 17 ธ.ค. 2569) */
class FeedbackReply extends Model
{
    protected $fillable = ['feedback_post_id', 'author_id', 'body'];

    public function post(): BelongsTo
    {
        return $this->belongsTo(FeedbackPost::class, 'feedback_post_id');
    }

    public function author(): BelongsTo
    {
        return $this->belongsTo(User::class, 'author_id');
    }
}
