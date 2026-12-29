<?php

namespace App\Http\Controllers\Api\V1\Organization;

use App\Http\Controllers\Controller;
use App\Models\Company;
use App\Support\Organization\OrgChart;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * แผนผังองค์กรแบบอัปเดตอัตโนมัติ พร้อมการจัดเองของผู้ดูแล (OrgChart · แก้ไขที่ OrgChartLayoutController)
 * - ดูได้ตั้งแต่ Lead ขึ้นไป (ตรวจ role ที่ route · ผู้ใช้สั่ง 30 ธ.ค. 2569)
 * - SA เลือกดูบริษัทได้ผ่าน ?company_id=
 * - role อื่นบังคับดูเฉพาะบริษัทของตนเท่านั้น
 * - คืนเฉพาะข้อมูลปลอดภัย (ไม่คืนเบอร์โทรศัพท์ เลขบัตร เงินเดือน ที่อยู่ วันเกิด) และไม่คืนคนหรือกลุ่มที่ซ่อน
 */
class OrganizationChartController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $request->validate([
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
        ]);

        $user = $request->user();
        $isSuperAdmin = $user->isSuperAdmin();

        $companiesQuery = Company::query()->with('logo')->orderBy('name')->orderBy('branch');
        if (! $isSuperAdmin) {
            $companiesQuery->whereKey($user->companyId() ?? 0);
        }
        $companies = $companiesQuery->get(['id', 'name', 'branch']);

        $companyId = $isSuperAdmin && $request->filled('company_id')
            ? $request->integer('company_id')
            : ($user->companyId() ?? $companies->first()?->id);

        $company = $companies->firstWhere('id', $companyId);

        if (! $company) {
            return response()->json([
                'data' => [
                    'company' => null,
                    'companies' => $companies->map(fn (Company $c) => [
                        'id' => $c->id,
                        'name' => $c->name,
                        'branch' => $c->branch,
                    ])->values()->all(),
                    'updated_at' => now('Asia/Bangkok')->toIso8601String(),
                    'can_edit' => false,
                    'is_customized' => false,
                    'summary' => [
                        'total_active' => 0,
                        'teams_count' => 0,
                        'unassigned_count' => 0,
                    ],
                    'executives' => [],
                    'teams' => [],
                    'unassigned' => [],
                ],
            ]);
        }

        $chart = OrgChart::forCompany($company);

        return response()->json([
            'data' => [
                'company' => [
                    'id' => $company->id,
                    'name' => $company->name,
                    'branch' => $company->branch,
                    'logo_url' => $company->logo?->url(),
                ],
                'companies' => $companies->map(fn (Company $c) => [
                    'id' => $c->id,
                    'name' => $c->name,
                    'branch' => $c->branch,
                    'logo_url' => $c->logo?->url(),
                ])->values()->all(),
                'updated_at' => now('Asia/Bangkok')->toIso8601String(),
                'can_edit' => OrgChart::canEdit($user, $company),
                'is_customized' => $chart->isCustomized(),
                ...$chart->chart(),
            ],
        ]);
    }
}
