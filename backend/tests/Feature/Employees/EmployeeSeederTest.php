<?php

namespace Tests\Feature\Employees;

use App\Models\Employee;
use App\Models\EmployeeProfile;
use App\Models\EmploymentPeriod;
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
            $this->seed(DatabaseSeeder::class);
        } finally {
            unset($_ENV['SEED_DEFAULT_PASSWORD'], $_SERVER['SEED_DEFAULT_PASSWORD']);
        }

        $this->assertSame(9, Employee::count());
        $this->assertSame(9, EmployeeProfile::count());
        $this->assertSame(9, EmploymentPeriod::whereNull('end_date')->count());
        $foreign = Employee::where('employee_code', 'YES907')->sole();
        $this->assertSame('foreign', $foreign->profile->nationality_type);
        $this->assertSame('probationary', $foreign->employment->employee_type);
        $this->assertSame('09:30:00', $foreign->employment->work_in_time);
        $this->assertNull(Employee::where('employee_code', 'YES901')->sole()->employment->supervisor_id);
    }
}
