<?php

namespace App\Http\Controllers\Api\V1\Organization;

use App\Http\Requests\Organization\PositionRequest;
use App\Http\Resources\Organization\PositionResource;
use App\Models\Position;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;

/** ตำแหน่งงาน (Feature 2) */
class PositionController extends OrganizationController
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $request->validate(['company_id' => ['nullable', 'integer']]);

        $positions = Position::query()
            ->visibleTo($request->user())
            ->when($request->filled('company_id'), fn ($q) => $q->where('company_id', $request->integer('company_id')))
            ->with('company')
            ->withCount('employeeOrgs')
            ->orderBy('company_id')->orderBy('name')
            ->get();

        return PositionResource::collection($positions);
    }

    public function store(PositionRequest $request): JsonResponse
    {
        $this->ensureOwnCompany($request->user(), $request->validated('company_id'));

        $position = DB::transaction(function () use ($request) {
            $position = Position::create($request->validated());
            $this->auditCreated($request->user(), $position);

            return $position;
        });

        return (new PositionResource($position->load('company')->loadCount('employeeOrgs')))
            ->additional(['message' => 'เพิ่มตำแหน่งงานเรียบร้อยแล้ว'])
            ->response()->setStatusCode(201);
    }

    public function update(PositionRequest $request, int $position): PositionResource
    {
        $target = Position::query()->visibleTo($request->user())->findOrFail($position);
        $target->fill($request->validated());
        $this->ensureOwnCompany($request->user(), $target->company_id);

        // ย้ายตำแหน่งไปบริษัทอื่นไม่ได้ถ้ามีพนักงานใช้อยู่ เพราะพนักงานจะถือตำแหน่งของบริษัทที่ตนไม่ได้สังกัด
        if ($target->isDirty('company_id') && $target->employeeOrgs()->exists()) {
            throw $this->invalid(['company_id' => ['เปลี่ยนบริษัทของตำแหน่งงานนี้ไม่ได้ เนื่องจากยังมีพนักงานใช้งานอยู่']]);
        }

        DB::transaction(function () use ($request, $target) {
            $this->auditUpdating($request->user(), $target);
            $target->save();
        });

        return (new PositionResource($target->load('company')->loadCount('employeeOrgs')))
            ->additional(['message' => 'แก้ไขตำแหน่งงานเรียบร้อยแล้ว']);
    }

    public function destroy(Request $request, int $position): JsonResponse
    {
        $target = Position::query()->visibleTo($request->user())->findOrFail($position);

        if ($target->employeeOrgs()->exists()) {
            throw $this->inUse('POSITION_IN_USE', 'ไม่สามารถลบตำแหน่งงานนี้ได้ เนื่องจากยังมีพนักงานใช้งานอยู่');
        }

        DB::transaction(function () use ($request, $target) {
            $this->auditDeleted($request->user(), $target);
            $target->delete();
        });

        return response()->json(['message' => 'ลบตำแหน่งงานเรียบร้อยแล้ว']);
    }

    protected function auditTable(): string
    {
        return 'POSITION';
    }

    protected function auditFields(): array
    {
        return ['company_id', 'name'];
    }
}
