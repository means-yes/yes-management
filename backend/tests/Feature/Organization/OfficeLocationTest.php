<?php

namespace Tests\Feature\Organization;

use App\Models\AuditLog;
use App\Models\OfficeLocation;

/** Feature 2 · จุด check in */
class OfficeLocationTest extends OrganizationTestCase
{
    private function payload(array $override = []): array
    {
        return array_merge([
            'company_id' => $this->companyA->id,
            'name' => 'สำนักงานใหญ่ ชั้น 5',
            'wifi_name' => 'Example-Office',
            'wifi_ip' => '203.0.113.10',
            'latitude' => 13.7563,
            'longitude' => 100.5018,
        ], $override);
    }

    /** ไม่ส่งรัศมีมา ใช้ค่าเริ่มต้นของคอลัมน์ในฐานข้อมูล (ER: DEFAULT 100) ไม่ใช่ค่าในโค้ด */
    public function test_radius_defaults_to_database_default_when_omitted(): void
    {
        $this->as('sa')->postJson('/api/v1/office-locations', $this->payload())
            ->assertCreated()
            ->assertJsonPath('data.radius_m', 100)
            ->assertJsonPath('data.latitude', 13.7563)
            ->assertJsonPath('data.company_label', $this->companyA->label());
    }

    /** เตรียมไว้ให้ test-plan C6: ค่ารัศมีใหม่ต้องอยู่ในฐานข้อมูลทันทีหลังแก้ และบันทึกค่าเดิมไว้ใน AUDIT_LOG */
    public function test_super_admin_changes_radius_and_new_value_is_stored_immediately(): void
    {
        $location = OfficeLocation::factory()->create(['company_id' => $this->companyA->id, 'radius_m' => 100]);

        $this->as('sa')->putJson("/api/v1/office-locations/{$location->id}", $this->payload(['name' => $location->name, 'radius_m' => 50]))
            ->assertOk()->assertJsonPath('data.radius_m', 50);

        $this->assertSame(50, OfficeLocation::find($location->id)->radius_m);
        $log = AuditLog::where('target_table', 'OFFICE_LOCATION')->where('action', 'update')->sole();
        $this->assertSame(100, $log->old_values['radius_m']);
        $this->assertSame(50, $log->new_values['radius_m']);
    }

    public function test_invalid_ip_coordinates_and_radius_are_rejected(): void
    {
        $this->as('sa')->postJson('/api/v1/office-locations', $this->payload([
            'wifi_ip' => '999.1.1.1', 'latitude' => 91, 'longitude' => -181, 'radius_m' => 5,
        ]))->assertStatus(422)->assertJsonValidationErrors(['wifi_ip', 'latitude', 'longitude', 'radius_m']);

        // แก้ไขต้องส่งรัศมีมาด้วย เพื่อไม่ให้ค่าที่ตั้งไว้หายโดยไม่ตั้งใจ
        $location = OfficeLocation::factory()->create(['company_id' => $this->companyA->id]);
        $this->as('sa')->putJson("/api/v1/office-locations/{$location->id}", $this->payload())
            ->assertStatus(422)->assertJsonValidationErrors(['radius_m']);
    }

    public function test_wifi_name_is_optional_and_ipv6_is_accepted(): void
    {
        $this->as('sa')->postJson('/api/v1/office-locations', $this->payload(['wifi_name' => null, 'wifi_ip' => '2001:db8::1']))
            ->assertCreated()->assertJsonPath('data.wifi_name', null);
    }

    public function test_location_in_use_cannot_be_deleted(): void
    {
        $location = OfficeLocation::factory()->create(['company_id' => $this->companyA->id]);
        $this->assignOrg('emp', ['location_id' => $location->id]);

        $this->as('sa')->deleteJson("/api/v1/office-locations/{$location->id}")
            ->assertStatus(409)->assertJsonPath('code', 'LOCATION_IN_USE');
    }

    public function test_hr_sees_only_locations_of_their_company(): void
    {
        OfficeLocation::factory()->create(['company_id' => $this->companyA->id]);
        OfficeLocation::factory()->create(['company_id' => $this->companyB->id]);

        $this->as('hrB')->getJson('/api/v1/office-locations')
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.company_id', $this->companyB->id);
    }
}
