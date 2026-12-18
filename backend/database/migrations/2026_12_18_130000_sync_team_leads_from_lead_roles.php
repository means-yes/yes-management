<?php

use App\Support\AuditTrail;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * เติมหัวหน้าทีมให้ข้อมูลเดิม (ผู้ใช้ยืนยันกติกา TeamLeadSync 18 ธ.ค. 2569 · test-plan TL6)
 * ก่อนกติกานี้ การเปลี่ยน role เป็น Lead ไม่ตั้งหัวหน้าทีมให้ ทีมจึงว่างทั้งที่มีสมาชิกเป็น Lead
 *
 * เติมเฉพาะทีมที่ยังไม่มีหัวหน้า และมีสมาชิก role Lead ที่ยังทำงานอยู่ บัญชีเปิดอยู่ และสังกัดบริษัทเดียวกับทีม "เพียง 1 คน"
 * ทีมที่มี Lead หลายคนไม่เดาให้ ผู้ดูแลเลือกเองที่หน้าองค์กร · ไม่แตะทีมที่มีหัวหน้าแล้ว และไม่เปลี่ยน role ของใคร
 */
return new class extends Migration
{
    public function up(): void
    {
        $candidates = DB::table('teams')
            ->join('employee_orgs', function ($join) {
                $join->on('employee_orgs.team_id', '=', 'teams.id')
                    ->on('employee_orgs.company_id', '=', 'teams.company_id');
            })
            ->join('employees', 'employees.id', '=', 'employee_orgs.employee_id')
            ->join('users', 'users.employee_id', '=', 'employees.id')
            ->join('roles', 'roles.id', '=', 'users.role_id')
            ->whereNull('teams.lead_employee_id')
            ->where('employees.status', 'active')
            ->where('users.is_active', true)
            ->where('roles.code', 'LEAD')
            ->select('teams.id as team_id', 'teams.name', 'teams.company_id', 'employees.id as employee_id')
            ->orderBy('teams.id')
            ->get()
            ->groupBy('team_id');

        foreach ($candidates as $teamId => $rows) {
            if ($rows->count() !== 1) {
                continue;
            }
            $row = $rows->first();
            DB::table('teams')->where('id', $teamId)->whereNull('lead_employee_id')
                ->update(['lead_employee_id' => $row->employee_id, 'updated_at' => now()]);
            AuditTrail::record(null, AuditTrail::UPDATE, 'TEAM', (int) $teamId,
                ['name' => $row->name, 'lead_employee_id' => null],
                ['name' => $row->name, 'lead_employee_id' => (int) $row->employee_id],
                (int) $row->company_id, 'ตั้งหัวหน้าทีมจากสมาชิกที่เป็น Lead (ปรับข้อมูลเดิมตามกติกาซิงก์ role กับหัวหน้าทีม)');
        }
    }

    /** ไม่ย้อนกลับ เพราะแยกไม่ได้ว่าหัวหน้าทีมคนใดตั้งโดย migration นี้หรือผู้ดูแลตั้งเองภายหลัง */
    public function down(): void {}
};
