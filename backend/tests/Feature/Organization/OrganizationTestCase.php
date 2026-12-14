<?php

namespace Tests\Feature\Organization;

use App\Models\Company;
use App\Models\EmployeeOrg;
use App\Models\EmployeeProfile;
use App\Models\Role;
use App\Models\User;
use Tests\Feature\Auth\AuthTestCase;

/** ฐานของเทสต์ Feature 2: ผู้ใช้ทุก role ในบริษัท A และ HR, Employee ในบริษัท B */
abstract class OrganizationTestCase extends AuthTestCase
{
    protected Company $companyA;

    protected Company $companyB;

    /** @var array<string, User> */
    protected array $users = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->companyA = Company::factory()->create(['name' => 'บริษัท เอ จำกัด']);
        $this->companyB = Company::factory()->create(['name' => 'บริษัท บี จำกัด']);

        foreach ([
            'sa' => [Role::SUPER_ADMIN, $this->companyA],
            'admin' => [Role::ADMIN, $this->companyA],
            'hr' => [Role::HR, $this->companyA],
            'lead' => [Role::LEAD, $this->companyA],
            'emp' => [Role::EMPLOYEE, $this->companyA],
            'hrB' => [Role::HR, $this->companyB],
            'empB' => [Role::EMPLOYEE, $this->companyB],
        ] as $key => [$role, $company]) {
            $this->users[$key] = User::factory()->withRole($role)->forCompany($company)->create(['email' => "{$key}@example.com"]);
        }
    }

    /** สลับผู้ใช้ภายในเทสต์เดียว (ดูเหตุผลใน AccountManagementTest::switchTo) */
    protected function as(string $key): static
    {
        $this->app['auth']->forgetGuards();
        $this->flushSession();

        return $this->actingAs($this->users[$key], 'web');
    }

    protected function employeeId(string $key): int
    {
        return $this->users[$key]->employee_id;
    }

    /** @param array<string, int|null> $values */
    protected function assignOrg(string $key, array $values): void
    {
        EmployeeOrg::where('employee_id', $this->employeeId($key))->update($values);
    }

    /** กำหนดเพศของพนักงาน (ข้อมูลสมมติ) ใช้กับกติกาลาคลอดเฉพาะพนักงานหญิง */
    protected function setGender(string $key, string $gender): void
    {
        EmployeeProfile::updateOrCreate(['employee_id' => $this->employeeId($key)], [
            'nationality_type' => 'thai', 'title_prefix' => $gender === 'female' ? 'นางสาว' : 'นาย',
            'first_name_th' => 'สมมติ', 'last_name_th' => $key, 'first_name_en' => 'Test', 'last_name_en' => $key,
            'birth_date' => '1995-01-01', 'gender' => $gender,
        ]);
    }
}
