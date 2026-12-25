<?php

namespace Tests\Feature\Employees;

/** Feature 3 · ชื่อมหาวิทยาลัยของนักศึกษาฝึกงาน (25 ธ.ค. 2569 · test-plan UN1) */
class UniversityNameTest extends EmployeeTestCase
{
    public function test_un1_university_name_is_saved_and_survives_unrelated_edits(): void
    {
        $payload = $this->payload(null, [
            'profile' => ['university_name' => 'มหาวิทยาลัยตัวอย่าง'],
            'employment' => ['role_code' => 'INTERN', 'employee_type' => 'intern', 'employment_type' => 'unpaid'],
        ]);
        $id = $this->as('hr')->postJson('/api/v1/employees', $payload)->assertCreated()
            ->assertJsonPath('data.profile.university_name', 'มหาวิทยาลัยตัวอย่าง')->json('data.id');

        // หน้าจอที่ไม่ส่งช่องนี้ต้องไม่ล้างค่าเดิม
        $profile = array_diff_key($payload['profile'], ['university_name' => 1, 'national_id' => 1]);
        $this->as('hr')->putJson("/api/v1/employees/{$id}", ['profile' => ['nickname_th' => 'ใหม่'] + $profile])->assertOk()
            ->assertJsonPath('data.profile.nickname_th', 'ใหม่')->assertJsonPath('data.profile.university_name', 'มหาวิทยาลัยตัวอย่าง');

        $payload['profile'] = ['university_name' => str_repeat('ก', 151)] + $this->payload()['profile'];
        $payload['contact']['email'] = 'another@example.com';
        $this->as('hr')->postJson('/api/v1/employees', $payload)->assertStatus(422)->assertJsonValidationErrorFor('profile.university_name');
    }
}
