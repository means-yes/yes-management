<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** ER: PATCH_NOTE_READ · บัญชีใดอ่านรายการอัปเดตใดแล้ว (Feature 16 · 18 ธ.ค. 2569) */
class PatchNoteRead extends Model
{
    public $timestamps = false;

    protected $fillable = ['patch_note_id', 'user_id', 'read_at'];

    protected function casts(): array
    {
        return ['read_at' => 'datetime'];
    }

    public function patchNote(): BelongsTo
    {
        return $this->belongsTo(PatchNote::class);
    }
}
