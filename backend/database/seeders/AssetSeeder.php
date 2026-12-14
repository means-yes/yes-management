<?php

namespace Database\Seeders;

use App\Models\Asset;
use App\Models\AssetRequest;
use App\Models\Company;
use App\Models\Employee;
use App\Models\User;
use Illuminate\Database\Seeder;

/**
 * ทรัพย์สินสมมติ (Feature 10) สำหรับทดสอบหน้าทรัพย์สินของฉัน ทะเบียนทรัพย์สิน และการอนุมัติคำขอ
 * - ทุกบริษัทมีของในคลัง ถูกยืม ส่งซ่อม ปลดระวาง และประกันใกล้หมด
 * - employee@example.com ถือครอง 2 ชิ้น และมีคำขอเปลี่ยนรออนุมัติ · lead@example.com มีคำขอยืมรออนุมัติ
 * วันที่นับจากวันที่รัน · รันซ้ำไม่สร้างเพิ่ม (dev.bat รัน seed ทุกครั้ง) · เป็นข้อมูลสมมติทั้งหมด
 */
class AssetSeeder extends Seeder
{
    public function run(): void
    {
        if (Asset::exists()) {
            return;
        }

        $employee = User::where('email', 'employee@example.com')->first()?->employee;
        $lead = User::where('email', 'lead@example.com')->first()?->employee;

        foreach (Company::orderBy('id')->get() as $index => $company) {
            $prefix = sprintf('AST-%d', $index + 1);
            $staff = Employee::where('status', Employee::STATUS_ACTIVE)
                ->whereHas('org', fn ($q) => $q->where('company_id', $company->id))
                ->whereNotIn('id', array_filter([$employee?->id, $lead?->id]))
                ->orderBy('employee_code')->limit(2)->pluck('id')->all();

            $rows = [
                ['001', 'MacBook Pro 14" M3', 'laptop', Asset::IN_USE, 'สภาพดี (95%)', '+2 years', $staff[0] ?? null],
                ['002', 'ThinkPad X1 Carbon', 'laptop', Asset::IN_USE, 'สภาพดี (92%)', '+1 year', $staff[1] ?? null],
                ['003', 'MacBook Air 13" (สำรองคลัง)', 'laptop', Asset::AVAILABLE, 'พร้อมใช้งาน (99%)', '+18 months', null],
                ['101', 'จอ 27" 4K', 'monitor', Asset::AVAILABLE, 'พร้อมใช้งาน (100%)', '+20 days', null],
                ['102', 'จอ 24" IPS', 'monitor', Asset::REPAIR, 'ส่งศูนย์ซ่อมแผงไฟ', '+10 days', null],
                ['201', 'iPad Air (เครื่องทดสอบ)', 'tablet', Asset::AVAILABLE, 'สภาพดี (96%)', '+9 months', null],
                ['301', 'คีย์บอร์ดไร้สาย', 'accessory', Asset::AVAILABLE, 'ของใหม่ (100%)', '+1 year', null],
                ['901', 'MacBook Pro 13" (2019)', 'laptop', Asset::RETIRED, 'แบตเสื่อม · ปลดระวางแล้ว', '-2 years', null],
            ];
            foreach ($rows as [$code, $name, $type, $status, $condition, $warranty, $holder]) {
                $holder = $status === Asset::IN_USE ? $holder : null;
                Asset::create([
                    'asset_code' => "{$prefix}{$code}",
                    'company_id' => $company->id,
                    'name' => $name,
                    'type' => $type,
                    'status' => $holder === null && $status === Asset::IN_USE ? Asset::AVAILABLE : $status,
                    'condition' => $condition,
                    'warranty_end' => now()->modify($warranty)->toDateString(),
                    'holder_id' => $holder,
                    'assigned_at' => $holder !== null ? now()->subMonths(3)->toDateString() : null,
                ]);
            }
        }

        $this->seedEmployeeHoldings($employee, $lead);
    }

    private function seedEmployeeHoldings(?Employee $employee, ?Employee $lead): void
    {
        $companyId = $employee?->org?->company_id;
        if ($employee === null || $companyId === null) {
            return;
        }
        $base = ['company_id' => $companyId, 'holder_id' => $employee->id, 'status' => Asset::IN_USE, 'assigned_at' => now()->subMonths(2)->toDateString()];
        Asset::create($base + ['asset_code' => 'AST-E001', 'name' => 'Dell Latitude 14', 'type' => 'laptop', 'condition' => 'สภาพดี', 'warranty_end' => now()->addYear()->toDateString()]);
        $monitor = Asset::create($base + ['asset_code' => 'AST-E002', 'name' => 'จอ 24" (มีจุดสีเพี้ยน)', 'type' => 'monitor', 'condition' => 'มีจุดสีเพี้ยนมุมซ้าย', 'warranty_end' => now()->addDays(15)->toDateString()]);

        $spareMonitor = Asset::where('company_id', $companyId)->where('type', 'monitor')->where('status', Asset::AVAILABLE)->first();
        AssetRequest::create([
            'asset_id' => $monitor->id, 'employee_id' => $employee->id, 'type' => AssetRequest::CHANGE,
            'reason' => 'หน้าจอมีจุดสีเพี้ยนมุมซ้าย ขอเปลี่ยนเครื่องสำรองแทน', 'status' => AssetRequest::PENDING,
            'replacement_asset_id' => $spareMonitor?->id,
        ]);

        $spareTablet = Asset::where('company_id', $companyId)->where('type', 'tablet')->where('status', Asset::AVAILABLE)->first();
        if ($lead !== null && $spareTablet !== null && $lead->org?->company_id === $companyId) {
            AssetRequest::create([
                'asset_id' => $spareTablet->id, 'employee_id' => $lead->id, 'type' => AssetRequest::BORROW,
                'reason' => 'ขอยืมแท็บเล็ตทดสอบงานแอปมือถือของทีม', 'status' => AssetRequest::PENDING,
            ]);
        }
    }
}
