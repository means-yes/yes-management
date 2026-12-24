<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * ER: NOTIFICATION (Feature 11) · ประวัติการแจ้งเตือน 1 แถวต่อผู้รับและช่องทาง
 * ชื่อ Model ไม่ใช้ Notification เพื่อไม่ให้สับสนกับ database channel ของ Laravel ซึ่งโครงการไม่ใช้
 */
class NotificationLog extends Model
{
    public const QUEUED = 'queued';

    public const SENT = 'sent';

    public const FAILED = 'failed';

    public const STATUSES = [self::QUEUED, self::SENT, self::FAILED];

    protected $table = 'notifications';

    protected $fillable = [
        'company_id', 'setting_id', 'user_id', 'employee_id', 'event', 'channel', 'subject',
        'ref_type', 'ref_id', 'status', 'error', 'dedupe_key', 'sent_at',
    ];

    protected function casts(): array
    {
        return ['sent_at' => 'datetime', 'ref_id' => 'integer'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    /** ผู้ให้บริการรับข้อความแล้ว · ไม่ทับแถวที่บันทึกว่าส่งไม่สำเร็จ */
    public static function markSent(int $id): void
    {
        static::query()->whereKey($id)->where('status', self::QUEUED)->update(['status' => self::SENT, 'sent_at' => now()]);
    }

    /** error เป็นรหัสสั้นเท่านั้น ไม่เก็บข้อความดิบจากผู้ให้บริการ เพราะอาจมีข้อมูลบัญชีผู้ส่ง */
    public static function markFailed(int $id, string $error): void
    {
        static::query()->whereKey($id)->where('status', self::QUEUED)
            ->update(['status' => self::FAILED, 'error' => mb_substr($error, 0, 100)]);
    }
}
