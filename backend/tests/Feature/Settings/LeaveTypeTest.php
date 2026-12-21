<?php

namespace Tests\Feature\Settings;

use App\Models\AuditLog;
use App\Models\LeaveQuota;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use Tests\Feature\Organization\OrganizationTestCase;

/** Feature 14 · ประเภทลา */
class LeaveTypeTest extends OrganizationTestCase
{
    /** @return array<string, mixed> */
    private function maternity(array $overrides = []): array
    {
        return array_merge([
            'name' => 'ลาคลอด',
            'default_days' => 120,
            'cert_required_days' => null,
            'team_overlap_ok' => true,
            'probation_exempt' => true,
            'counts_holidays' => true,
        ], $overrides);
    }

    public function test_super_admin_adds_and_edits_leave_types(): void
    {
        $id = $this->as('sa')->postJson('/api/v1/leave-types', $this->maternity())
            ->assertCreated()
            ->assertJsonPath('data.default_days', 120)
            ->assertJsonPath('data.probation_exempt', true)
            ->assertJsonPath('data.cert_required_days', null)
            ->json('data.id');

        $this->as('sa')->putJson("/api/v1/leave-types/{$id}", $this->maternity(['default_days' => 98.5]))
            ->assertOk()->assertJsonPath('data.default_days', 98.5);

        $this->as('sa')->getJson('/api/v1/leave-types?scope=all')->assertOk()->assertJsonCount(1, 'data');
        $this->assertSame(['create', 'update'], AuditLog::where('target_table', 'LEAVE_TYPE')->orderBy('id')->pluck('action')->all());
        $update = AuditLog::where('target_table', 'LEAVE_TYPE')->where('action', 'update')->sole();
        $this->assertSame(['name' => 'ลาคลอด', 'default_days' => 98.5], $update->new_values);
    }

    /** LT3 · ชื่อภาษาอังกฤษของประเภทลาต้องถูกเก็บและส่งกลับ (แก้บั๊กบันทึกแล้วค่าหาย 21 ธ.ค. 2569) */
    public function test_lt3_name_en_is_saved_returned_and_clearable(): void
    {
        $id = $this->as('sa')->postJson('/api/v1/leave-types', $this->maternity(['name_en' => 'Maternity Leave']))
            ->assertCreated()->assertJsonPath('data.name_en', 'Maternity Leave')->json('data.id');

        $this->as('sa')->putJson("/api/v1/leave-types/{$id}", $this->maternity(['name_en' => 'Maternity Leave (Paid)']))
            ->assertOk()->assertJsonPath('data.name_en', 'Maternity Leave (Paid)');
        $this->assertSame('Maternity Leave (Paid)', LeaveType::findOrFail($id)->name_en);
        $this->as('sa')->getJson('/api/v1/leave-types?scope=all')->assertJsonPath('data.0.name_en', 'Maternity Leave (Paid)');

        // เว้นว่าง = ล้างค่า · ยาวเกิน 100 ตัวอักษรปฏิเสธ
        $this->as('sa')->putJson("/api/v1/leave-types/{$id}", $this->maternity(['name_en' => '']))
            ->assertOk()->assertJsonPath('data.name_en', null);
        $this->as('sa')->putJson("/api/v1/leave-types/{$id}", $this->maternity(['name_en' => str_repeat('a', 101)]))
            ->assertStatus(422)->assertJsonValidationErrors(['name_en']);
    }

    public function test_max_days_sets_unpaid_limit_or_unlimited(): void
    {
        // ลาคลอดรับค่าจ้าง 60 วัน ลาได้สูงสุด 120 วัน · ลากิจเว้นว่าง = ไม่จำกัด (ทีมตกลง 11 ธ.ค. 2569)
        $this->as('sa')->postJson('/api/v1/leave-types', $this->maternity(['default_days' => 60, 'max_days' => 120]))
            ->assertCreated()->assertJsonPath('data.default_days', 60)->assertJsonPath('data.max_days', 120);
        $this->as('sa')->postJson('/api/v1/leave-types', $this->maternity(['name' => 'ลากิจ', 'default_days' => 3, 'max_days' => null]))
            ->assertCreated()->assertJsonPath('data.max_days', null);
        // วันสูงสุดต้องไม่น้อยกว่าวันรับค่าจ้าง
        $this->as('sa')->postJson('/api/v1/leave-types', $this->maternity(['name' => 'ลาบวช', 'default_days' => 15, 'max_days' => 10]))
            ->assertStatus(422)->assertJsonValidationErrors(['max_days']);
    }

    /** LT4 · วันลารับค่าจ้างและวันลาสูงสุดไม่มีเพดาน 365/366 (ผู้ใช้สั่ง 21 ธ.ค. 2569) เพดานเหลือเฉพาะขนาดคอลัมน์ */
    public function test_lt4_paid_and_max_days_accept_values_above_a_year(): void
    {
        $this->as('sa')->postJson('/api/v1/leave-types', $this->maternity(['name' => 'ลาพิเศษ', 'default_days' => 500, 'max_days' => 1200.5]))
            ->assertCreated()->assertJsonPath('data.default_days', 500)->assertJsonPath('data.max_days', 1200.5);
        $this->as('sa')->postJson('/api/v1/leave-types', $this->maternity(['name' => 'ลายาวมาก', 'default_days' => 9999.5, 'max_days' => 9999.5]))
            ->assertCreated();
        $this->as('sa')->postJson('/api/v1/leave-types', $this->maternity(['name' => 'ลาเกินคอลัมน์', 'default_days' => 10000]))
            ->assertStatus(422)->assertJsonValidationErrors(['default_days']);
        $this->as('sa')->postJson('/api/v1/leave-types', $this->maternity(['name' => 'ลาติดลบ', 'default_days' => -1]))
            ->assertStatus(422)->assertJsonValidationErrors(['default_days']);
    }

    public function test_name_is_unique_and_values_are_validated(): void
    {
        LeaveType::create($this->maternity());

        $this->as('sa')->postJson('/api/v1/leave-types', $this->maternity(['default_days' => 1.3, 'cert_required_days' => 0]))
            ->assertStatus(422)->assertJsonValidationErrors(['name', 'default_days', 'cert_required_days']);
        $this->as('sa')->postJson('/api/v1/leave-types', ['name' => 'ลาบวช'])
            ->assertStatus(422)->assertJsonValidationErrors(['default_days', 'team_overlap_ok', 'probation_exempt', 'counts_holidays']);
    }

    public function test_super_admin_deletes_unused_leave_type_with_its_quotas(): void
    {
        $type = LeaveType::create($this->maternity(['name' => 'ลาบวช', 'default_days' => 15]));
        $quota = LeaveQuota::create(['employee_id' => $this->employeeId('emp'), 'leave_type_id' => $type->id, 'year' => 2027, 'entitled_days' => 15, 'source' => LeaveQuota::AUTO]);

        // ลบได้เฉพาะ Super admin
        $this->as('hr')->deleteJson("/api/v1/leave-types/{$type->id}")->assertForbidden();

        $this->as('sa')->deleteJson("/api/v1/leave-types/{$type->id}")->assertOk();
        $this->assertDatabaseMissing('leave_types', ['id' => $type->id]);
        $this->assertDatabaseMissing('leave_quotas', ['id' => $quota->id]);
        $this->assertSame(['ลาบวช', null], [
            AuditLog::where('target_table', 'LEAVE_TYPE')->where('action', 'delete')->sole()->old_values['name'],
            AuditLog::where('target_table', 'LEAVE_TYPE')->where('action', 'delete')->sole()->new_values,
        ]);
        $this->as('sa')->deleteJson("/api/v1/leave-types/{$type->id}")->assertNotFound();
    }

    public function test_leave_type_with_leave_requests_cannot_be_deleted(): void
    {
        $type = LeaveType::create($this->maternity());
        LeaveRequest::create([
            'employee_id' => $this->employeeId('emp'), 'leave_type_id' => $type->id,
            'start_date' => '2027-03-15', 'end_date' => '2027-03-15', 'period' => 'full',
            'reason' => 'ทดสอบ', 'status' => LeaveRequest::PENDING,
        ]);

        $this->as('sa')->deleteJson("/api/v1/leave-types/{$type->id}")
            ->assertStatus(409)->assertJsonPath('code', 'LEAVE_TYPE_IN_USE');
        $this->assertDatabaseHas('leave_types', ['id' => $type->id]);
    }
}
