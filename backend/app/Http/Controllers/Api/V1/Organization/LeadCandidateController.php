<?php

namespace App\Http\Controllers\Api\V1\Organization;

use App\Http\Controllers\Controller;
use App\Http\Resources\Organization\LeadCandidateResource;
use App\Models\Employee;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

/** รายชื่อพนักงานที่เลือกเป็น Lead ของทีมได้ (Feature 2 · Super admin · Admin และ HR เฉพาะบริษัทตน) */
class LeadCandidateController extends Controller
{
    public function __invoke(Request $request): AnonymousResourceCollection
    {
        $request->validate(['company_id' => ['nullable', 'integer']]);

        $employees = Employee::query()
            ->visibleTo($request->user())
            ->where('status', Employee::STATUS_ACTIVE)
            ->whereHas('org', fn ($q) => $q->when(
                $request->filled('company_id'),
                fn ($org) => $org->where('company_id', $request->integer('company_id'))
            ))
            // บัญชีที่ปิดแล้วไม่ควรเป็น Lead เพราะเข้าระบบดูทีมไม่ได้
            ->whereDoesntHave('user', fn ($q) => $q->where('is_active', false))
            ->with(['org', 'user.role', 'profile'])
            ->orderBy('employee_code')
            ->get();

        return LeadCandidateResource::collection($employees);
    }
}
