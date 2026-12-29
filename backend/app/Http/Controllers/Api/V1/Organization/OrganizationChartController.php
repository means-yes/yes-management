<?php

namespace App\Http\Controllers\Api\V1\Organization;

use App\Http\Controllers\Controller;
use App\Models\Company;
use App\Models\Employee;
use App\Models\Role;
use App\Models\Team;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * แผนผังองค์กรแบบอัปเดตอัตโนมัติ (เปิดให้ทุก role ที่ล็อกอินดูได้)
 * - SA เลือกดูบริษัทได้ผ่าน ?company_id=
 * - role อื่นบังคับดูเฉพาะบริษัทของตนเท่านั้น
 * - คืนเฉพาะข้อมูลปลอดภัย (ไม่คืนเบอร์โทรศัพท์ เลขบัตร เงินเดือน ที่อยู่ วันเกิด)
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

        $employees = Employee::query()
            ->where('status', Employee::STATUS_ACTIVE)
            ->whereHas('org', fn ($q) => $q->where('company_id', $company->id))
            ->with(['org.position', 'profile', 'employment', 'user.role'])
            ->orderBy('employee_code')
            ->get();

        $mapEmployee = fn (Employee $emp): array => [
            'id' => $emp->id,
            'employee_code' => $emp->employee_code,
            'full_name' => $emp->labelName() ?: $emp->employee_code,
            'full_name_en' => trim((string) (($emp->profile?->first_name_en ?? '').' '.($emp->profile?->last_name_en ?? ''))) ?: null,
            'position_name' => $emp->org?->position?->name,
            'job_level' => $emp->org?->job_level,
            'role' => $emp->user?->roleCode(),
            'is_intern' => $emp->hasInternLabel(),
            'email' => $emp->user?->email,
            'team_id' => $emp->org?->team_id,
        ];

        $isExecutive = fn (Employee $emp): bool => $emp->org?->job_level === 'ceo'
            || $emp->user?->roleCode() === Role::SUPER_ADMIN;

        $executives = $employees->filter($isExecutive)->values();
        $executiveIds = $executives->pluck('id')->all();

        $teams = Team::query()
            ->where('company_id', $company->id)
            ->orderBy('name')
            ->get(['id', 'company_id', 'lead_employee_id', 'name']);

        $employeeById = $employees->keyBy('id');

        $mappedTeams = $teams->map(function (Team $team) use ($employees, $employeeById, $executiveIds, $mapEmployee): array {
            $leadEmp = $team->lead_employee_id ? $employeeById->get($team->lead_employee_id) : null;
            $leadId = $leadEmp?->id;

            $members = $employees
                ->filter(fn (Employee $emp) => $emp->org?->team_id === $team->id
                    && $emp->id !== $leadId
                    && ! in_array($emp->id, $executiveIds, true))
                ->values();

            return [
                'id' => $team->id,
                'name' => $team->name,
                'lead_employee_id' => $leadId,
                'lead' => $leadEmp ? $mapEmployee($leadEmp) : null,
                'members_count' => $members->count() + ($leadEmp && ! in_array($leadEmp->id, $executiveIds, true) ? 1 : 0),
                'members' => $members->map($mapEmployee)->values()->all(),
            ];
        })->values()->all();

        $unassigned = $employees
            ->filter(fn (Employee $emp) => $emp->org?->team_id === null
                && ! in_array($emp->id, $executiveIds, true))
            ->values();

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
                'summary' => [
                    'total_active' => $employees->count(),
                    'teams_count' => count($mappedTeams),
                    'unassigned_count' => $unassigned->count(),
                ],
                'executives' => $executives->map($mapEmployee)->values()->all(),
                'teams' => $mappedTeams,
                'unassigned' => $unassigned->map($mapEmployee)->values()->all(),
            ],
        ]);
    }
}
