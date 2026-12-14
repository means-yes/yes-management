<?php

namespace Tests\Feature\Settings;

use App\Models\AuditLog;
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

    public function test_name_is_unique_and_values_are_validated(): void
    {
        LeaveType::create($this->maternity());

        $this->as('sa')->postJson('/api/v1/leave-types', $this->maternity(['default_days' => 1.3, 'cert_required_days' => 0]))
            ->assertStatus(422)->assertJsonValidationErrors(['name', 'default_days', 'cert_required_days']);
        $this->as('sa')->postJson('/api/v1/leave-types', ['name' => 'ลาบวช'])
            ->assertStatus(422)->assertJsonValidationErrors(['default_days', 'team_overlap_ok', 'probation_exempt', 'counts_holidays']);
    }

    public function test_leave_types_cannot_be_deleted(): void
    {
        $type = LeaveType::create($this->maternity());

        $this->as('sa')->deleteJson("/api/v1/leave-types/{$type->id}")->assertStatus(405);
        $this->assertDatabaseHas('leave_types', ['id' => $type->id]);
    }
}
