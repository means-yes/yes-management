<?php

namespace Tests\Feature\Employees;

use App\Models\Asset;
use App\Models\AuditLog;
use App\Models\Employee;
use App\Models\Role;
use App\Models\User;
use App\Support\Employees\EmployeeCode;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/** Feature 3 · ลบพนักงานถาวรโดย Super admin (test-plan FD1–FD6) */
class EmployeeForceDeleteTest extends EmployeeTestCase
{
    private int $leaveTypeId;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->leaveTypeId = DB::table('leave_types')->insertGetId([
            'name' => 'ลากิจ', 'team_overlap_ok' => true, 'default_days' => 3, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function remove(string $actor, Employee $target, ?string $code = null)
    {
        return $this->as($actor)->deleteJson("/api/v1/employees/{$target->id}", [
            'confirm_code' => $code ?? $target->employee_code, 'reason' => 'บันทึกซ้ำโดยไม่ตั้งใจ',
        ]);
    }

    /** ใบลาพร้อมไฟล์แนบ ลงเวลาพร้อมคำขอแก้เวลา คำขอทรัพย์สิน และประวัติอนุมัติของแต่ละคำขอ */
    private function seedActivity(Employee $employee, int $approverUserId): array
    {
        $now = now();
        $leaveId = DB::table('leave_requests')->insertGetId([
            'employee_id' => $employee->id, 'leave_type_id' => $this->leaveTypeId, 'approver_id' => $approverUserId,
            'start_date' => '2027-02-01', 'end_date' => '2027-02-01', 'period' => 'full', 'reason' => 'ธุระ',
            'status' => 'approved', 'created_at' => $now, 'updated_at' => $now,
        ]);
        $file = "leave-certificates/{$leaveId}/cert.enc";
        Storage::disk('local')->put($file, 'encrypted');
        DB::table('attachments')->insert(['leave_request_id' => $leaveId, 'file_url' => $file, 'original_name' => 'cert.pdf']);

        $attendanceId = DB::table('attendances')->insertGetId([
            'employee_id' => $employee->id, 'work_date' => '2027-02-02', 'status' => 'on_time', 'created_at' => $now, 'updated_at' => $now,
        ]);
        $correctionId = DB::table('time_corrections')->insertGetId([
            'attendance_id' => $attendanceId, 'approver_id' => $approverUserId, 'reason' => 'ลืมลงเวลา', 'status' => 'approved',
            'created_at' => $now, 'updated_at' => $now,
        ]);

        $assetId = DB::table('assets')->insertGetId([
            'asset_code' => 'NB-'.$employee->id, 'company_id' => $this->companyA->id, 'holder_id' => $employee->id, 'name' => 'Notebook',
            'type' => 'laptop', 'status' => Asset::IN_USE, 'condition' => 'ดี', 'assigned_at' => '2027-01-05', 'created_at' => $now, 'updated_at' => $now,
        ]);
        $assetRequestId = DB::table('asset_requests')->insertGetId([
            'asset_id' => $assetId, 'employee_id' => $employee->id, 'approver_id' => $approverUserId, 'type' => 'borrow',
            'reason' => 'ใช้ทำงาน', 'status' => 'approved', 'created_at' => $now, 'updated_at' => $now,
        ]);

        foreach (['leave' => $leaveId, 'time_correction' => $correctionId, 'asset' => $assetRequestId] as $type => $id) {
            DB::table('approval_logs')->insert(['actor_id' => $approverUserId, 'request_type' => $type, 'request_id' => $id, 'action' => 'approve']);
        }

        return compact('leaveId', 'file', 'attendanceId', 'correctionId', 'assetId', 'assetRequestId');
    }

    public function test_fd1_super_admin_removes_employee_with_all_their_data(): void
    {
        $employee = $this->createEmployee('hr');
        $userId = $employee->user->id;
        $rows = $this->seedActivity($employee, $this->users['hr']->id);

        $this->remove('sa', $employee)->assertOk()->assertJsonPath('message', "ลบพนักงาน {$employee->employee_code} และข้อมูลทั้งหมดออกจากระบบถาวรเรียบร้อยแล้ว");

        $this->assertDatabaseMissing('employees', ['id' => $employee->id]);
        $this->assertDatabaseMissing('users', ['id' => $userId]);
        foreach (['employee_profiles', 'employee_contacts', 'employee_addresses', 'emergency_contacts', 'employments',
            'employment_periods', 'employee_orgs', 'probations', 'attendances', 'leave_requests', 'asset_requests'] as $table) {
            $this->assertDatabaseMissing($table, ['employee_id' => $employee->id]);
        }
        $this->assertDatabaseMissing('time_corrections', ['id' => $rows['correctionId']]);
        $this->assertDatabaseMissing('attachments', ['leave_request_id' => $rows['leaveId']]);
        $this->assertSame(0, DB::table('approval_logs')->count());
        Storage::disk('local')->assertMissing($rows['file']);

        // ทรัพย์สินที่ถืออยู่คืนเข้าคลัง
        $this->assertDatabaseHas('assets', ['id' => $rows['assetId'], 'holder_id' => null, 'status' => Asset::AVAILABLE, 'assigned_at' => null]);

        // AUDIT_LOG ระบุผู้ลบ รหัส และเหตุผล แต่ไม่มีเลขบัตรประชาชน
        $log = AuditLog::where('target_table', 'EMPLOYEE')->where('action', 'delete')->sole();
        $this->assertSame($this->users['sa']->id, $log->user_id);
        $this->assertSame($employee->employee_code, $log->old_values['employee_code']);
        $this->assertSame('บันทึกซ้ำโดยไม่ตั้งใจ', $log->reason);
        $this->assertStringNotContainsString('1000000001', json_encode($log->old_values));
    }

    public function test_fd2_history_approved_by_removed_person_stays_without_approver(): void
    {
        // HR คนนี้อนุมัติคำขอให้ emp แล้วถูกลบ
        $hr = $this->users['hr'];
        $rows = $this->seedActivity($this->users['emp']->employee, $hr->id);

        $this->remove('sa', $hr->employee)->assertOk();

        $this->assertDatabaseHas('leave_requests', ['id' => $rows['leaveId'], 'approver_id' => null]);
        $this->assertDatabaseHas('time_corrections', ['id' => $rows['correctionId'], 'approver_id' => null]);
        $this->assertSame(3, DB::table('approval_logs')->whereNull('actor_id')->count());
        $this->assertDatabaseHas('assets', ['id' => $rows['assetId'], 'holder_id' => $this->employeeId('emp'), 'status' => Asset::IN_USE]);
    }

    public function test_fd3_only_super_admin_can_remove(): void
    {
        $employee = $this->createEmployee('hr');

        foreach (['admin', 'hr', 'lead', 'emp'] as $actor) {
            $this->remove($actor, $employee)->assertForbidden();
        }
        $this->assertDatabaseHas('employees', ['id' => $employee->id]);
    }

    public function test_fd4_cannot_remove_self_or_another_super_admin(): void
    {
        $this->remove('sa', $this->users['sa']->employee)->assertForbidden()->assertJsonPath('code', 'CANNOT_DELETE_SELF');

        $otherSa = User::factory()->withRole(Role::SUPER_ADMIN)->forCompany($this->companyB)->create()->employee;
        $this->remove('sa', $otherSa)->assertForbidden()->assertJsonPath('code', 'CANNOT_DELETE_SUPER_ADMIN');

        $this->assertDatabaseHas('employees', ['id' => $otherSa->id]);
    }

    public function test_fd5_wrong_confirmation_code_removes_nothing(): void
    {
        $employee = $this->createEmployee('hr');

        $this->remove('sa', $employee, 'YES-WRONG')->assertStatus(422)->assertJsonValidationErrors(['confirm_code']);
        $this->as('sa')->deleteJson("/api/v1/employees/{$employee->id}")->assertStatus(422)->assertJsonValidationErrors(['confirm_code']);

        $this->assertDatabaseHas('employees', ['id' => $employee->id]);
    }

    public function test_fd6_removed_employee_code_can_be_given_to_someone_new(): void
    {
        $employee = $this->createEmployee('hr');
        $code = $employee->employee_code;

        // ใช้รหัสอื่นจนเต็ม เหลือว่างเฉพาะรหัสที่จะถูกลบ เพื่อให้ผลการสุ่มแน่นอน
        $used = Employee::pluck('employee_code')->flip();
        $fill = collect(range(0, 999))->map(fn ($n) => EmployeeCode::PREFIX.str_pad((string) $n, 3, '0', STR_PAD_LEFT))
            ->reject(fn ($c) => $used->has($c))
            ->map(fn ($c) => ['employee_code' => $c, 'status' => 'resigned', 'created_at' => now(), 'updated_at' => now()]);
        $fill->chunk(200)->each(fn ($chunk) => DB::table('employees')->insert($chunk->values()->all()));

        $this->remove('sa', $employee)->assertOk();

        $this->assertSame($code, EmployeeCode::next());
    }
}
