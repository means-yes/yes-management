<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * ER: ATTACHMENT · ไฟล์แนบของใบลา หรือรูปหลักฐานของคำขอแก้เวลาหรือคำขอออกก่อนเวลา (มีค่า FK อย่างใดอย่างหนึ่ง)
 * เก็บใน storage ส่วนตัวแบบเข้ารหัส และไม่ส่งที่เก็บไฟล์ออกทาง API
 */
class Attachment extends Model
{
    public $timestamps = false;

    protected $fillable = ['leave_request_id', 'time_correction_id', 'early_leave_request_id', 'file_url', 'original_name', 'uploaded_at'];

    protected $hidden = ['file_url'];

    protected function casts(): array
    {
        return ['uploaded_at' => 'datetime'];
    }

    public function leaveRequest(): BelongsTo
    {
        return $this->belongsTo(LeaveRequest::class);
    }

    public function timeCorrection(): BelongsTo
    {
        return $this->belongsTo(TimeCorrection::class);
    }

    public function earlyLeaveRequest(): BelongsTo
    {
        return $this->belongsTo(EarlyLeaveRequest::class);
    }
}
