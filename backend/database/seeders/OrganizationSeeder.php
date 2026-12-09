<?php

namespace Database\Seeders;

use App\Models\Company;
use App\Models\Employee;
use App\Models\EmployeeOrg;
use App\Models\OfficeLocation;
use App\Models\Position;
use App\Models\Team;
use Illuminate\Database\Seeder;

/**
 * ข้อมูลองค์กรสมมติ (Feature 2): ตำแหน่งงาน ทีม 2 ทีม และจุด check in บริษัทละ 1 จุด (test-plan หัวข้อข้อมูลทดสอบ)
 * IP ใช้ช่วง 203.0.113.0/24 ที่สงวนไว้สำหรับเอกสาร ห้ามใส่ IP หรือพิกัดของสำนักงานจริง
 * radius_m = 100 คือค่าเริ่มต้นตามกติกา ใส่ที่ seed ตาม CLAUDE.md (Super admin แก้ได้ภายหลังจากหน้าองค์กร)
 * ต้องเรียกหลัง DevAccountSeeder เพื่อกำหนด Lead และสมาชิกทีมให้บัญชีสมมติ
 */
class OrganizationSeeder extends Seeder
{
    public function run(): void
    {
        [$first, $second] = Company::query()->orderBy('id')->take(2)->get()->all();

        $positions = [];
        foreach ([
            [$first, 'Web Developer'], [$first, 'UX/UI Designer'], [$first, 'HR Officer'], [$first, 'Team Lead'],
            [$second, 'Web Developer'], [$second, 'QA Engineer'],
        ] as [$company, $name]) {
            $positions[$company->id][$name] = Position::firstOrCreate(['company_id' => $company->id, 'name' => $name]);
        }

        $locations = [];
        foreach ([
            [$first, 'สำนักงานใหญ่ บริษัท ตัวอย่าง หนึ่ง', 'Example-Office-1', '203.0.113.10', 13.7563000, 100.5018000],
            [$second, 'สำนักงานใหญ่ บริษัท ตัวอย่าง สอง', 'Example-Office-2', '203.0.113.20', 13.7460000, 100.5340000],
        ] as [$company, $name, $wifi, $ip, $lat, $lng]) {
            $locations[$company->id] = OfficeLocation::firstOrCreate(
                ['company_id' => $company->id, 'name' => $name],
                ['wifi_name' => $wifi, 'wifi_ip' => $ip, 'latitude' => $lat, 'longitude' => $lng, 'radius_m' => 100],
            );
        }

        $devTeam = Team::firstOrCreate(['company_id' => $first->id, 'name' => 'ทีม Dev']);
        Team::firstOrCreate(['company_id' => $first->id, 'name' => 'ทีม Design']);
        Team::firstOrCreate(['company_id' => $second->id, 'name' => 'ทีม Dev']);

        // บัญชีสมมติจาก DevAccountSeeder (ถ้าข้ามการสร้างบัญชีไว้ ส่วนนี้จะไม่ทำอะไร)
        $lead = Employee::where('employee_code', 'YES904')->first();
        // ใส่เฉพาะเมื่อยังว่าง เพราะ dev.bat รัน seed ทุกครั้ง ห้ามเขียนทับที่แก้ไว้ระหว่างทดสอบ
        if ($lead !== null && $devTeam->lead_employee_id === null) {
            $devTeam->update(['lead_employee_id' => $lead->id]);
        }

        foreach ([
            'YES904' => [$devTeam, 'Team Lead'],
            'YES905' => [$devTeam, 'Web Developer'],
        ] as $code => [$team, $position]) {
            $employee = Employee::where('employee_code', $code)->first();
            if ($employee === null) {
                continue;
            }
            EmployeeOrg::where('employee_id', $employee->id)->whereNull('team_id')->update([
                'team_id' => $team->id,
                'position_id' => $positions[$team->company_id][$position]->id,
                'location_id' => $locations[$team->company_id]->id,
            ]);
        }
    }
}
