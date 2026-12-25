<?php

namespace App\Support\Notifications;

use App\Models\NotificationChannel;
use App\Models\NotificationLog;
use App\Models\NotificationSetting;
use App\Models\Role;
use App\Models\User;
use App\Notifications\SystemNotification;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Notifications\Notification;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Notification as Notify;

/**
 * ตัวส่งแจ้งเตือนกลาง (Feature 11 · ADR-0008): อ่านกติกาของบริษัท บันทึกประวัติ แล้วส่งเข้า queue แยกต่อผู้รับและช่องทาง
 * บริษัทที่ใช้คือบริษัทของพนักงานในเรื่องนั้น ไม่ใช่ของผู้รับ
 */
class Notifier
{
    /**
     * @param  iterable<User>  $users
     * @param  (callable(): Notification)|null  $mail  อีเมลเฉพาะเรื่องที่มีอยู่เดิม (ต้องใช้ TracksDelivery) · null = แม่แบบกลาง
     * @return int จำนวนรายการที่เข้า queue
     */
    public static function send(string $event, int $companyId, iterable $users, NotificationMessage $message, ?callable $mail = null): int
    {
        $rule = NotificationSetting::rule($companyId, $event);
        if (! $rule->enabled) {
            return 0;
        }

        $users = collect($users)->unique('id');
        // ปิดรายบุคคลมีผลเฉพาะที่ส่งถึงตัว · ข้อความเข้าช่องของบริษัทยังส่งตามเดิม เพราะไม่ได้ส่งถึงผู้ใดโดยเฉพาะ
        $individuals = $users->whereNotIn('id', $rule->excludedUserIds());
        $count = 0;

        $slackTarget = in_array(NotificationSetting::SLACK, $rule->channels, true) ? self::slackTarget($event, $companyId, $message) : null;

        // Slack ส่งเรื่องนี้ไม่ได้ (ปิดอยู่ หรือห้ามเข้าช่องของบริษัท) ต้องส่งอีเมลแทน แม้กติกาเลือก Slack อย่างเดียว
        if ($slackTarget === null || in_array(NotificationSetting::EMAIL, $rule->channels, true)) {
            foreach ($individuals as $user) {
                $count += self::deliver($rule, $user, $message, NotificationSetting::EMAIL, $mail);
            }
        }

        if ($slackTarget === NotificationChannel::INDIVIDUAL) {
            foreach ($individuals as $user) {
                $count += self::deliver($rule, $user, $message, NotificationSetting::SLACK);
            }
        } elseif ($slackTarget === NotificationChannel::GROUP && $users->isNotEmpty()) {
            $count += self::deliver($rule, null, $message, NotificationSetting::SLACK);
        }

        return $count;
    }

    /** ปลายทาง Slack ที่ใช้กับเรื่องนี้ได้ · null = Slack ส่งเรื่องนี้ไม่ได้ */
    private static function slackTarget(string $event, int $companyId, NotificationMessage $message): ?string
    {
        $slack = NotificationChannel::slackFor($companyId);
        // token ที่ถอดรหัสไม่ได้ต้องไม่ทำให้อีเมลหยุด
        if (! rescue(fn () => $slack->isReady(), false)) {
            return null;
        }
        if ($slack->target === NotificationChannel::GROUP
            && (! $message->groupSafe || in_array($event, NotificationSetting::PERSONAL_EVENTS, true))) {
            return null;
        }

        return $slack->target;
    }

    private static function deliver(NotificationSetting $rule, ?User $user, NotificationMessage $message, string $channel, ?callable $mail = null): int
    {
        $dedupeKey = $message->dedupeKey === null ? null : implode(':', [$message->dedupeKey, $channel, $user?->id ?? 'group']);
        if ($dedupeKey !== null && NotificationLog::query()->where('dedupe_key', $dedupeKey)->exists()) {
            return 0;
        }

        try {
            $log = NotificationLog::create([
                'company_id' => $rule->company_id,
                'setting_id' => $rule->id,
                'user_id' => $user?->id,
                'employee_id' => $message->employeeId,
                'event' => $rule->event,
                'channel' => $channel,
                'subject' => $message->subject,
                'ref_type' => $message->refType,
                'ref_id' => $message->refId,
                'status' => NotificationLog::QUEUED,
                'dedupe_key' => $dedupeKey,
            ]);
        } catch (UniqueConstraintViolationException) {
            // scheduler 2 ตัวส่งพร้อมกัน ตัวที่บันทึกก่อนเป็นผู้ส่ง
            return 0;
        }

        $notification = $mail !== null ? $mail() : new SystemNotification($rule->company_id, $message, $channel);
        $notification->tracked($log->id);

        try {
            $user !== null
                ? $user->notify($notification)
                : Notify::route(SlackChannel::class, 'group')->notify($notification);
        } catch (\Throwable $e) {
            // เข้า queue ไม่ได้ (หรือ queue แบบ sync ส่งไม่สำเร็จ) ต้องไม่หยุดผู้รับคนถัดไป
            report($e);
            NotificationLog::markFailed($log->id, $e instanceof SlackException ? $e->reason : 'delivery_failed');
        }

        return 1;
    }

    /**
     * บัญชีที่ใช้งานได้ตาม role · Super admin รับเรื่องของทุกบริษัท คนอื่นรับเฉพาะบริษัทของตน (ADR-0006 ชั้นที่ 2)
     *
     * @param  list<string>  $roles
     * @return Collection<int, User>
     */
    public static function usersWithRoles(int $companyId, array $roles): Collection
    {
        $companyRoles = array_values(array_diff($roles, [Role::SUPER_ADMIN]));

        return self::usable()
            ->where(fn (Builder $q) => $q
                ->when(in_array(Role::SUPER_ADMIN, $roles, true), fn (Builder $w) => $w->orWhereHas('role', fn (Builder $r) => $r->where('code', Role::SUPER_ADMIN)))
                ->orWhere(fn (Builder $w) => $w
                    ->whereHas('role', fn (Builder $r) => $r->whereIn('code', $companyRoles))
                    ->whereHas('employee.org', fn (Builder $o) => $o->where('company_id', $companyId))))
            ->with(['role', 'employee.org'])
            ->orderBy('id')
            ->get();
    }

    /** ผู้ที่อาจได้รับแจ้งเตือนของบริษัทนี้: บัญชีที่ใช้งานได้ทุก role ของบริษัท และ Super admin ทุกคน @return Collection<int, User> */
    public static function candidates(int $companyId): Collection
    {
        return self::usersWithRoles($companyId, Role::query()->pluck('code')->all());
    }

    /** @return Builder<User> */
    public static function usable(): Builder
    {
        return User::query()->where('is_active', true)->whereNotNull('password');
    }
}
