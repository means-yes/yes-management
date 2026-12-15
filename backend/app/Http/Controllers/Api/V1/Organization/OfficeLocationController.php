<?php

namespace App\Http\Controllers\Api\V1\Organization;

use App\Http\Requests\Organization\OfficeLocationRequest;
use App\Http\Resources\Organization\OfficeLocationResource;
use App\Models\OfficeLocation;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;

/**
 * จุด check in (Feature 2)
 * ระบบไม่ cache ข้อมูลตารางนี้ ค่าที่แก้จึงมีผลกับการ check in ครั้งถัดไปทันที (test-plan C6)
 */
class OfficeLocationController extends OrganizationController
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $request->validate(['company_id' => ['nullable', 'integer']]);

        $locations = OfficeLocation::query()
            ->visibleTo($request->user())
            ->when($request->filled('company_id'), fn ($q) => $q->where('company_id', $request->integer('company_id')))
            ->with('company')
            ->withCount('employeeOrgs')
            ->orderBy('company_id')->orderBy('name')
            ->get();

        return OfficeLocationResource::collection($locations);
    }

    public function store(OfficeLocationRequest $request): JsonResponse
    {
        $this->ensureOwnCompany($request->user(), $request->validated('company_id'));

        $location = DB::transaction(function () use ($request) {
            $location = OfficeLocation::create($request->validated());
            // อ่านแถวใหม่จากฐานข้อมูล เพื่อให้ได้ radius_m จากค่าเริ่มต้นของคอลัมน์เมื่อผู้ใช้ไม่ได้ส่งมา
            $location->refresh();
            $this->auditCreated($request->user(), $location);

            return $location;
        });

        return (new OfficeLocationResource($location->load('company')->loadCount('employeeOrgs')))
            ->additional(['message' => 'เพิ่มจุด Check-in เรียบร้อยแล้ว ค่าใหม่มีผลกับการลงเวลาครั้งถัดไปทันที'])
            ->response()->setStatusCode(201);
    }

    public function update(OfficeLocationRequest $request, int $officeLocation): OfficeLocationResource
    {
        $target = OfficeLocation::query()->visibleTo($request->user())->findOrFail($officeLocation);
        $target->fill($request->validated());
        $this->ensureOwnCompany($request->user(), $target->company_id);

        if ($target->isDirty('company_id') && $target->employeeOrgs()->exists()) {
            throw $this->invalid(['company_id' => ['เปลี่ยนบริษัทของจุด Check-in นี้ไม่ได้ เนื่องจากยังมีพนักงานใช้เป็นสถานที่ทำงานอยู่']]);
        }

        DB::transaction(function () use ($request, $target) {
            $this->auditUpdating($request->user(), $target);
            $target->save();
        });

        return (new OfficeLocationResource($target->load('company')->loadCount('employeeOrgs')))
            ->additional(['message' => 'บันทึกการแก้ไขจุด Check-in เรียบร้อยแล้ว ค่าใหม่มีผลกับการลงเวลาครั้งถัดไปทันที']);
    }

    public function destroy(Request $request, int $officeLocation): JsonResponse
    {
        $target = OfficeLocation::query()->visibleTo($request->user())->findOrFail($officeLocation);

        if ($target->employeeOrgs()->exists()) {
            throw $this->inUse('LOCATION_IN_USE', 'ไม่สามารถลบจุด Check-in นี้ได้ เนื่องจากยังมีพนักงานใช้เป็นสถานที่ทำงานอยู่');
        }

        DB::transaction(function () use ($request, $target) {
            $this->auditDeleted($request->user(), $target);
            $target->delete();
        });

        return response()->json(['message' => 'ลบจุด Check-in เรียบร้อยแล้ว']);
    }

    protected function auditTable(): string
    {
        return 'OFFICE_LOCATION';
    }

    protected function auditFields(): array
    {
        return ['company_id', 'name', 'wifi_name', 'wifi_ip', 'require_ip', 'latitude', 'longitude', 'require_gps', 'radius_m'];
    }
}
