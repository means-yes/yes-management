<?php

namespace Database\Factories;

use App\Models\Company;
use App\Models\Employee;
use App\Models\EmployeeOrg;
use App\Models\Role;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/** @extends Factory<User> ข้อมูลสมมติเท่านั้น */
class UserFactory extends Factory
{
    public function definition(): array
    {
        return [
            'employee_id' => Employee::factory(),
            'role_id' => fn () => Role::firstOrCreate(['code' => Role::EMPLOYEE], ['name' => 'พนักงาน'])->id,
            'email' => fake()->unique()->userName().'@example.com',
            'email_verified_at' => now(),
            'password' => 'Secret123',
            'is_active' => true,
            'remember_token' => Str::random(10),
        ];
    }

    /** ทุกบัญชีต้องสังกัดบริษัท ถ้าไม่ระบุใช้บริษัทแรกในระบบ (หรือสร้างใหม่) */
    public function configure(): static
    {
        return $this->afterCreating(function (User $user) {
            if (EmployeeOrg::where('employee_id', $user->employee_id)->exists()) {
                return;
            }
            $company = Company::query()->orderBy('id')->first() ?? Company::factory()->create();
            EmployeeOrg::create(['employee_id' => $user->employee_id, 'company_id' => $company->id]);
        });
    }

    public function forCompany(Company $company): static
    {
        // ใช้ afterCreating เพราะ state อื่นที่เรียกต่อจะสร้าง factory ใหม่และไม่พาค่าที่เก็บในตัวแปรไปด้วย
        return $this->afterCreating(function (User $user) use ($company) {
            EmployeeOrg::updateOrCreate(['employee_id' => $user->employee_id], ['company_id' => $company->id]);
        });
    }

    /** บัญชีที่ HR เพิ่งสร้าง ยังไม่ได้ยืนยันอีเมลและตั้งรหัสผ่าน */
    public function pendingSetup(): static
    {
        return $this->state(fn () => ['email_verified_at' => null, 'password' => null]);
    }

    public function inactive(): static
    {
        return $this->state(fn () => ['is_active' => false]);
    }

    public function withRole(string $code): static
    {
        return $this->state(fn () => [
            'role_id' => Role::firstOrCreate(['code' => $code], ['name' => $code])->id,
        ]);
    }
}
