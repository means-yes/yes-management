<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** ER: FEEDBACK_POST_READ · บัญชีใดเปิดอ่านกระทู้ข้อเสนอแนะใดแล้ว (Feature 15 · 21 ธ.ค. 2569) */
class FeedbackPostRead extends Model
{
    public $timestamps = false;

    protected $fillable = ['feedback_post_id', 'user_id', 'read_at'];

    protected function casts(): array
    {
        return ['read_at' => 'datetime'];
    }
}
