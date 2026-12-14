<?php

namespace Database\Factories;

use App\Models\Company;
use App\Models\OfficeLocation;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<OfficeLocation> ข้อมูลสมมติเท่านั้น (IP ช่วง 203.0.113.0/24 สงวนไว้สำหรับเอกสาร) */
class OfficeLocationFactory extends Factory
{
    public function definition(): array
    {
        return [
            'company_id' => Company::factory(),
            'name' => 'จุดทดสอบ '.fake()->unique()->numberBetween(1, 9999),
            'wifi_name' => 'Test-WiFi',
            'wifi_ip' => '203.0.113.'.fake()->numberBetween(1, 254),
            'latitude' => 13.7563,
            'longitude' => 100.5018,
            'radius_m' => 100,
        ];
    }
}
