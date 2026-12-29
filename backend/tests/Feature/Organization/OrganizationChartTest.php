<?php

namespace Tests\Feature\Organization;

use App\Models\Team;

/** Feature 2 · แผนผังองค์กร (test-plan OC1–OC2) */
class OrganizationChartTest extends OrganizationTestCase
{
    private const URL = '/api/v1/organization/chart';

    public function test_oc1_chart_groups_people_by_executive_team_and_unassigned(): void
    {
        $team = Team::create(['company_id' => $this->companyA->id, 'name' => 'ทีมทดสอบ', 'lead_employee_id' => $this->employeeId('lead')]);
        $this->assignOrg('lead', ['team_id' => $team->id]);
        $this->assignOrg('emp', ['team_id' => $team->id]);

        $data = $this->as('lead')->getJson(self::URL)->assertOk()->json('data');

        $this->assertSame([$this->employeeId('sa')], array_column($data['executives'], 'id'));
        $this->assertSame($this->employeeId('lead'), $data['teams'][0]['lead']['id']);
        $this->assertSame([$this->employeeId('emp')], array_column($data['teams'][0]['members'], 'id'));
        $this->assertEqualsCanonicalizing([$this->employeeId('admin'), $this->employeeId('hr')], array_column($data['unassigned'], 'id'));
        $this->assertSame(['total_active' => 5, 'teams_count' => 1, 'unassigned_count' => 2], $data['summary']);
        // ช่องที่ส่งได้เท่านั้น: เพิ่มช่องใหม่ต้องพิจารณาข้อมูลส่วนบุคคลก่อน เพราะ Lead เห็นข้อมูลของทั้งบริษัท
        $this->assertSame(
            ['id', 'employee_code', 'full_name', 'full_name_en', 'position_name', 'job_level', 'role', 'is_intern', 'email', 'team_id'],
            array_keys($data['executives'][0]),
        );
    }

    public function test_oc2_only_super_admin_can_choose_another_company(): void
    {
        $url = self::URL.'?company_id='.$this->companyB->id;

        $this->as('sa')->getJson($url)->assertOk()->assertJsonPath('data.company.id', $this->companyB->id);
        foreach (['admin', 'hr', 'lead'] as $key) {
            $data = $this->as($key)->getJson($url)->assertOk()->assertJsonPath('data.company.id', $this->companyA->id)->json('data');
            $this->assertSame([$this->companyA->id], array_column($data['companies'], 'id'));
        }
        // หน้าแผนผังย้ายไปฝั่งผู้ดูแล พนักงานทั่วไปเปิดไม่ได้ (ผู้ใช้สั่ง 30 ธ.ค. 2569)
        $this->as('emp')->getJson(self::URL)->assertForbidden();
        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $this->getJson(self::URL)->assertUnauthorized();
    }
}
