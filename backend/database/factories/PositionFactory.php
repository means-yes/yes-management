<?php

namespace Database\Factories;

use App\Models\Company;
use App\Models\Position;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<Position> ข้อมูลสมมติเท่านั้น */
class PositionFactory extends Factory
{
    public function definition(): array
    {
        return [
            'company_id' => Company::factory(),
            'name' => 'ตำแหน่งทดสอบ '.fake()->unique()->numberBetween(1, 9999),
        ];
    }
}
