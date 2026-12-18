<?php

namespace App\Http\Controllers\Api\V1\Organization;

use App\Http\Requests\Organization\TeamRequest;
use App\Http\Resources\Organization\TeamResource;
use App\Models\Employee;
use App\Models\Team;
use App\Support\Organization\TeamLeadSync;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;

/** สังกัด (ทีม) และ Lead (Feature 2) */
class TeamController extends OrganizationController
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $request->validate(['company_id' => ['nullable', 'integer']]);

        $teams = Team::query()
            ->visibleTo($request->user())
            ->when($request->filled('company_id'), fn ($q) => $q->where('company_id', $request->integer('company_id')))
            ->with(['company', 'lead.user', 'lead.profile'])
            ->withCount('members')
            ->orderBy('company_id')->orderBy('name')
            ->get();

        return TeamResource::collection($teams);
    }

    public function store(TeamRequest $request): JsonResponse
    {
        $team = new Team($request->validated());
        $this->ensureOwnCompany($request->user(), $team->company_id);
        $this->ensureLeadBelongsToCompany($team);

        $promoted = DB::transaction(function () use ($request, $team) {
            $team->save();
            $this->auditCreated($request->user(), $team);

            return TeamLeadSync::promoteTeamLead($team, $request->user());
        });

        return (new TeamResource($this->loadForResponse($team)))
            ->additional(['message' => 'เพิ่มทีมใหม่เรียบร้อยแล้ว'.$this->promotedNote($promoted)])
            ->response()->setStatusCode(201);
    }

    public function update(TeamRequest $request, int $team): TeamResource
    {
        $target = Team::query()->visibleTo($request->user())->findOrFail($team);
        $target->fill($request->validated());
        $this->ensureOwnCompany($request->user(), $target->company_id);

        // ย้ายทีมไปบริษัทอื่นไม่ได้ถ้ายังมีสมาชิก เพราะพนักงาน 1 คนสังกัดได้ 1 บริษัท
        if ($target->isDirty('company_id') && $target->members()->exists()) {
            throw $this->invalid(['company_id' => ['เปลี่ยนบริษัทของทีมนี้ไม่ได้ เนื่องจากยังมีสมาชิกสังกัดอยู่']]);
        }
        // ตรวจเฉพาะเมื่อเปลี่ยน Lead หรือบริษัท เพื่อให้แก้ชื่อทีมได้แม้ Lead เดิมเพิ่งลาออก
        if ($target->isDirty(['lead_employee_id', 'company_id'])) {
            $this->ensureLeadBelongsToCompany($target);
        }

        $leadChanged = $target->isDirty('lead_employee_id');
        $promoted = DB::transaction(function () use ($request, $target, $leadChanged) {
            $this->auditUpdating($request->user(), $target);
            $target->save();

            return $leadChanged ? TeamLeadSync::promoteTeamLead($target, $request->user()) : null;
        });

        return (new TeamResource($this->loadForResponse($target)))
            ->additional(['message' => 'อัปเดตข้อมูลทีมและหัวหน้าทีมเรียบร้อยแล้ว'.$this->promotedNote($promoted)]);
    }

    public function destroy(Request $request, int $team): JsonResponse
    {
        $target = Team::query()->visibleTo($request->user())->findOrFail($team);

        if ($target->members()->exists()) {
            throw $this->inUse('TEAM_IN_USE', 'ไม่สามารถลบทีมนี้ได้ เนื่องจากยังมีสมาชิกสังกัดอยู่');
        }

        DB::transaction(function () use ($request, $target) {
            $this->auditDeleted($request->user(), $target);
            $target->delete();
        });

        return response()->json(['message' => 'ลบทีมเรียบร้อยแล้ว']);
    }

    /**
     * Lead ต้องเป็นพนักงานที่ยังทำงานอยู่และสังกัดบริษัทเดียวกับทีม
     * เพราะ Lead เห็นข้อมูลของทีมตนเอง (ADR-0006) ถ้าข้ามบริษัทจะเห็นข้อมูลบริษัทอื่นได้
     */
    private function ensureLeadBelongsToCompany(Team $team): void
    {
        if ($team->lead_employee_id === null) {
            return;
        }

        $valid = Employee::query()
            ->whereKey($team->lead_employee_id)
            ->where('status', Employee::STATUS_ACTIVE)
            ->whereHas('org', fn ($q) => $q->where('company_id', $team->company_id))
            ->whereDoesntHave('user', fn ($q) => $q->where('is_active', false))
            ->exists();

        if (! $valid) {
            throw $this->invalid(['lead_employee_id' => ['หัวหน้าทีมต้องเป็นพนักงานที่ยังทำงานอยู่และบัญชียังเปิดอยู่ ในบริษัทเดียวกับทีม']]);
        }
    }

    /** หัวหน้าทีมที่บัญชีเป็น Employee ถูกเปลี่ยนเป็น Lead (TeamLeadSync · test-plan TL4) */
    private function promotedNote(?string $email): string
    {
        return $email === null ? '' : " · เปลี่ยน role ของบัญชี {$email} เป็น Lead แล้ว";
    }

    private function loadForResponse(Team $team): Team
    {
        return $team->load(['company', 'lead.user', 'lead.profile'])->loadCount('members');
    }

    protected function auditTable(): string
    {
        return 'TEAM';
    }

    protected function auditFields(): array
    {
        return ['company_id', 'lead_employee_id', 'name'];
    }
}
