<?php

use Database\Seeders\SettingsSeeder;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * ลำดับขั้นอนุมัติที่ Super admin ตั้งได้ (ผู้ใช้สั่ง 25 ธ.ค. 2569 · ADR-0009)
 * - approval_flows: 1 แถวต่อประเภทคำขอ ใช้ร่วมกันทุกบริษัท · steps = ลำดับขั้น แต่ละขั้นเป็นรายการผู้อนุมัติ (LEAD / HR / ADMIN / SA)
 * - step_approvals ของตารางคำขอ = ขั้นที่ผ่านแล้ว (อนุมัติในฐานะใด โดยใคร เมื่อใด) ใช้คำนวณขั้นที่รออยู่จากค่าล่าสุดเสมอ
 *   NULL = ยังไม่ผ่านขั้นใด หรือเป็นคำขอเดิมซึ่งอ่านจาก lead_approved_at และ hr_approved_at (HasApprovalSteps)
 * ใส่ค่าเริ่มต้นที่นี่ด้วย เพราะเซิร์ฟเวอร์จริงไม่ได้รัน seeder · ค่าเริ่มต้นเท่ากับกติกาเดิมทุกประเภท
 */
return new class extends Migration
{
    private const REQUEST_TABLES = ['leave_requests', 'time_corrections', 'early_leave_requests', 'asset_requests', 'resignation_requests'];

    public function up(): void
    {
        Schema::create('approval_flows', function (Blueprint $table) {
            $table->id();
            $table->string('request_type', 30)->unique();
            $table->json('steps');
            $table->timestamps();
        });

        foreach (SettingsSeeder::APPROVAL_FLOW_DEFAULTS as $type => $steps) {
            DB::table('approval_flows')->insert([
                'request_type' => $type, 'steps' => json_encode($steps), 'created_at' => now(), 'updated_at' => now(),
            ]);
        }

        foreach (self::REQUEST_TABLES as $name) {
            Schema::table($name, fn (Blueprint $table) => $table->json('step_approvals')->nullable()->after('status'));
        }
    }

    public function down(): void
    {
        foreach (self::REQUEST_TABLES as $name) {
            Schema::table($name, fn (Blueprint $table) => $table->dropColumn('step_approvals'));
        }
        Schema::dropIfExists('approval_flows');
    }
};
