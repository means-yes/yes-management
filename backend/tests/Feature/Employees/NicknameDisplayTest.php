<?php

namespace Tests\Feature\Employees;

use App\Models\Attendance;
use App\Models\Employee;
use App\Models\EmployeeProfile;
use Illuminate\Support\Carbon;
use Tests\Feature\Organization\OrganizationTestCase;

/** ชื่อพนักงานทุกหน้าต่อท้ายด้วยชื่อเล่นในวงเล็บ ชาวต่างชาติใช้ชื่อเล่นอังกฤษ (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan NK1) */
class NicknameDisplayTest extends OrganizationTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2027-03-10 10:00:00', 'Asia/Bangkok'));
    }

    private function profile(array $values): void
    {
        EmployeeProfile::updateOrCreate(['employee_id' => $this->employeeId('emp')], array_merge([
            'nationality_type' => 'thai', 'title_prefix' => 'นาย',
            'first_name_th' => 'สมชาย', 'last_name_th' => 'ใจดี', 'first_name_en' => 'Somchai', 'last_name_en' => 'Jaidee',
            'nickname_th' => 'ชาย', 'nickname_en' => 'Chai', 'birth_date' => '1995-01-01', 'gender' => 'male',
        ], $values));
    }

    private function label(): string
    {
        return Employee::with('profile')->findOrFail($this->employeeId('emp'))->labelName();
    }

    public function test_nk1_names_carry_nickname_in_parentheses(): void
    {
        $this->profile([]);
        Attendance::create([
            'employee_id' => $this->employeeId('emp'), 'work_date' => '2027-03-09',
            'check_in' => '2027-03-09 09:30:00', 'check_out' => '2027-03-09 18:31:00', 'status' => Attendance::ON_TIME,
        ]);

        // labelName ต่อจาก displayName ซึ่งมีคำนำหน้าชื่อ (เหมือนตัวอย่างของผู้ใช้ "นายมุมิน มุมิน (มีน)")
        $this->assertSame('นายสมชาย ใจดี (ชาย)', $this->label());
        $this->as('sa')->getJson('/api/v1/accounts?q=Somchai')->assertJsonPath('data.0.full_name', 'สมชาย ใจดี (ชาย)');
        $this->as('hr')->getJson('/api/v1/attendances?date_from=2027-03-09&date_to=2027-03-09&q=Somchai')
            ->assertJsonPath('data.0.employee.name', 'นายสมชาย ใจดี (ชาย)');

        // รายชื่อพนักงานส่งชื่อดิบกับชื่อเล่นแยกกัน หน้าจอต่อเอง (ไม่ซ้ำ 2 ครั้ง)
        $this->as('hr')->getJson('/api/v1/employees?q=Somchai')
            ->assertJsonPath('data.0.full_name_th', 'นายสมชาย ใจดี')
            ->assertJsonPath('data.0.nickname_th', 'ชาย')
            ->assertJsonPath('data.0.nickname_en', 'Chai');
    }

    public function test_nk1_foreigner_uses_english_nickname_and_blank_nickname_adds_nothing(): void
    {
        // ชาวต่างชาติ: ชื่ออังกฤษ + ชื่อเล่นอังกฤษ
        $this->profile(['nationality_type' => 'foreign', 'first_name_th' => null, 'last_name_th' => null,
            'first_name_en' => 'John', 'last_name_en' => 'Smith', 'nickname_th' => 'จอน', 'nickname_en' => 'Johnny']);
        $this->assertSame('Mr. John Smith (Johnny)', $this->label());

        // ชาวต่างชาติที่ไม่มีชื่อเล่นอังกฤษ ใช้ชื่อเล่นไทยแทน
        $this->profile(['nationality_type' => 'foreign', 'first_name_th' => null, 'last_name_th' => null,
            'first_name_en' => 'John', 'last_name_en' => 'Smith', 'nickname_th' => 'จอน', 'nickname_en' => null]);
        $this->assertSame('Mr. John Smith (จอน)', $this->label());

        // ไม่มีชื่อเล่น ไม่ใส่วงเล็บ · ชื่อเล่นซ้ำกับชื่อจริง ไม่ใส่ซ้ำ
        $this->profile(['nickname_th' => null, 'nickname_en' => null]);
        $this->assertSame('นายสมชาย ใจดี', $this->label());
        $this->profile(['nickname_th' => 'สมชาย', 'nickname_en' => null]);
        $this->assertSame('นายสมชาย ใจดี', $this->label());
    }

    /** NK2 คำนำหน้าตรงกับสัญชาติตอนบันทึก และตรงกับภาษาของชื่อตอนแสดง ทั้งชายและหญิง */
    public function test_nk2_title_prefix_follows_nationality_and_name_language(): void
    {
        $stored = fn () => EmployeeProfile::where('employee_id', $this->employeeId('emp'))->value('title_prefix');
        $foreign = ['nationality_type' => 'foreign', 'first_name_th' => null, 'last_name_th' => null, 'first_name_en' => 'Anna', 'last_name_en' => 'Lee',
            'nickname_th' => null, 'nickname_en' => null, 'gender' => 'female'];

        // ต่างชาติส่งคำนำหน้าไทยมา บันทึกเป็นภาษาอังกฤษ นางสาว → Ms. · นาง → Mrs. · นาย → Mr.
        foreach (['นางสาว' => 'Ms.', 'นาง' => 'Mrs.', 'นาย' => 'Mr.'] as $sent => $expected) {
            $this->profile(['title_prefix' => $sent] + $foreign);
            $this->assertSame($expected, $stored());
            $this->assertSame("{$expected} Anna Lee", $this->label());
        }

        // คนไทยส่งคำนำหน้าอังกฤษมา บันทึกเป็นภาษาไทย
        $this->profile(['title_prefix' => 'Ms.', 'first_name_th' => 'สมหญิง', 'gender' => 'female', 'nickname_th' => null, 'nickname_en' => null]);
        $this->assertSame('นางสาว', $stored());
        $this->assertSame('นางสาวสมหญิง ใจดี', $this->label());

        // คนไทยที่ยังไม่มีชื่อไทย แสดงชื่ออังกฤษพร้อมคำนำหน้าอังกฤษ (ค่าที่บันทึกยังเป็นภาษาไทย)
        $this->profile(['title_prefix' => 'นาง', 'first_name_th' => null, 'last_name_th' => null, 'nickname_th' => null, 'nickname_en' => null]);
        $this->assertSame('นาง', $stored());
        $this->assertSame('Mrs. Somchai Jaidee', $this->label());
    }
}
