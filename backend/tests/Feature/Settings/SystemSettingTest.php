<?php

namespace Tests\Feature\Settings;

use App\Models\AuditLog;
use App\Models\SystemSetting;
use Tests\Feature\Organization\OrganizationTestCase;

/** Feature 14 · กติกาทั้งบริษัท (test-plan S1, S2, S4) */
class SystemSettingTest extends OrganizationTestCase
{
    /** @return array<string, int|string> */
    private function rules(array $overrides = []): array
    {
        return array_merge([
            'checkin_open_time' => '08:30',
            'work_start' => '09:30',
            'late_threshold' => '09:40',
            'half_day_split' => '12:30',
            'work_end' => '18:30',
            'late_count_limit' => 3,
            'reminder_minutes' => 10,
            'approval_deadline_days' => 3,
            'pre_probation_days' => 15,
            'pre_probation_alert_days' => 5,
            'probation_days' => 119,
            'probation_alert_days' => 20,
            'leave_hours_per_day' => 8,
            'upcoming_alert_days' => 7,
        ], $overrides);
    }

    public function test_only_super_admin_can_access_settings(): void
    {
        foreach (['admin', 'hr', 'lead', 'emp'] as $key) {
            $this->as($key)->getJson('/api/v1/system-settings')->assertForbidden();
            $this->as($key)->putJson("/api/v1/system-settings/{$this->companyA->id}", $this->rules())->assertForbidden();
            // รายการประเภทลาอ่านได้ทุก role (หน้ากติกาวันลาและฟอร์มยื่นใบลา · 10 ธ.ค. 2569) แต่เพิ่มและแก้ได้เฉพาะ Super admin
            $this->as($key)->getJson('/api/v1/leave-types')->assertOk();
            $this->as($key)->postJson('/api/v1/leave-types', ['name' => 'ลาบวช', 'default_days' => 15, 'team_overlap_ok' => true])->assertForbidden();
        }
        $this->assertSame(0, SystemSetting::count());
    }

    public function test_company_without_settings_is_listed_and_can_be_configured(): void
    {
        $this->as('sa')->getJson('/api/v1/system-settings')->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.configured', false)
            ->assertJsonPath('data.0.work_start', null);

        $this->as('sa')->putJson("/api/v1/system-settings/{$this->companyA->id}", $this->rules())
            ->assertOk()
            ->assertJsonPath('data.configured', true)
            ->assertJsonPath('data.work_start', '09:30')
            ->assertJsonPath('data.late_threshold', '09:40');

        $log = AuditLog::where('target_table', 'SYSTEM_SETTING')->sole();
        $this->assertSame('create', $log->action);
        $this->assertSame($this->companyA->id, $log->company_id);
        // บริษัทอื่นยังไม่ถูกสร้างค่าให้เอง เพราะระบบห้ามเติมค่าเริ่มต้นนอก seed
        $this->assertNull(SystemSetting::forCompany($this->companyB->id));
    }

    /** S5 · template กติกาเริ่มต้น (24 ธ.ค. 2569): ส่งครบทุกช่อง บันทึกได้ทันที และการเปิดดูไม่สร้างค่าให้บริษัทเอง */
    public function test_s5_template_is_complete_and_can_be_saved_as_is(): void
    {
        $response = $this->as('sa')->getJson('/api/v1/system-settings')->assertOk()
            ->assertJsonPath('data.0.configured', false)
            ->assertJsonPath('data.0.late_grace_seconds', null);
        $template = $response->json('meta.template');

        $this->assertEqualsCanonicalizing(SystemSetting::RULE_FIELDS, array_keys($template));
        foreach ($this->rules(['late_grace_seconds' => 59, 'internship_days' => 120, 'internship_alert_days' => 20, 'wifi_alert_from' => '07:00']) as $field => $value) {
            $this->assertSame($value, $template[$field], $field);
        }
        $this->assertSame(0, SystemSetting::count());

        $this->as('sa')->putJson("/api/v1/system-settings/{$this->companyB->id}", $template)->assertOk()
            ->assertJsonPath('data.configured', true)
            ->assertJsonPath('data.probation_days', 119);
        $this->assertNull(SystemSetting::forCompany($this->companyA->id));
    }

    public function test_s1_updated_value_is_used_immediately(): void
    {
        $this->as('sa')->putJson("/api/v1/system-settings/{$this->companyA->id}", $this->rules())->assertOk();
        $this->assertSame(3, SystemSetting::forCompany($this->companyA->id)->late_count_limit);

        $this->as('sa')->putJson("/api/v1/system-settings/{$this->companyA->id}", $this->rules(['late_count_limit' => 4]))->assertOk();

        $this->assertSame(4, SystemSetting::forCompany($this->companyA->id)->late_count_limit);
        $log = AuditLog::where('target_table', 'SYSTEM_SETTING')->where('action', 'update')->sole();
        $this->assertSame(['late_count_limit' => 3], $log->old_values);
        $this->assertSame(['late_count_limit' => 4], $log->new_values);
    }

    public function test_s2_value_read_before_update_is_not_reused(): void
    {
        $this->as('sa')->putJson("/api/v1/system-settings/{$this->companyA->id}", $this->rules())->assertOk();
        $before = SystemSetting::forCompany($this->companyA->id);

        $this->as('sa')->putJson("/api/v1/system-settings/{$this->companyA->id}", $this->rules(['late_threshold' => '09:45']))->assertOk();

        $this->assertSame('09:40:00', $before->late_threshold);
        $this->assertSame('09:45:00', SystemSetting::forCompany($this->companyA->id)->late_threshold);
    }

    public function test_saving_same_values_does_not_write_audit_log(): void
    {
        $this->as('sa')->putJson("/api/v1/system-settings/{$this->companyA->id}", $this->rules())->assertOk();
        $this->as('sa')->putJson("/api/v1/system-settings/{$this->companyA->id}", $this->rules())->assertOk();

        $this->assertSame(1, AuditLog::where('target_table', 'SYSTEM_SETTING')->count());
    }

    public function test_times_must_be_in_order_and_values_in_range(): void
    {
        $this->as('sa')->putJson("/api/v1/system-settings/{$this->companyA->id}", $this->rules([
            'checkin_open_time' => '09:45',
            'late_threshold' => '09:00',
            'half_day_split' => '19:00',
            'work_end' => '9.30',
            'late_count_limit' => 0,
            'reminder_minutes' => 500,
        ]))->assertStatus(422)
            ->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonValidationErrors(['checkin_open_time', 'late_threshold', 'half_day_split', 'work_end', 'late_count_limit', 'reminder_minutes']);

        $this->as('sa')->putJson('/api/v1/system-settings/99999', $this->rules())->assertNotFound();
        $this->assertSame(0, SystemSetting::count());
    }

    /** Feature 8: วันแจ้งเตือนต้องน้อยกว่าจำนวนวันทดลองงาน */
    public function test_probation_alert_days_must_be_less_than_probation_days(): void
    {
        $this->as('sa')->putJson("/api/v1/system-settings/{$this->companyA->id}", $this->rules([
            'probation_days' => 10, 'probation_alert_days' => 10, 'pre_probation_alert_days' => 20,
        ]))->assertStatus(422)->assertJsonValidationErrors(['probation_alert_days', 'pre_probation_alert_days']);

        $this->as('sa')->putJson("/api/v1/system-settings/{$this->companyA->id}", $this->rules(['probation_days' => 90]))
            ->assertOk()->assertJsonPath('data.probation_days', 90);
    }

    /** Feature 9: วันแจ้งเตือนเหตุการณ์ใกล้ถึงต้องอยู่ระหว่าง 0–60 และบันทึกได้ */
    public function test_upcoming_alert_days_is_validated_and_saved(): void
    {
        $this->as('sa')->putJson("/api/v1/system-settings/{$this->companyA->id}", $this->rules(['upcoming_alert_days' => 61]))
            ->assertStatus(422)->assertJsonValidationErrors(['upcoming_alert_days']);

        $this->as('sa')->putJson("/api/v1/system-settings/{$this->companyA->id}", $this->rules(['upcoming_alert_days' => 14]))
            ->assertOk()->assertJsonPath('data.upcoming_alert_days', 14);
    }

    /** S4 · ช่วงผ่อนผันก่อนนับสาย (22 ธ.ค. 2569): 0–600 วินาที · เข้างาน + ผ่อนผัน ต้องก่อนเวลานับขาดครึ่งเช้า · ไม่ส่งมา = คงค่าเดิม */
    public function test_s4_late_grace_seconds_is_validated_and_saved(): void
    {
        $url = "/api/v1/system-settings/{$this->companyA->id}";
        $this->as('sa')->putJson($url, $this->rules(['late_grace_seconds' => 59]))->assertOk()->assertJsonPath('data.late_grace_seconds', 59);

        foreach ([-1, 601, 'abc'] as $bad) {
            $this->as('sa')->putJson($url, $this->rules(['late_grace_seconds' => $bad]))->assertStatus(422)->assertJsonValidationErrors(['late_grace_seconds']);
        }
        // 09:30 + 600 วินาที = 09:40 ไม่ก่อนเวลานับขาดครึ่งเช้า จึงไม่เหลือช่วงสาย
        $this->as('sa')->putJson($url, $this->rules(['late_grace_seconds' => 600]))->assertStatus(422)->assertJsonValidationErrors(['late_grace_seconds']);

        $this->as('sa')->putJson($url, $this->rules(['late_count_limit' => 4]))->assertOk()->assertJsonPath('data.late_grace_seconds', 59);
    }

    /** S6 · เวลาเริ่มแจ้งเตือน Wi-Fi (24 ธ.ค. 2569): ต้องก่อนเวลาเข้างาน · ไม่ส่งมา = คงค่าเดิม · หน้าลงเวลาได้ค่าใหม่ทันที */
    public function test_s6_wifi_alert_from_is_validated_saved_and_sent_to_check_in_page(): void
    {
        $url = "/api/v1/system-settings/{$this->companyA->id}";
        $this->as('sa')->putJson($url, $this->rules())->assertOk()->assertJsonPath('data.wifi_alert_from', null);
        $this->as('emp')->getJson('/api/v1/attendances/today')->assertOk()->assertJsonPath('meta.wifi_alert_from', null);

        $this->as('sa')->putJson($url, $this->rules(['wifi_alert_from' => '07:30']))->assertOk()->assertJsonPath('data.wifi_alert_from', '07:30');
        $this->as('emp')->getJson('/api/v1/attendances/today')->assertOk()->assertJsonPath('meta.wifi_alert_from', '07:30');

        foreach (['09:30', '10:00', '7.30', ''] as $bad) {
            $this->as('sa')->putJson($url, $this->rules(['wifi_alert_from' => $bad]))->assertStatus(422)->assertJsonValidationErrors(['wifi_alert_from']);
        }

        $this->as('sa')->putJson($url, $this->rules(['late_count_limit' => 4]))->assertOk()->assertJsonPath('data.wifi_alert_from', '07:30');
    }
}
