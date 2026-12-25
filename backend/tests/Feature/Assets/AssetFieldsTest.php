<?php

namespace Tests\Feature\Assets;

use App\Models\Asset;
use App\Models\Probation;
use Tests\Feature\Employees\EmployeeTestCase;

/** หมายเลขเครื่องของทรัพย์สิน และทรัพย์สินที่ถือครองในหน้าพนักงานกับทดลองงาน (25 ธ.ค. 2569 · test-plan SN1–SN2, HA1) */
class AssetFieldsTest extends EmployeeTestCase
{
    private function create(array $body = []): int
    {
        return $this->as('hr')->postJson('/api/v1/assets', $body + [
            'company_id' => $this->companyA->id, 'name' => 'โน้ตบุ๊กตัวอย่าง', 'type' => 'laptop', 'status' => 'available', 'condition' => 'สภาพดี',
        ])->assertCreated()->json('data.id');
    }

    public function test_sn1_serial_number_is_saved_searched_kept_and_cleared(): void
    {
        $id = $this->create(['serial_number' => ' SN-TEST-0001 ']);
        $this->create();

        $this->as('hr')->getJson('/api/v1/assets?search=TEST-0001')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $id)->assertJsonPath('data.0.serial_number', 'SN-TEST-0001');
        $code = Asset::findOrFail($id)->asset_code;
        $this->as('emp')->getJson("/api/v1/assets/scan/{$code}")->assertOk()->assertJsonPath('data.serial_number', 'SN-TEST-0001');

        // ไม่ส่งช่องนี้ = คงค่าเดิม · ส่งค่าว่าง = ล้าง
        $this->as('hr')->patchJson("/api/v1/assets/{$id}", ['name' => 'ชื่อใหม่'])->assertOk()->assertJsonPath('data.serial_number', 'SN-TEST-0001');
        $this->as('hr')->patchJson("/api/v1/assets/{$id}", ['serial_number' => null])->assertOk()->assertJsonPath('data.serial_number', null);
    }

    public function test_sn2_serial_number_is_optional_and_limited(): void
    {
        $this->assertNull(Asset::findOrFail($this->create())->serial_number);
        $this->as('hr')->postJson('/api/v1/assets', [
            'company_id' => $this->companyA->id, 'name' => 'จอ', 'type' => 'monitor', 'status' => 'available', 'condition' => 'ดี', 'serial_number' => str_repeat('A', 101),
        ])->assertStatus(422)->assertJsonPath('errors.serial_number.0', 'หมายเลขเครื่อง (S/N) ยาวได้ไม่เกิน 100 ตัวอักษร');
    }

    public function test_ha1_employee_detail_and_probation_list_held_assets(): void
    {
        $employee = $this->createEmployee();
        $this->assertSame([], $this->as('hr')->getJson("/api/v1/employees/{$employee->id}")->assertOk()->json('data.held_assets'));

        $asset = Asset::create(['asset_code' => 'HA-001', 'company_id' => $this->companyA->id, 'holder_id' => $employee->id, 'name' => 'จอตัวอย่าง',
            'type' => 'monitor', 'status' => Asset::IN_USE, 'condition' => 'ดี']);
        $expected = [['id' => $asset->id, 'asset_code' => 'HA-001', 'name' => 'จอตัวอย่าง', 'type_label' => 'จอมอนิเตอร์']];

        $this->assertSame($expected, $this->as('hr')->getJson("/api/v1/employees/{$employee->id}")->json('data.held_assets'));
        $probation = Probation::where('employee_id', $employee->id)->sole();
        $rows = collect($this->as('hr')->getJson('/api/v1/probations?per_page=100')->assertOk()->json('data'));
        $this->assertSame($expected, $rows->firstWhere('id', $probation->id)['employee']['held_assets']);

        // คืนแล้วไม่แสดง
        $asset->update(['holder_id' => null, 'status' => Asset::AVAILABLE]);
        $this->assertSame([], $this->as('hr')->getJson("/api/v1/employees/{$employee->id}")->json('data.held_assets'));
    }
}
