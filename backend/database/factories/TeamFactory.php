<?php

namespace Database\Factories;

use App\Models\Company;
use App\Models\Team;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<Team> ข้อมูลสมมติเท่านั้น */
class TeamFactory extends Factory
{
    public function definition(): array
    {
        return [
            'company_id' => Company::factory(),
            'lead_employee_id' => null,
            'name' => 'ทีมทดสอบ '.fake()->unique()->numberBetween(1, 9999),
        ];
    }
}
