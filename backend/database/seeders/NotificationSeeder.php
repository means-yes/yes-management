<?php

namespace Database\Seeders;

use App\Models\Company;
use App\Models\NotificationSetting;
use App\Models\Role;
use Illuminate\Database\Seeder;

/**
 * กติกาแจ้งเตือนเริ่มต้น (Feature 11 · ADR-0008) · เป็นที่เดียวที่ใส่ค่าเริ่มต้นได้ การส่งต้องอ่านจากฐานข้อมูลเท่านั้น
 * recipient_roles ว่าง = ผู้รับตายตัว (เจ้าของเรื่อง) · lead_time มีเฉพาะวันเกิด เรื่องอื่นอ่านจาก SYSTEM_SETTING
 */
class NotificationSeeder extends Seeder
{
    public const DEFAULTS = [
        NotificationSetting::CHECK_IN_REMINDER => ['recipient_roles' => [], 'lead_time' => null],
        NotificationSetting::PENDING_APPROVAL => ['recipient_roles' => [Role::SUPER_ADMIN, Role::ADMIN, Role::HR, Role::LEAD], 'lead_time' => null],
        NotificationSetting::REQUEST_RESULT => ['recipient_roles' => [], 'lead_time' => null],
        NotificationSetting::APPROVAL_DEADLINE => ['recipient_roles' => [Role::SUPER_ADMIN, Role::ADMIN, Role::HR, Role::LEAD], 'lead_time' => null],
        NotificationSetting::PRE_PROBATION_DUE => ['recipient_roles' => [Role::HR], 'lead_time' => null],
        NotificationSetting::PROBATION_DUE => ['recipient_roles' => [Role::HR], 'lead_time' => null],
        NotificationSetting::INTERNSHIP_DUE => ['recipient_roles' => [Role::HR], 'lead_time' => null],
        NotificationSetting::BIRTHDAY => ['recipient_roles' => [Role::HR, Role::SUPER_ADMIN], 'lead_time' => 2],
    ];

    public const COMMON = ['enabled' => true, 'channels' => [NotificationSetting::EMAIL]];

    public function run(): void
    {
        foreach (Company::query()->pluck('id') as $companyId) {
            NotificationSetting::allFor($companyId);
        }
    }
}
