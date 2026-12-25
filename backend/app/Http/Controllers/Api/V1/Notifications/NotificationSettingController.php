<?php

namespace App\Http\Controllers\Api\V1\Notifications;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Company;
use App\Models\NotificationChannel;
use App\Models\NotificationSetting;
use App\Models\Role;
use App\Models\SystemSetting;
use App\Models\Team;
use App\Models\User;
use App\Support\AuditTrail;
use App\Support\Notifications\Notifier;
use App\Support\Notifications\SlackClient;
use App\Support\Notifications\SlackException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * กติกาและช่องทางแจ้งเตือนของบริษัท (Feature 11 · ADR-0008)
 * กติกา: HR, Admin (บริษัทตน) และ Super admin · การเชื่อมต่อ Slack: Super admin เท่านั้น (ตรวจที่ route)
 */
class NotificationSettingController extends Controller
{
    public function show(Request $request, int $company): JsonResponse
    {
        return response()->json(['data' => $this->present($this->company($request->user(), $company))]);
    }

    /** รายชื่อที่เลือกปิดการแจ้งเตือนรายบุคคลได้ · roles รวม LEAD ของหัวหน้าทีมที่บัญชีเป็น role อื่น เพราะได้รับคำขอของทีมด้วย */
    public function recipients(Request $request, int $company): JsonResponse
    {
        $target = $this->company($request->user(), $company);
        $leadIds = Team::query()->where('company_id', $target->id)->whereNotNull('lead_employee_id')->pluck('lead_employee_id')->flip();
        $users = Notifier::candidates($target->id)->loadMissing(['employee.profile', 'employee.user', 'employee.org.company']);

        return response()->json(['data' => $users->map(fn (User $user) => [
            'id' => $user->id,
            'name' => $user->employee?->displayName() ?: $user->email,
            'employee_code' => $user->employee?->employee_code,
            'email' => $user->email,
            'company_name' => $user->employee?->org?->company?->name,
            'roles' => array_values(array_unique(array_filter([
                $user->roleCode(),
                $user->employee_id !== null && $leadIds->has($user->employee_id) ? Role::LEAD : null,
            ]))),
        ])->values()]);
    }

    public function update(Request $request, int $company, string $event): JsonResponse
    {
        $target = $this->company($request->user(), $company);
        $roles = NotificationSetting::selectableRoles($event);
        // role ที่ไม่อยู่ในขั้นอนุมัติแล้วยังส่งกลับมาได้ เพื่อคงค่าไว้ใช้เมื่อกลับเข้าขั้น แต่ต้องมี role ที่แสดงอยู่อย่างน้อย 1
        $shown = NotificationSetting::shownRoles($event);
        $needsShownRole = function (string $attribute, mixed $value, \Closure $fail) use ($shown) {
            if (is_array($value) && array_intersect($shown, $value) === []) {
                $fail('กรุณาเลือกผู้รับอย่างน้อย 1 บทบาท');
            }
        };
        // รายชื่อที่บันทึกไว้แล้วส่งกลับมาได้เสมอ แม้บัญชีนั้นถูกปิดหรือย้ายบริษัทภายหลัง
        $excludable = $request->filled('excluded_user_ids')
            ? Notifier::candidates($target->id)->pluck('id')->merge(NotificationSetting::rule($target->id, $event)->excludedUserIds())->all()
            : [];

        $data = $request->validate([
            'enabled' => ['required', 'boolean'],
            'channels' => ['required', 'array', 'min:1'],
            'channels.*' => ['distinct', Rule::in(NotificationSetting::CHANNELS)],
            'recipient_roles' => $roles === [] ? ['prohibited'] : ['required', 'array', 'min:1', $needsShownRole],
            'recipient_roles.*' => ['distinct', Rule::in($roles)],
            'excluded_user_ids' => ['sometimes', 'present', 'array'],
            'excluded_user_ids.*' => ['integer', Rule::in($excludable)],
            'lead_time' => $event === NotificationSetting::BIRTHDAY ? ['required', 'integer', 'min:0', 'max:60'] : ['prohibited'],
        ], [
            'channels.required' => 'กรุณาเลือกอย่างน้อย 1 ช่องทาง',
            'channels.min' => 'กรุณาเลือกอย่างน้อย 1 ช่องทาง',
            'recipient_roles.required' => 'กรุณาเลือกผู้รับอย่างน้อย 1 บทบาท',
            'recipient_roles.min' => 'กรุณาเลือกผู้รับอย่างน้อย 1 บทบาท',
            'excluded_user_ids.*' => 'มีบัญชีที่เลือกไม่ได้ในบริษัทนี้ กรุณาเลือกจากรายชื่ออีกครั้ง',
            'lead_time.*' => 'กรุณาระบุจำนวนวันล่วงหน้าเป็นจำนวนเต็มระหว่าง 0 ถึง 60',
        ]);
        if (array_key_exists('excluded_user_ids', $data)) {
            // เก็บแบบเดียวเสมอ (เรียง ไม่ซ้ำ · ว่าง = NULL) เพื่อไม่ให้การบันทึกค่าเดิมเกิดแถวใน Audit Log
            $data['excluded_user_ids'] = collect($data['excluded_user_ids'])->map(fn ($id) => (int) $id)->unique()->sort()->values()->all() ?: null;
        }

        DB::transaction(function () use ($request, $target, $event, $data) {
            $rule = NotificationSetting::rule($target->id, $event);
            $old = $rule->only(array_keys($data));
            $rule->fill($data);
            if (! $rule->isDirty()) {
                return;
            }
            $rule->save();
            AuditTrail::record($request->user(), AuditTrail::UPDATE, 'NOTIFICATION_SETTING', $rule->id,
                ['event' => $event] + $old, ['event' => $event] + $data, $target->id);
        });

        return response()->json(['data' => $this->present($target), 'message' => 'บันทึกกติกาการแจ้งเตือนเรียบร้อยแล้ว']);
    }

    /** access_token ว่าง = คงค่าเดิม · remove_token = ลบ · ไม่บันทึก token ลง Audit Log */
    public function updateSlack(Request $request, int $company): JsonResponse
    {
        $target = $this->company($request->user(), $company);
        $data = $request->validate([
            'enabled' => ['required', 'boolean'],
            'target' => ['required', Rule::in(NotificationChannel::TARGETS)],
            'destination_id' => ['nullable', 'string', 'regex:/^[CG][A-Z0-9]{7,30}$/'],
            'access_token' => ['nullable', 'string', 'max:255', 'regex:/^xoxb-[A-Za-z0-9-]+$/'],
            'remove_token' => ['sometimes', 'boolean'],
        ], [
            'destination_id.regex' => 'Channel ID ไม่ถูกต้อง ต้องขึ้นต้นด้วย C หรือ G เช่น C0123456789',
            'access_token.regex' => 'Bot token ไม่ถูกต้อง ต้องขึ้นต้นด้วย xoxb-',
        ]);

        $config = NotificationChannel::slackFor($target->id);
        $isNew = ! $config->exists;
        $fields = ['enabled', 'target', 'destination_id'];
        $old = $config->only($fields);
        $config->fill(['enabled' => $data['enabled'], 'target' => $data['target'], 'destination_id' => $data['destination_id'] ?? null]);
        $tokenChanged = filled($data['access_token'] ?? null) || ($data['remove_token'] ?? false);
        if ($tokenChanged) {
            $config->access_token = $data['access_token'] ?? null;
        }

        if ($config->enabled && ! $config->isConfigured()) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', array_filter([
                'access_token' => blank($config->access_token) ? ['กรุณาระบุ Bot token ก่อนเปิดใช้งาน'] : null,
                'destination_id' => $config->target === NotificationChannel::GROUP && blank($config->destination_id)
                    ? ['กรุณาระบุ Channel ID ก่อนเปิดใช้งาน'] : null,
            ]));
        }

        DB::transaction(function () use ($request, $target, $config, $isNew, $fields, $old, $tokenChanged) {
            $config->save();
            $new = $config->only($fields);
            if ($isNew || $tokenChanged || $new !== $old) {
                AuditTrail::record($request->user(), $isNew ? AuditTrail::CREATE : AuditTrail::UPDATE, 'NOTIFICATION_CHANNEL', $config->id,
                    $isNew ? null : ['channel' => $config->channel] + $old,
                    ['channel' => $config->channel] + $new + ['token_changed' => $tokenChanged], $target->id);
            }
        });

        return response()->json(['data' => $this->present($target), 'message' => 'บันทึกการเชื่อมต่อ Slack เรียบร้อยแล้ว']);
    }

    /** ส่งข้อความทดสอบด้วยค่าที่บันทึกไว้ · รายบุคคลส่งถึงผู้กดเอง */
    public function testSlack(Request $request, int $company): JsonResponse
    {
        $target = $this->company($request->user(), $company);
        $config = NotificationChannel::slackFor($target->id);
        if (! $config->isConfigured()) {
            throw new ApiException(422, 'SLACK_NOT_CONFIGURED', 'กรุณาบันทึกการเชื่อมต่อ Slack ให้ครบก่อนทดสอบส่ง');
        }

        try {
            SlackClient::send($config, $request->user()->email, 'ข้อความทดสอบจากระบบ Yes Attendance');
        } catch (SlackException $e) {
            throw new ApiException(422, 'SLACK_SEND_FAILED', self::slackMessage($e->reason));
        }

        return response()->json(['message' => 'ส่งข้อความทดสอบไปยัง Slack เรียบร้อยแล้ว']);
    }

    private static function slackMessage(string $reason): string
    {
        return match ($reason) {
            'invalid_auth', 'not_authed', 'token_revoked', 'token_expired', 'account_inactive' => 'Bot token ใช้งานไม่ได้ กรุณาตรวจสอบ token ใน Slack App',
            'missing_scope' => 'Slack App ยังไม่มีสิทธิ์ที่จำเป็น กรุณาเพิ่ม chat:write, users:read และ users:read.email แล้วติดตั้ง App ใหม่',
            'channel_not_found' => 'ไม่พบช่อง Slack กรุณาตรวจสอบ Channel ID และเชิญ bot เข้าช่องนั้น',
            'not_in_channel' => 'bot ยังไม่อยู่ในช่องนี้ กรุณาเชิญ bot เข้าช่องก่อน',
            'is_archived' => 'ช่อง Slack นี้ถูกเก็บถาวรแล้ว',
            'users_not_found' => 'ไม่พบบัญชี Slack ที่ใช้อีเมลเดียวกับบัญชีของท่านในระบบ',
            default => "Slack ไม่รับข้อความ ({$reason}) กรุณาลองใหม่อีกครั้ง",
        };
    }

    private function company(User $actor, int $id): Company
    {
        return Company::query()->visibleTo($actor)->findOrFail($id);
    }

    /** @return array<string, mixed> ไม่ส่ง token กลับ ส่งเฉพาะว่าตั้งค่าแล้วหรือไม่ */
    private function present(Company $company): array
    {
        $setting = SystemSetting::forCompany($company->id);
        $slack = NotificationChannel::slackFor($company->id);

        return [
            'company' => ['id' => $company->id, 'name' => $company->name],
            'rules' => NotificationSetting::allFor($company->id)->map(function (NotificationSetting $rule) use ($setting) {
                [$column, $unit] = NotificationSetting::SYSTEM_LEAD[$rule->event] ?? [null, 'days'];
                $value = $column !== null ? $setting?->{$column} : $rule->lead_time;

                return [
                    'event' => $rule->event,
                    'enabled' => $rule->enabled,
                    'channels' => $rule->channels,
                    'recipient_roles' => $rule->recipient_roles,
                    'excluded_user_ids' => $rule->excludedUserIds(),
                    'selectable_roles' => NotificationSetting::shownRoles($rule->event),
                    'personal' => in_array($rule->event, NotificationSetting::PERSONAL_EVENTS, true),
                    // null = ส่งทันทีเมื่อเกิดเหตุการณ์ · editable = false อ่านจากตั้งค่าระบบ
                    'lead' => $value === null ? null : ['value' => $value, 'unit' => $unit, 'editable' => $column === null],
                ];
            })->all(),
            'slack' => [
                'enabled' => $slack->enabled,
                'target' => $slack->target,
                'destination_id' => $slack->destination_id,
                'has_token' => $slack->getRawOriginal('access_token') !== null,
            ],
        ];
    }
}
