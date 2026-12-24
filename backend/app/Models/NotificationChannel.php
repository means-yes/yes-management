<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** ER: NOTIFICATION_CHANNEL (Feature 11 · ADR-0008) · การเชื่อมต่อช่องทางภายนอกของบริษัท (ตอนนี้มี Slack) */
class NotificationChannel extends Model
{
    public const GROUP = 'group';

    public const INDIVIDUAL = 'individual';

    public const TARGETS = [self::GROUP, self::INDIVIDUAL];

    protected $fillable = ['company_id', 'channel', 'enabled', 'target', 'access_token', 'destination_id'];

    protected $hidden = ['access_token'];

    protected $attributes = ['enabled' => false, 'target' => self::GROUP];

    protected function casts(): array
    {
        return ['company_id' => 'integer', 'enabled' => 'boolean', 'access_token' => 'encrypted'];
    }

    public static function slackFor(int $companyId): self
    {
        return static::query()->firstOrNew(['company_id' => $companyId, 'channel' => NotificationSetting::SLACK]);
    }

    /** ใส่ค่าครบพอที่จะส่งได้ (ไม่ดูสวิตช์เปิดใช้งาน เพื่อให้ทดสอบส่งก่อนเปิดได้) */
    public function isConfigured(): bool
    {
        return filled($this->access_token) && ($this->target === self::INDIVIDUAL || filled($this->destination_id));
    }

    public function isReady(): bool
    {
        return $this->enabled && $this->isConfigured();
    }
}
