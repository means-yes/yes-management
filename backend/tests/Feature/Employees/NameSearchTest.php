<?php

namespace Tests\Feature\Employees;

use App\Models\Attendance;
use App\Models\EmployeeProfile;
use Illuminate\Support\Carbon;
use Tests\Feature\Organization\OrganizationTestCase;

/** ค้นหาพนักงานได้ทั้งชื่อไทยและอังกฤษทุกช่องค้นหา (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan NS1, NS2) */
class NameSearchTest extends OrganizationTestCase
{
    /** ทุกคำค้นต้องเจอพนักงานคนเดียวกัน: ชื่อ นามสกุล ชื่อเล่น ทั้งสองภาษา ชื่อเต็มแบบมีเว้นวรรค และตัวพิมพ์เล็ก */
    private const TERMS = ['สมชาย', 'ใจดี', 'ชาย', 'Somchai', 'jaidee', 'Chai', 'สมชาย ใจดี', 'somchai jaidee'];

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2027-03-10 10:00:00', 'Asia/Bangkok'));
        EmployeeProfile::updateOrCreate(['employee_id' => $this->employeeId('emp')], [
            'nationality_type' => 'thai', 'title_prefix' => 'นาย',
            'first_name_th' => 'สมชาย', 'last_name_th' => 'ใจดี', 'first_name_en' => 'Somchai', 'last_name_en' => 'Jaidee',
            'nickname_th' => 'ชาย', 'nickname_en' => 'Chai', 'birth_date' => '1995-01-01', 'gender' => 'male',
        ]);
    }

    public function test_ns1_every_name_form_finds_the_employee_on_each_search_endpoint(): void
    {
        Attendance::create([
            'employee_id' => $this->employeeId('emp'), 'work_date' => '2027-03-09',
            'check_in' => '2027-03-09 09:30:00', 'check_out' => '2027-03-09 18:31:00', 'status' => Attendance::ON_TIME,
        ]);

        foreach (self::TERMS as $term) {
            $q = urlencode($term);
            $this->as('hr')->getJson("/api/v1/employees?q={$q}")->assertOk()
                ->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.id', $this->employeeId('emp'));
            $this->as('sa')->getJson("/api/v1/accounts?q={$q}")->assertOk()
                ->assertJsonCount(1, 'data')->assertJsonPath('data.0.email', 'emp@example.com');
            $this->as('hr')->getJson("/api/v1/attendances?date_from=2027-03-09&date_to=2027-03-09&q={$q}")->assertOk()
                ->assertJsonCount(1, 'data');
        }

        // คำที่ไม่ตรงใคร · อักขระพิเศษของ LIKE (%) ไม่กลายเป็นตัวแทนทุกตัวอักษร · HR บริษัท B ค้นคนบริษัท A ไม่เจอ
        $this->as('hr')->getJson('/api/v1/employees?q=Nobody')->assertJsonPath('meta.total', 0);
        $this->as('hr')->getJson('/api/v1/employees?q='.urlencode('%'))->assertJsonPath('meta.total', 0);
        $this->as('hrB')->getJson('/api/v1/employees?q=Somchai')->assertJsonPath('meta.total', 0);

        // scope กลางที่หน้าทรัพย์สินและบอร์ดข้อเสนอแนะใช้ร่วมกัน
        foreach (self::TERMS as $term) {
            $this->assertSame(1, EmployeeProfile::query()->matchingName($term)->count(), $term);
        }
    }

    public function test_ns2_payloads_send_search_names_for_screens_that_filter_themselves(): void
    {
        $expected = ['สมชาย ใจดี', 'Somchai Jaidee', 'ชาย', 'Chai'];

        $this->as('hr')->getJson('/api/v1/employees?q=Somchai')->assertJsonPath('data.0.search_names', $expected);
        $this->as('sa')->getJson('/api/v1/accounts?q=Somchai')->assertJsonPath('data.0.search_names', $expected);
        // บัญชีที่ยังไม่มีข้อมูลหน้า 1 ได้รายการว่าง
        $this->as('sa')->getJson('/api/v1/accounts?q=empB')->assertJsonPath('data.0.search_names', []);
    }
}
