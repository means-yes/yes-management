<?php

namespace Database\Factories;

use App\Models\Employee;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<Employee> */
class EmployeeFactory extends Factory
{
    public function definition(): array
    {
        return [
            'employee_code' => 'YES'.fake()->unique()->numerify('###'),
            'status' => Employee::STATUS_ACTIVE,
        ];
    }
}
