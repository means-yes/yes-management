<?php

namespace Database\Factories;

use App\Models\Company;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<Company> ข้อมูลสมมติเท่านั้น */
class CompanyFactory extends Factory
{
    public function definition(): array
    {
        return [
            'name' => 'บริษัท ทดสอบ '.fake()->unique()->numberBetween(1, 999).' จำกัด',
            'branch' => 'สำนักงานใหญ่',
            'address' => null,
            'phone' => null,
        ];
    }
}
