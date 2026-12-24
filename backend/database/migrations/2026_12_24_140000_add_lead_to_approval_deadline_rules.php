<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * เพิ่ม Lead เป็นผู้รับอีเมลเตือนก่อนถึงกำหนดอนุมัติสิ้นเดือน ในกติกาของบริษัทที่มีอยู่แล้ว (ผู้ใช้สั่ง 24 ธ.ค. 2569 · test-plan NT10)
 * บริษัทที่ยังไม่มีแถวใช้ค่าเริ่มต้นใหม่จาก NotificationSeeder::DEFAULTS
 */
return new class extends Migration
{
    public function up(): void
    {
        $this->change(fn (array $roles) => in_array('LEAD', $roles, true) ? $roles : [...$roles, 'LEAD']);
    }

    public function down(): void
    {
        $this->change(fn (array $roles) => array_values(array_diff($roles, ['LEAD'])));
    }

    private function change(callable $callback): void
    {
        foreach (DB::table('notification_settings')->where('event', 'approval_deadline')->get(['id', 'recipient_roles']) as $rule) {
            DB::table('notification_settings')->where('id', $rule->id)
                ->update(['recipient_roles' => json_encode($callback(json_decode($rule->recipient_roles, true) ?? []))]);
        }
    }
};
