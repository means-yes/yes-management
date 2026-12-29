<?php

namespace Tests\Feature\Organization;

use App\Models\AuditLog;
use App\Models\Company;
use App\Models\Employee;
use App\Models\OrgChartLayout;
use App\Models\Role;
use App\Models\Team;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;

/** Feature 2 · จัดแผนผังองค์กรเอง (test-plan OC3–OC16) · มีผลกับการแสดงผลเท่านั้น */
class OrgChartLayoutTest extends OrganizationTestCase
{
    private const CHART = '/api/v1/organization/chart';

    private const LAYOUT = '/api/v1/organization/chart/layout';

    private Team $dev;

    private Team $sales;

    /** ทีม A-Dev (หัวหน้า lead สมาชิก emp, emp2) ทีม B-Sales (ไม่มีหัวหน้า สมาชิก hr) · admin ไม่มีทีม · sa เป็นผู้บริหาร */
    protected function setUp(): void
    {
        parent::setUp();
        // แผนผังอัตโนมัติเรียงตามรหัสพนักงาน ซึ่ง factory สุ่ม จึงกำหนดให้เรียงตามลำดับที่สร้าง
        foreach ($this->users as $user) {
            $this->orderedCode($user);
        }
        $this->addUser('emp2', Role::EMPLOYEE, $this->companyA);
        $this->dev = Team::create(['company_id' => $this->companyA->id, 'name' => 'A-Dev', 'lead_employee_id' => $this->employeeId('lead')]);
        $this->sales = Team::create(['company_id' => $this->companyA->id, 'name' => 'B-Sales']);
        foreach (['lead', 'emp', 'emp2'] as $key) {
            $this->assignOrg($key, ['team_id' => $this->dev->id]);
        }
        $this->assignOrg('hr', ['team_id' => $this->sales->id]);
    }

    public function test_oc3_only_sa_admin_hr_edit_and_only_their_own_company(): void
    {
        $this->addUser('intern', Role::INTERN, $this->companyA);
        $body = $this->input($this->layout('hr'));
        foreach (['lead', 'emp', 'intern'] as $key) {
            $this->as($key)->getJson(self::LAYOUT)->assertForbidden();
            $this->as($key)->putJson(self::LAYOUT, $body)->assertForbidden();
            $this->as($key)->deleteJson(self::LAYOUT.'?company_id='.$this->companyA->id)->assertForbidden();
        }
        foreach (['emp', 'intern'] as $key) {
            $this->as($key)->getJson(self::CHART)->assertForbidden();
        }

        foreach (['sa' => true, 'admin' => true, 'hr' => true, 'lead' => false] as $key => $canEdit) {
            $this->as($key)->getJson(self::CHART)->assertOk()->assertJsonPath('data.can_edit', $canEdit);
        }
        foreach (['sa', 'admin', 'hr'] as $key) {
            $this->as($key)->putJson(self::LAYOUT, $this->input($this->layout($key)))->assertOk();
        }

        // บริษัทอื่น: ปฏิเสธ ไม่แก้บริษัทของตนเองแทน
        $this->as('hrB')->getJson(self::LAYOUT.'?company_id='.$this->companyA->id)->assertNotFound();
        $body['executives'] = [];
        $body['hidden_people'] = [$this->employeeId('sa')];
        $this->as('hrB')->putJson(self::LAYOUT, $body)->assertNotFound();
        $this->as('hrB')->deleteJson(self::LAYOUT.'?company_id='.$this->companyA->id)->assertNotFound();
        $this->assertSame(0, OrgChartLayout::count());

        $layoutB = $this->as('sa')->getJson(self::LAYOUT.'?company_id='.$this->companyB->id)->assertOk()
            ->assertJsonPath('data.company.id', $this->companyB->id)->json('data');
        $bodyB = $this->input($layoutB);
        $this->move($bodyB, 'empB', 'executives');
        $this->as('sa')->putJson(self::LAYOUT, $bodyB)->assertOk();
        $this->assertSame([$this->companyB->id], OrgChartLayout::pluck('company_id')->all());
    }

    public function test_oc4_without_a_saved_layout_the_chart_is_the_automatic_one(): void
    {
        // ผู้บริหารเป็นหัวหน้าทีม · 1 คนเป็นหัวหน้า 2 ทีม · หัวหน้าทีมที่ไม่ได้สังกัดทีมใด (แสดงที่ทีมที่เป็นหัวหน้าเท่านั้น)
        $this->sales->update(['lead_employee_id' => $this->employeeId('sa')]);
        $web = Team::create(['company_id' => $this->companyA->id, 'name' => 'C-Web', 'lead_employee_id' => $this->employeeId('lead')]);
        $ops = Team::create(['company_id' => $this->companyA->id, 'name' => 'D-Ops', 'lead_employee_id' => $this->employeeId('admin')]);

        $chart = $this->chart();
        $this->assertSame([
            'executives' => ['sa'],
            'teams' => [
                $this->dev->id => ['lead', 'emp', 'emp2'],
                $this->sales->id => ['sa', 'hr'],
                $web->id => ['lead'],
                $ops->id => ['admin'],
            ],
            'unassigned' => [],
        ], $this->shape($chart));
        $this->assertSame([3, 1, 1, 1], array_column($chart['teams'], 'members_count'));
        $this->assertSame(['total_active' => 6, 'teams_count' => 4, 'unassigned_count' => 0], $chart['summary']);
        $this->assertFalse($chart['is_customized']);
        $this->assertSame(['id', 'name', 'lead_employee_id', 'lead', 'members_count', 'members'], array_keys($chart['teams'][0]));

        // หน้าแก้ไขแสดงแต่ละคนครั้งเดียว และบอกหัวหน้าทีมที่อยู่ที่อื่นด้วย auto_lead
        $layout = $this->layout();
        $this->assertSame([], $layout['unassigned']);
        $this->assertSame(['lead', null, null, 'admin'], array_map(fn ($g) => $this->key($g['lead']), $layout['groups']));
        $this->assertSame([null, 'sa', 'lead', null], array_map(fn ($g) => $this->key($g['auto_lead']), $layout['groups']));

        // บันทึกโดยไม่แก้อะไร ผลต้องเหมือนเดิมทุกช่อง
        $this->saveLayout($this->input($layout))->assertOk();
        $this->assertSame($this->withoutTime($chart), $this->withoutTime($this->chart()));
    }

    public function test_oc5_saving_untouched_layout_changes_nothing_and_pins_nobody(): void
    {
        $before = $this->chart();
        $this->saveLayout($this->input($this->layout()))->assertOk()->assertJsonPath('data.is_customized', false);
        $this->assertSame($this->withoutTime($before), $this->withoutTime($this->chart()));
        $this->assertSame(0, OrgChartLayout::count());

        // แก้เรื่องอื่นแล้วบันทึกซ้ำโดยไม่แก้อะไร: รุ่นไม่เพิ่ม แผนผังไม่เปลี่ยน
        $body = $this->input($this->layout());
        $this->move($body, 'admin', 'group:1');
        $saved = $this->saveLayout($body)->assertOk()->json('data');
        $after = $this->chart();
        $again = $this->saveLayout($this->input($saved))->assertOk()->json('data');
        $this->assertSame($saved, $again);
        $this->assertSame($this->withoutTime($after), $this->withoutTime($this->chart()));
        $this->assertSame([$this->employeeId('admin')], array_keys(OrgChartLayout::sole()->layout['pins']));

        // คนที่ไม่ได้ย้ายเองยังย้ายตามทีมจริง
        $this->assignOrg('emp', ['team_id' => $this->sales->id]);
        $this->assertSame([
            $this->dev->id => ['lead', 'emp2'],
            $this->sales->id => [null, 'hr', 'admin', 'emp'],
        ], $this->shape($this->chart())['teams']);
    }

    public function test_oc6_moved_people_stay_pinned_until_moved_back_and_real_data_is_untouched(): void
    {
        $tables = fn () => [DB::table('employee_orgs')->orderBy('id')->get()->toArray(), DB::table('teams')->orderBy('id')->get()->toArray(), DB::table('users')->orderBy('id')->pluck('role_id', 'id')->all()];
        $real = $tables();

        $body = $this->input($this->layout());
        $this->move($body, 'emp', 'executives');
        $this->move($body, 'sa', 'unassigned');
        $this->move($body, 'admin', 'group:1:lead');
        $this->move($body, 'lead', 'group:1');
        $this->saveLayout($body)->assertOk()->assertJsonPath('data.is_customized', true);
        $this->assertEquals($real, $tables());

        $expected = [
            'executives' => ['emp'],
            'teams' => [$this->dev->id => [null, 'emp2'], $this->sales->id => ['admin', 'hr', 'lead']],
            'unassigned' => ['sa'],
        ];
        $this->assertSame($expected, $this->shape($this->chart()));

        // ทีมจริงเปลี่ยน คนที่ย้ายเองอยู่ที่เดิม
        $this->assignOrg('emp', ['team_id' => null]);
        $this->assertSame($expected, $this->shape($this->chart()));

        // ย้ายกลับตำแหน่งอัตโนมัติ (ไม่มีทีม) แล้วกลับไปย้ายตามทีมจริง
        $body = $this->input($this->layout());
        $this->move($body, 'emp', 'unassigned');
        $this->saveLayout($body)->assertOk();
        $this->assignOrg('emp', ['team_id' => $this->sales->id]);
        $this->assertSame(['admin', 'hr', 'lead', 'emp'], $this->shape($this->chart())['teams'][$this->sales->id]);
    }

    public function test_oc7_hidden_people_and_groups_are_not_sent_in_the_chart(): void
    {
        // lead เป็นหัวหน้า 2 ทีม ซ่อนคนต้องหายจากทุกที่
        $this->sales->update(['lead_employee_id' => $this->employeeId('lead')]);
        $body = $this->input($this->layout());
        $this->move($body, 'lead', 'hidden_people');
        $this->saveLayout($body)->assertOk();
        foreach (['sa', 'admin', 'hr', 'lead'] as $viewer) {
            $raw = $this->as($viewer)->getJson(self::CHART)->assertOk()->getContent();
            $this->assertStringNotContainsString('lead@example.com', $raw);
            $this->assertStringNotContainsString('hidden', $raw);
        }
        $this->assertSame(['total_active' => 5, 'teams_count' => 2, 'unassigned_count' => 1], $this->chart()['summary']);
        $this->assertSame(['lead'], array_map($this->key(...), $this->layout()['hidden_people']));

        // ซ่อนทีม: emp2 ย้ายออกก่อนซ่อนจึงยังแสดง คนที่เข้าทีมภายหลังไม่แสดง
        $body = $this->input($this->layout());
        $this->move($body, 'emp2', 'unassigned');
        $body['groups'][0]['hidden'] = true;
        $this->saveLayout($body)->assertOk();
        $this->assignOrg('admin', ['team_id' => $this->dev->id]);
        $raw = $this->as('lead')->getJson(self::CHART)->assertOk()->getContent();
        foreach (['A-Dev', 'emp@example.com', 'admin@example.com', 'lead@example.com'] as $text) {
            $this->assertStringNotContainsString($text, $raw);
        }
        $this->assertSame(['total_active' => 3, 'teams_count' => 1, 'unassigned_count' => 1], $this->chart()['summary']);

        $layout = $this->layout();
        $this->assertTrue($layout['groups'][0]['hidden']);
        $this->assertSame(['emp', 'admin'], array_map($this->key(...), $layout['groups'][0]['members']));

        // แสดงทีมและคนอีกครั้ง
        $body = $this->input($layout);
        $body['groups'][0]['hidden'] = false;
        $this->move($body, 'lead', 'group:0:lead');
        $this->saveLayout($body)->assertOk();
        $this->assertSame(['lead', 'emp', 'admin'], $this->shape($this->chart())['teams'][$this->dev->id]);
    }

    public function test_oc8_saved_order_is_used_and_new_people_and_teams_go_last(): void
    {
        $this->addUser('exec', Role::ADMIN, $this->companyA);
        $this->assignOrg('exec', ['job_level' => 'ceo']);
        $body = $this->input($this->layout());
        $body['executives'] = array_reverse($body['executives']);
        $body['groups'] = array_reverse($body['groups']);
        $body['groups'][1]['member_ids'] = array_reverse($body['groups'][1]['member_ids']);
        $this->saveLayout($body)->assertOk()->assertJsonPath('data.is_customized', true);

        $new = Team::create(['company_id' => $this->companyA->id, 'name' => '0-First']);
        $this->addUser('emp3', Role::EMPLOYEE, $this->companyA);
        $this->assignOrg('emp3', ['team_id' => $this->dev->id]);
        Employee::whereKey($this->employeeId('emp3'))->update(['employee_code' => '000']);

        $this->assertSame([
            'executives' => ['exec', 'sa'],
            'teams' => [$this->sales->id => [null, 'hr'], $this->dev->id => ['lead', 'emp2', 'emp', 'emp3'], $new->id => [null]],
            'unassigned' => ['admin'],
        ], $this->shape($this->chart()));
    }

    public function test_oc9_group_label_changes_only_in_the_chart(): void
    {
        $body = $this->input($this->layout());
        $body['groups'][0]['name'] = '  ฝ่ายพัฒนา  ';
        $this->saveLayout($body)->assertOk()->assertJsonPath('data.groups.0.name', 'ฝ่ายพัฒนา')->assertJsonPath('data.groups.0.default_name', 'A-Dev');
        $this->assertSame('ฝ่ายพัฒนา', $this->chart()['teams'][0]['name']);
        $this->assertSame('A-Dev', $this->dev->fresh()->name);

        // ค่าว่างหรือชื่อเดิม = กลับไปใช้ชื่อทีมจริง และเปลี่ยนตามเมื่อทีมจริงเปลี่ยนชื่อ
        foreach ([null, 'A-Dev'] as $name) {
            $body = $this->input($this->layout());
            $body['groups'][0]['name'] = $name;
            $this->saveLayout($body)->assertOk()->assertJsonPath('data.is_customized', false);
        }
        $this->dev->update(['name' => 'A-Dev ใหม่']);
        $this->assertSame('A-Dev ใหม่', $this->chart()['teams'][0]['name']);

        // ชื่อทีมจริงที่ยาวเกินกำหนดของชื่อในแผนผัง ไม่ทำให้บันทึกไม่ได้
        $this->dev->update(['name' => str_repeat('ก', 150)]);
        $this->saveLayout($this->input($this->layout()))->assertOk();
    }

    public function test_oc10_custom_group_is_created_deleted_and_its_number_never_reused(): void
    {
        $body = $this->input($this->layout());
        $body['groups'][] = ['key' => 'new:abc', 'name' => 'ที่ปรึกษา', 'hidden' => false, 'lead_id' => null, 'member_ids' => []];
        $this->move($body, 'admin', 'group:2:lead');
        $this->move($body, 'emp', 'group:2');
        $this->saveLayout($body)->assertOk()->assertJsonPath('data.groups.2.key', 'custom:1')
            ->assertJsonPath('data.groups.2.is_custom', true)->assertJsonPath('data.groups.2.default_name', null);
        $this->assertSame(['admin', 'emp'], $this->shape($this->chart())['teams']['custom:1']);
        $this->assertSame('ที่ปรึกษา', $this->chart()['teams'][2]['name']);

        // ลบกลุ่ม: emp กลับทีมจริง ส่วน admin ถูกย้ายไปที่อื่นในคำขอเดียวกัน
        $body = $this->input($this->layout());
        $this->move($body, 'admin', 'executives');
        array_pop($body['groups']);
        $this->saveLayout($body)->assertOk();
        $shape = $this->shape($this->chart());
        $this->assertSame(['sa', 'admin'], $shape['executives']);
        $this->assertEqualsCanonicalizing(['lead', 'emp', 'emp2'], $shape['teams'][$this->dev->id]);
        $this->assertArrayNotHasKey('custom:1', $shape['teams']);

        // เลขของกลุ่มที่ลบไม่ถูกใช้ซ้ำ แม้คืนค่าอัตโนมัติแล้ว
        $this->reset()->assertOk();
        $body = $this->input($this->layout());
        $body['groups'][] = ['key' => 'new:1', 'name' => 'กลุ่มใหม่', 'hidden' => false, 'lead_id' => null, 'member_ids' => []];
        $this->saveLayout($body)->assertOk()->assertJsonPath('data.groups.2.key', 'custom:2');
    }

    public function test_oc11_resigned_people_and_deleted_teams_disappear_without_error(): void
    {
        $body = $this->input($this->layout());
        $this->move($body, 'lead', 'group:0');
        $this->move($body, 'admin', 'group:0:lead');
        $this->move($body, 'emp', 'group:1');
        $this->saveLayout($body)->assertOk();
        $this->assertSame(['admin', 'emp2', 'lead'], $this->shape($this->chart())['teams'][$this->dev->id]);

        // หัวหน้าที่ตั้งเองลาออก หัวหน้าทีมจริงกลับมา · ทีมที่ย้ายไปถูกลบ emp กลับทีมจริง
        Employee::whereKey($this->employeeId('admin'))->update(['status' => Employee::STATUS_RESIGNED]);
        $this->assignOrg('hr', ['team_id' => null]);
        $this->sales->delete();
        $shape = $this->shape($this->chart());
        $this->assertSame([$this->dev->id], array_keys($shape['teams']));
        $this->assertSame('lead', $shape['teams'][$this->dev->id][0]);
        $this->assertEqualsCanonicalizing(['lead', 'emp', 'emp2'], $shape['teams'][$this->dev->id]);
        $this->assertSame(['hr'], $shape['unassigned']);
        $this->saveLayout($this->input($this->layout()))->assertOk();
    }

    public function test_oc12_a_chosen_lead_replaces_the_real_or_automatic_lead(): void
    {
        // ผู้บริหารเป็นหัวหน้า B-Sales และ lead เป็นหัวหน้า 2 ทีม (auto_lead ทั้ง 2 กลุ่ม)
        $this->sales->update(['lead_employee_id' => $this->employeeId('sa')]);
        $web = Team::create(['company_id' => $this->companyA->id, 'name' => 'C-Web', 'lead_employee_id' => $this->employeeId('lead')]);
        $body = $this->input($this->layout());
        $this->move($body, 'hr', 'group:1:lead');
        $this->move($body, 'emp', 'group:0:lead'); // lead ถูกย้ายเป็นสมาชิกของทีมเดิมโดยหน้าจอ
        $this->saveLayout($body)->assertOk()->assertJsonPath('data.groups.1.auto_lead', null);

        // หัวหน้าทีมจริงที่ถูกแทนไม่ถูกตรึง และยังเป็นหัวหน้าของอีกทีม
        $this->assertEqualsCanonicalizing([$this->employeeId('hr'), $this->employeeId('emp')], array_keys(OrgChartLayout::sole()->layout['pins']));
        $this->assertSame([
            'executives' => ['sa'],
            'teams' => [$this->dev->id => ['emp', 'emp2', 'lead'], $this->sales->id => ['hr'], $web->id => ['lead']],
            'unassigned' => ['admin'],
        ], $this->shape($this->chart()));

        // มีหัวหน้าจริงคนใหม่ หัวหน้าที่ตั้งเองยังอยู่
        $this->sales->update(['lead_employee_id' => $this->employeeId('admin')]);
        $this->assertSame(['hr', 'admin'], $this->shape($this->chart())['teams'][$this->sales->id]);
    }

    public function test_oc13_stale_version_or_real_team_change_is_rejected(): void
    {
        $first = $this->input($this->layout());
        $second = $first;
        $this->move($first, 'admin', 'executives');
        $this->move($second, 'emp', 'executives');
        $this->saveLayout($first)->assertOk();
        $this->saveLayout($second)->assertStatus(409)->assertJsonPath('code', 'ORG_CHART_VERSION_CONFLICT');

        // คืนค่าอัตโนมัติแล้ว หน้าแก้ไขที่เปิดค้าง (รวมที่เปิดก่อนบันทึกครั้งแรก) บันทึกทับไม่ได้
        $open = $this->input($this->layout());
        $this->reset()->assertOk();
        $this->saveLayout($open)->assertStatus(409);
        $this->saveLayout($second)->assertStatus(409);

        // ข้อมูลทีมจริงเปลี่ยนระหว่างเปิดหน้าแก้ไข
        foreach ([
            fn () => $this->assignOrg('emp', ['team_id' => $this->sales->id]),
            fn () => $this->sales->update(['lead_employee_id' => $this->employeeId('hr')]),
            fn () => $this->sales->update(['name' => 'B-Sales ใหม่']),
            fn () => Employee::whereKey($this->employeeId('emp2'))->update(['status' => Employee::STATUS_RESIGNED]),
        ] as $change) {
            $open = $this->input($this->layout());
            $change();
            $this->saveLayout($open)->assertStatus(409)->assertJsonPath('code', 'ORG_CHART_VERSION_CONFLICT');
        }
        $this->saveLayout($this->input($this->layout()))->assertOk();
    }

    public function test_oc14_invalid_input_is_rejected(): void
    {
        $valid = $this->input($this->layout());
        $new = fn (?string $name, string $key = 'new:1', bool $hidden = false) => ['key' => $key, 'name' => $name, 'hidden' => $hidden, 'lead_id' => null, 'member_ids' => []];
        $resigned = $this->employeeId('emp2');
        $teamB = Team::create(['company_id' => $this->companyB->id, 'name' => 'ทีมบริษัท B']);
        $id = $this->employeeId(...);

        $cases = [
            'คนซ้ำในรายการเดียวกัน' => ['ORG_CHART_DUPLICATE_PERSON', ['executives' => [$id('sa'), $id('sa')]]],
            'คนอยู่ 2 ที่' => ['ORG_CHART_DUPLICATE_PERSON', ['hidden_people' => [$id('emp')]]],
            'คนของบริษัทอื่น' => ['ORG_CHART_INVALID_PERSON', ['executives' => [$id('empB')]]],
            'ไม่มีคนนี้' => ['ORG_CHART_INVALID_PERSON', ['executives' => [999999]]],
            'ทีมของบริษัทอื่น' => ['ORG_CHART_INVALID_GROUP', ['groups' => [$new('x', "team:{$teamB->id}")]]],
            'กลุ่มที่ไม่เคยสร้าง' => ['ORG_CHART_INVALID_GROUP', ['groups' => [$new('x', 'custom:9')]]],
            'รูปแบบ key ผิด' => ['ORG_CHART_INVALID_GROUP', ['groups' => [$new('x', 'abc')]]],
            'กลุ่มซ้ำ' => ['ORG_CHART_INVALID_GROUP', ['groups' => [$new('x'), $new('y')]]],
            'กลุ่มใหม่ไม่มีชื่อ' => ['VALIDATION_FAILED', ['groups' => [$new('  ')]]],
            'ชื่อยาวเกิน 100' => ['VALIDATION_FAILED', ['groups' => [$new(str_repeat('ก', 101))]]],
            'ชื่อซ้ำทีมจริงที่ไม่ได้ส่งมา' => ['VALIDATION_FAILED', ['groups' => [$new('a-dev')]]],
            'ไม่มีช่อง groups' => ['VALIDATION_FAILED', ['groups' => null]],
            'version ว่าง' => ['VALIDATION_FAILED', ['version' => null]],
            'id ไม่ใช่ตัวเลข' => ['VALIDATION_FAILED', ['unassigned' => ['abc']]],
        ];
        foreach ($cases as $name => [$code, $change]) {
            $response = $this->saveLayout([...$valid, ...$change]);
            $this->assertSame([422, $code], [$response->status(), $response->json('code')], $name);
            foreach ($response->json('errors') as $messages) {
                $this->assertMatchesRegularExpression('/\p{Thai}/u', $messages[0], $name);
            }
        }
        $this->assertSame(0, OrgChartLayout::count());

        // ชื่อซ้ำกับกลุ่มที่ซ่อนได้
        $hidden = $valid;
        $hidden['groups'][0]['hidden'] = true;
        $hidden['groups'][] = $new('A-Dev');
        $this->saveLayout($hidden)->assertOk();

        // พนักงานที่ลาออกแล้ว
        Employee::whereKey($resigned)->update(['status' => Employee::STATUS_RESIGNED]);
        $body = $this->input($this->layout());
        $body['executives'][] = $resigned;
        $this->saveLayout($body)->assertStatus(422)->assertJsonPath('code', 'ORG_CHART_INVALID_PERSON');
    }

    public function test_oc15_reset_returns_to_the_automatic_chart(): void
    {
        $automatic = $this->shape($this->chart());
        $body = $this->input($this->layout());
        $this->move($body, 'admin', 'hidden_people');
        $body['groups'][0]['hidden'] = true;
        $body['groups'][1]['name'] = 'ฝ่ายขาย';
        $saved = $this->saveLayout($body)->assertOk()->json('data');

        $data = $this->reset()->assertOk()->assertJsonPath('data.is_customized', false)->json('data');
        $this->assertSame(array_keys($saved), array_keys($data));
        $this->assertNotSame($saved['version'], $data['version']);
        $this->assertSame([], $data['hidden_people']);
        $this->assertSame($automatic, $this->shape($this->chart()));
        $this->as('sa')->deleteJson(self::LAYOUT)->assertStatus(422);
    }

    public function test_oc16_save_and_reset_are_audited_with_the_company(): void
    {
        $body = $this->input($this->layout());
        $this->move($body, 'emp', 'group:1');
        $this->move($body, 'admin', 'hidden_people');
        $this->saveLayout($body)->assertOk();
        // บันทึกโดยไม่แก้อะไร ไม่เก็บประวัติ
        $this->saveLayout($this->input($this->layout()))->assertOk();
        $this->reset()->assertOk();
        $this->reset()->assertOk();

        $logs = AuditLog::where('target_table', 'ORG_CHART_LAYOUT')->orderBy('id')->get();
        $this->assertCount(2, $logs);
        $row = OrgChartLayout::sole();
        $code = fn (string $key) => Employee::find($this->employeeId($key))->employee_code;
        foreach ($logs as $log) {
            $this->assertSame([$this->users['hr']->id, $this->companyA->id, $row->id], [$log->user_id, $log->company_id, $log->target_id]);
        }
        $this->assertNull($logs[0]->old_values['moved_people']);
        $this->assertSame($code('emp').' → สมาชิก B-Sales', $logs[0]->new_values['moved_people']);
        $this->assertSame($code('admin'), $logs[0]->new_values['hidden_people']);
        $this->assertSame($code('admin'), $logs[1]->old_values['hidden_people']);
        $this->assertNull($logs[1]->new_values['hidden_people']);
        $this->assertSame($this->users['hr']->id, $row->updated_by);
    }

    public function test_oc17_layout_tells_the_automatic_place_of_everyone(): void
    {
        $this->sales->update(['lead_employee_id' => $this->employeeId('hr')]);
        $body = $this->input($this->layout());
        $this->move($body, 'hr', 'hidden_people');
        $this->move($body, 'emp', 'executives');
        $saved = $this->saveLayout($body)->assertOk()->json('data');

        foreach ([$saved, $this->layout()] as $data) {
            $people = [...$data['executives'], ...$data['unassigned'], ...$data['hidden_people']];
            foreach ($data['groups'] as $group) {
                $people = [...$people, ...$group['members'], ...array_filter([$group['lead'], $group['auto_lead']])];
            }
            $this->assertEquals([
                'sa' => 'executives',
                'admin' => 'unassigned',
                'hr' => "lead:team:{$this->sales->id}",
                'lead' => "lead:team:{$this->dev->id}",
                'emp' => "member:team:{$this->dev->id}",
                'emp2' => "member:team:{$this->dev->id}",
            ], array_combine(array_map($this->key(...), $people), array_column($people, 'auto_place')));
        }
        $this->assertStringNotContainsString('auto_place', $this->as('hr')->getJson(self::CHART)->assertOk()->getContent());
    }

    private function addUser(string $key, string $role, Company $company): void
    {
        $this->users[$key] = User::factory()->withRole($role)->forCompany($company)->create(['email' => "{$key}@example.com"]);
        $this->orderedCode($this->users[$key]);
    }

    private function orderedCode(User $user): void
    {
        Employee::whereKey($user->employee_id)->update(['employee_code' => sprintf('T%08d', $user->employee_id)]);
    }

    /** @return array<string, mixed> */
    private function chart(): array
    {
        return $this->as('lead')->getJson(self::CHART)->assertOk()->json('data');
    }

    /** @return array<string, mixed> */
    private function layout(string $key = 'hr'): array
    {
        return $this->as($key)->getJson(self::LAYOUT)->assertOk()->json('data');
    }

    /** @param array<string, mixed> $body */
    private function saveLayout(array $body): TestResponse
    {
        return $this->as('hr')->putJson(self::LAYOUT, $body);
    }

    private function reset(): TestResponse
    {
        return $this->as('hr')->deleteJson(self::LAYOUT.'?company_id='.$this->companyA->id);
    }

    /** สร้าง body ของ PUT จากผลของ GET แบบเดียวกับหน้าจอ @param array<string, mixed> $layout @return array<string, mixed> */
    private function input(array $layout): array
    {
        $ids = fn (array $people) => array_column($people, 'id');

        return [
            'company_id' => $layout['company']['id'],
            'version' => $layout['version'],
            'executives' => $ids($layout['executives']),
            'groups' => array_map(fn ($g) => [
                'key' => $g['key'], 'name' => $g['name'], 'hidden' => $g['hidden'],
                'lead_id' => $g['lead']['id'] ?? null, 'member_ids' => $ids($g['members']),
            ], $layout['groups']),
            'unassigned' => $ids($layout['unassigned']),
            'hidden_people' => $ids($layout['hidden_people']),
        ];
    }

    /**
     * ย้ายคนใน body · ปลายทาง: executives, unassigned, hidden_people, group:<ลำดับ>, group:<ลำดับ>:lead (หัวหน้าเดิมเป็นสมาชิก)
     *
     * @param  array<string, mixed>  $body
     */
    private function move(array &$body, string $key, string $to): void
    {
        $id = $this->employeeId($key);
        $without = fn (array $ids) => array_values(array_diff($ids, [$id]));
        foreach (['executives', 'unassigned', 'hidden_people'] as $list) {
            $body[$list] = $without($body[$list]);
        }
        foreach ($body['groups'] as &$group) {
            $group['member_ids'] = $without($group['member_ids']);
            $group['lead_id'] = $group['lead_id'] === $id ? null : $group['lead_id'];
        }
        unset($group);

        [$list, $index, $slot] = array_pad(explode(':', $to), 3, null);
        if ($list !== 'group') {
            $body[$list][] = $id;
        } elseif ($slot === null) {
            $body['groups'][$index]['member_ids'][] = $id;
        } else {
            if ($body['groups'][$index]['lead_id'] !== null) {
                $body['groups'][$index]['member_ids'][] = $body['groups'][$index]['lead_id'];
            }
            $body['groups'][$index]['lead_id'] = $id;
        }
    }

    /** @param array<string, mixed>|null $person */
    private function key(?array $person): ?string
    {
        return $person === null ? null : strtok($person['email'], '@');
    }

    /** ย่อแผนผังเป็นชื่อย่อ: ทีม = [หัวหน้า, ...สมาชิก] @param array<string, mixed> $chart @return array<string, mixed> */
    private function shape(array $chart): array
    {
        return [
            'executives' => array_map($this->key(...), $chart['executives']),
            'teams' => array_combine(array_column($chart['teams'], 'id'), array_map(
                fn ($team) => [$this->key($team['lead']), ...array_map($this->key(...), $team['members'])], $chart['teams'])),
            'unassigned' => array_map($this->key(...), $chart['unassigned']),
        ];
    }

    /** @param array<string, mixed> $chart @return array<string, mixed> */
    private function withoutTime(array $chart): array
    {
        unset($chart['updated_at']);

        return $chart;
    }
}
