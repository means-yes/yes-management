<?php

namespace App\Models;

use Database\Seeders\NotificationSeeder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Collection;

/** ER: NOTIFICATION_SETTING (Feature 11 · ADR-0008) · กติกาแจ้งเตือนแยกตามบริษัทและเหตุการณ์ อ่านทุกครั้งที่ส่ง ไม่มี cache */
class NotificationSetting extends Model
{
    public const CHECK_IN_REMINDER = 'check_in_reminder';

    public const PENDING_APPROVAL = 'pending_approval';

    public const REQUEST_RESULT = 'request_result';

    public const APPROVAL_DEADLINE = 'approval_deadline';

    public const PRE_PROBATION_DUE = 'pre_probation_due';

    public const PROBATION_DUE = 'probation_due';

    public const INTERNSHIP_DUE = 'internship_due';

    public const BIRTHDAY = 'birthday';

    public const EMAIL = 'email';

    public const SLACK = 'slack';

    public const CHANNELS = [self::EMAIL, self::SLACK];

    /** เรื่องส่วนตัวของผู้รับ ห้ามส่งเข้าช่องของบริษัท (บังคับใน Notifier) */
    public const PERSONAL_EVENTS = [self::CHECK_IN_REMINDER, self::REQUEST_RESULT];

    /** เวลาล่วงหน้าที่อ่านจาก SYSTEM_SETTING ที่เดียว · event => [คอลัมน์, หน่วย] */
    public const SYSTEM_LEAD = [
        self::CHECK_IN_REMINDER => ['reminder_minutes', 'minutes'],
        self::APPROVAL_DEADLINE => ['approval_deadline_days', 'days'],
        self::PRE_PROBATION_DUE => ['pre_probation_alert_days', 'days'],
        self::PROBATION_DUE => ['probation_alert_days', 'days'],
        self::INTERNSHIP_DUE => ['internship_alert_days', 'days'],
    ];

    protected $fillable = ['company_id', 'event', 'recipient_roles', 'excluded_user_ids', 'lead_time', 'enabled', 'channels'];

    /** NULL = ไม่ปิดผู้ใด (อ่านผ่าน excludedUserIds) */
    protected $attributes = ['excluded_user_ids' => null];

    protected function casts(): array
    {
        return [
            'company_id' => 'integer',
            'recipient_roles' => 'array',
            'excluded_user_ids' => 'array',
            'lead_time' => 'integer',
            'enabled' => 'boolean',
            'channels' => 'array',
        ];
    }

    /** กติกาของบริษัท · ยังไม่มีแถว (บริษัทใหม่ หรือเพิ่งเพิ่มเหตุการณ์) สร้างจากค่าเริ่มต้นใน seeder */
    public static function rule(int $companyId, string $event): self
    {
        return static::query()->firstOrCreate(
            ['company_id' => $companyId, 'event' => $event],
            NotificationSeeder::DEFAULTS[$event] + NotificationSeeder::COMMON,
        );
    }

    /** @return list<int> บัญชีที่ปิดไม่ให้ได้รับเรื่องนี้ (บังคับใน Notifier) */
    public function excludedUserIds(): array
    {
        return $this->excluded_user_ids ?? [];
    }

    /** @return Collection<int, self> เรียงตามลำดับใน seeder */
    public static function allFor(int $companyId): Collection
    {
        return collect(self::events())->map(fn (string $event) => self::rule($companyId, $event));
    }

    /** @return list<string> */
    public static function events(): array
    {
        return array_keys(NotificationSeeder::DEFAULTS);
    }

    /**
     * role ที่หน้าจอแสดงให้เลือก · เรื่องคำขออนุมัติแสดงเฉพาะ role ที่อยู่ในขั้นอนุมัติของคำขออย่างน้อย 1 ประเภท (APPROVAL_FLOW · ADR-0009)
     *
     * @return list<string>
     */
    public static function shownRoles(string $event): array
    {
        $roles = self::selectableRoles($event);
        if (! in_array($event, [self::PENDING_APPROVAL, self::APPROVAL_DEADLINE], true)) {
            return $roles;
        }

        $approvers = collect(ApprovalFlow::allSteps())
            ->flatMap(fn (array $steps) => array_merge(...$steps) ?: [Role::SUPER_ADMIN]) // ไม่มีขั้น = Super admin อนุมัติ
            // กำหนดอนุมัติสิ้นเดือนนับคำขอที่ค้างทุกขั้นให้ Super admin เสมอ (AwaitingApprovals)
            ->when($event === self::APPROVAL_DEADLINE, fn (Collection $c) => $c->push(Role::SUPER_ADMIN))
            ->all();

        return array_values(array_intersect($roles, $approvers));
    }

    /** @return list<string> role ที่เลือกเป็นผู้รับได้ · ว่าง = ผู้รับตายตัว */
    public static function selectableRoles(string $event): array
    {
        return match (true) {
            in_array($event, self::PERSONAL_EVENTS, true) => [],
            in_array($event, [self::PENDING_APPROVAL, self::APPROVAL_DEADLINE], true) => [Role::SUPER_ADMIN, Role::ADMIN, Role::HR, Role::LEAD],
            default => [Role::SUPER_ADMIN, Role::ADMIN, Role::HR],
        };
    }
}
