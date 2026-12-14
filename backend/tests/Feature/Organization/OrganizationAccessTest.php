<?php

namespace Tests\Feature\Organization;

/** Feature 2 · สิทธิ์ของหน้าองค์กรตาม ADR-0006 (test-plan R1, R2, R10) */
class OrganizationAccessTest extends OrganizationTestCase
{
    private const LISTS = ['/api/v1/companies', '/api/v1/positions', '/api/v1/teams', '/api/v1/office-locations'];

    public function test_guest_gets_401(): void
    {
        foreach (self::LISTS as $url) {
            $this->getJson($url)->assertStatus(401)->assertJsonPath('code', 'UNAUTHENTICATED');
        }
    }

    /** R1 + R10: Employee และ Lead ไม่มีเมนูองค์กร */
    public function test_employee_and_lead_cannot_read_organization_data(): void
    {
        foreach (['emp', 'lead'] as $who) {
            foreach (self::LISTS as $url) {
                $this->as($who)->getJson($url)->assertStatus(403)->assertJsonPath('code', 'FORBIDDEN');
            }
        }
    }

    /** Lead และ Employee แก้ข้อมูลองค์กรไม่ได้ · Admin และ HR เพิ่มหรือลบบริษัทไม่ได้ */
    public function test_roles_below_hr_cannot_change_organization_data(): void
    {
        $company = $this->companyA->id;
        $writes = [
            ['postJson', '/api/v1/companies', ['name' => 'ใหม่', 'branch' => 'สาขา', 'address' => 'ที่อยู่', 'phone' => '02']],
            ['putJson', "/api/v1/companies/{$company}", ['name' => 'แก้', 'branch' => 'สาขา', 'address' => 'ที่อยู่', 'phone' => '02']],
            ['deleteJson', "/api/v1/companies/{$company}", []],
            ['postJson', '/api/v1/positions', ['company_id' => $company, 'name' => 'Dev']],
            ['postJson', '/api/v1/teams', ['company_id' => $company, 'name' => 'ทีม']],
            ['postJson', '/api/v1/office-locations', ['company_id' => $company, 'name' => 'จุด', 'wifi_ip' => '203.0.113.1', 'latitude' => 13, 'longitude' => 100]],
            ['getJson', '/api/v1/organization/lead-candidates', []],
        ];

        foreach (['lead', 'emp'] as $who) {
            foreach ($writes as [$method, $url, $body]) {
                $this->as($who)->{$method}($url, $body)->assertStatus(403);
            }
        }
        // เพิ่มและลบบริษัทได้เฉพาะ Super admin
        foreach (['admin', 'hr'] as $who) {
            $this->as($who)->postJson('/api/v1/companies', $writes[0][2])->assertStatus(403);
            $this->as($who)->deleteJson("/api/v1/companies/{$company}")->assertStatus(403);
        }
        $this->assertDatabaseMissing('companies', ['name' => 'ใหม่']);
    }

    /** Admin และ HR แก้ข้อมูลองค์กรได้เฉพาะบริษัทตน บริษัทอื่นได้ 404 หรือ 422 */
    public function test_admin_and_hr_change_organization_of_own_company_only(): void
    {
        $own = $this->companyA->id;
        $other = $this->companyB->id;
        $otherPosition = $this->as('sa')->postJson('/api/v1/positions', ['company_id' => $other, 'name' => 'QA'])->assertCreated()->json('data.id');

        foreach (['admin', 'hr'] as $who) {
            $this->as($who)->putJson("/api/v1/companies/{$own}", ['name' => 'แก้', 'branch' => "สาขา {$who}", 'address' => 'ที่อยู่', 'phone' => '02'])->assertOk();
            $this->as($who)->putJson("/api/v1/companies/{$other}", ['name' => 'แก้', 'branch' => "สาขาอื่น {$who}", 'address' => 'ที่อยู่', 'phone' => '02'])->assertNotFound();

            $positionId = $this->as($who)->postJson('/api/v1/positions', ['company_id' => $own, 'name' => "Dev {$who}"])->assertCreated()->json('data.id');
            $this->as($who)->postJson('/api/v1/positions', ['company_id' => $other, 'name' => 'Dev'])->assertStatus(422)->assertJsonValidationErrors(['company_id']);
            $this->as($who)->putJson("/api/v1/positions/{$positionId}", ['company_id' => $other, 'name' => 'Dev'])->assertStatus(422);
            $this->as($who)->postJson('/api/v1/teams', ['company_id' => $own, 'name' => "ทีม {$who}"])->assertCreated();
            $this->as($who)->postJson('/api/v1/office-locations', ['company_id' => $other, 'name' => 'จุด', 'wifi_ip' => '203.0.113.1', 'latitude' => 13, 'longitude' => 100])->assertStatus(422);

            $this->as($who)->deleteJson("/api/v1/positions/{$otherPosition}")->assertNotFound();
            $this->as($who)->getJson('/api/v1/organization/lead-candidates')->assertOk();
        }
    }

    /** R2: Admin และ HR เห็นเฉพาะบริษัทตน บริษัทอื่นได้ 404 · Super admin เห็นทั้ง 2 บริษัท */
    public function test_admin_and_hr_only_see_their_own_company(): void
    {
        $this->as('hr')->getJson('/api/v1/companies')
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $this->companyA->id);
        $this->as('admin')->getJson("/api/v1/companies/{$this->companyB->id}")->assertStatus(404)->assertJsonPath('code', 'NOT_FOUND');
        $this->as('hrB')->getJson("/api/v1/companies/{$this->companyB->id}")->assertOk();
        $this->as('sa')->getJson('/api/v1/companies')->assertOk()->assertJsonCount(2, 'data');
    }
}
