<?php

namespace Tests\Feature\Employees;

use App\Models\Employee;
use App\Models\EmployeeProfile;
use App\Models\EmploymentPeriod;
use App\Models\LeaveQuota;
use App\Models\LeaveRequest;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** seed ขั้นต่ำของ test-plan: พนักงานคนไทยและต่างชาติระหว่างทดลองงาน · รันซ้ำได้โดยไม่สร้างข้อมูลซ้ำ */
class EmployeeSeederTest extends TestCase
{
    use RefreshDatabase;

    public function test_seed_creates_fake_employees_and_can_run_twice(): void
    {
        $_ENV['SEED_DEFAULT_PASSWORD'] = $_SERVER['SEED_DEFAULT_PASSWORD'] = 'Secret123';
        try {
            $this->seed(DatabaseSeeder::class);
            // dev.bat รัน seed ทุกครั้ง: ค่าที่แก้ระหว่างทดสอบต้องไม่ถูกรีเซ็ต
            Employee::where('employee_code', 'YES906')->sole()->employment->update(['employee_type' => 'permanent']);
            User::where('email', 'hr@example.com')->update(['is_active' => false]);
            $this->seed(DatabaseSeeder::class);
        } finally {
            unset($_ENV['SEED_DEFAULT_PASSWORD'], $_SERVER['SEED_DEFAULT_PASSWORD']);
        }

        // 9 คนจากบัญชี dev + 9 คนสำหรับหน้าทดลองงาน (Feature 8) + เพื่อนร่วมทีม Dev 3 คนจาก LeaveSeeder · รันซ้ำแล้วไม่เพิ่ม
        $this->assertSame(21, Employee::count());
        $this->assertSame(21, EmployeeProfile::count());
        $this->assertSame(21, EmploymentPeriod::whereNull('end_date')->count());

        // LeaveSeeder: เพื่อนร่วมทีมอยู่ทีมเดียวกับ Lead และใบลาไม่เพิ่มเมื่อรันซ้ำ
        $lead = Employee::where('employee_code', 'YES904')->sole();
        $this->assertSame(3, Employee::whereIn('employee_code', ['YES931', 'YES932', 'YES933'])
            ->whereHas('org', fn ($q) => $q->where('team_id', $lead->org->team_id))->count());
        // เพื่อนร่วมทีม 7 ใบ + Lead 6 ใบ + HR 6 ใบ (ถ้าสร้างซ้ำจะได้ 38)
        $this->assertSame(19, LeaveRequest::count());
        $this->assertSame(1, LeaveRequest::where('employee_id', $lead->id)->where('status', LeaveRequest::CANCELLED)->count());
        // ใบที่อนุมัติแล้วหักโควตาเหมือนอนุมัติจริง
        $this->assertSame(1.5, LeaveQuota::where('employee_id', $lead->id)->sum('used_days') + 0.0);
        $this->assertSame('permanent', Employee::where('employee_code', 'YES928')->sole()->employment->employee_type);
        $this->assertSame(['passed', 'in_probation'], Employee::where('employee_code', 'YES925')->sole()
            ->probations()->orderBy('id')->pluck('status')->all());
        $foreign = Employee::where('employee_code', 'YES907')->sole();
        $this->assertSame('foreign', $foreign->profile->nationality_type);
        $this->assertSame('probationary', $foreign->employment->employee_type);
        $this->assertSame('09:30:00', $foreign->employment->work_in_time);
        $this->assertNull(Employee::where('employee_code', 'YES901')->sole()->employment->supervisor_id);
        $this->assertSame('permanent', Employee::where('employee_code', 'YES906')->sole()->employment->employee_type);
        $this->assertFalse(User::where('email', 'hr@example.com')->sole()->is_active);
    }
}
