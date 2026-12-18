<?php

namespace App\Http\Controllers\Api\V1\Organization;

use App\Http\Requests\Organization\CompanyRequest;
use App\Http\Resources\Organization\CompanyResource;
use App\Models\Asset;
use App\Models\Company;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\HolidayCalendar;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;

/** บริษัท / branch (Feature 2) · Super admin เพิ่มบริษัทใหม่ได้เอง */
class CompanyController extends OrganizationController
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $companies = Company::query()
            ->visibleTo($request->user())
            ->withCount('employeeOrgs')
            ->orderBy('id')
            ->get();

        return CompanyResource::collection($companies);
    }

    public function show(Request $request, int $company): CompanyResource
    {
        return new CompanyResource(
            Company::query()->visibleTo($request->user())->withCount('employeeOrgs')->findOrFail($company)
        );
    }

    public function store(CompanyRequest $request): JsonResponse
    {
        $company = DB::transaction(function () use ($request) {
            $company = Company::create($request->validated());
            $this->auditCreated($request->user(), $company);

            return $company;
        });

        return (new CompanyResource($company->loadCount('employeeOrgs')))
            ->additional(['message' => 'เพิ่มข้อมูลบริษัทและสาขาเรียบร้อยแล้ว'])
            ->response()->setStatusCode(201);
    }

    public function update(CompanyRequest $request, int $company): CompanyResource
    {
        $target = Company::query()->visibleTo($request->user())->findOrFail($company);

        DB::transaction(function () use ($request, $target) {
            $target->fill($request->validated());
            $this->auditUpdating($request->user(), $target);
            $target->save();
        });

        return (new CompanyResource($target->loadCount('employeeOrgs')))
            ->additional(['message' => 'แก้ไขข้อมูลบริษัทและสาขาเรียบร้อยแล้ว']);
    }

    /**
     * ลบบริษัท: ตำแหน่ง ทีม และจุด Check-in ต้องลบเองก่อน (ผู้ดูแลโครงการเลือก 17 ธ.ค. 2569)
     * ปฏิทินวันหยุดไม่มีหน้าให้ลบ จึงลบพร้อมบริษัท (วันหยุดในปฏิทินลบตาม FK cascade)
     * ค่าตั้งระบบและวันหยุดราชการที่บริษัทเลือกลบตาม FK cascade · ตารางที่ FK ไม่ cascade ตรวจก่อนลบเพื่อตอบ 409 แทน error 500
     */
    public function destroy(Request $request, int $company): JsonResponse
    {
        $target = Company::findOrFail($company);

        if ($target->employeeOrgs()->exists()) {
            throw $this->inUse('COMPANY_IN_USE', 'ไม่สามารถลบบริษัทหรือสาขานี้ได้ เนื่องจากยังมีพนักงานสังกัดอยู่');
        }
        if (EmploymentPeriod::where('company_id', $target->id)->exists()) {
            throw $this->inUse('COMPANY_IN_USE', 'ไม่สามารถลบบริษัทหรือสาขานี้ได้ เนื่องจากมีประวัติการจ้างของอดีตพนักงานในบริษัทนี้ ซึ่งต้องเก็บไว้');
        }
        if ($target->positions()->exists() || $target->teams()->exists() || $target->officeLocations()->exists()) {
            throw $this->inUse('COMPANY_IN_USE', 'ไม่สามารถลบบริษัทหรือสาขานี้ได้ กรุณาลบตำแหน่งงาน ทีม และจุด Check-in ของบริษัทนี้ก่อน');
        }
        if (Asset::where('company_id', $target->id)->exists()) {
            throw $this->inUse('COMPANY_IN_USE', 'ไม่สามารถลบบริษัทหรือสาขานี้ได้ กรุณาลบทรัพย์สินของบริษัทนี้ก่อน');
        }
        $calendarIds = HolidayCalendar::where('company_id', $target->id)->pluck('id');
        if ($calendarIds->isNotEmpty() && Employment::whereIn('calendar_id', $calendarIds)->exists()) {
            throw $this->inUse('COMPANY_IN_USE', 'ไม่สามารถลบบริษัทหรือสาขานี้ได้ เนื่องจากยังมีพนักงานใช้ปฏิทินวันหยุดของบริษัทนี้');
        }

        DB::transaction(function () use ($request, $target, $calendarIds) {
            $this->auditDeleted($request->user(), $target);
            HolidayCalendar::whereKey($calendarIds)->delete();
            $target->delete();
        });

        return response()->json(['message' => 'ลบข้อมูลบริษัทและสาขา พร้อมปฏิทินวันหยุดและค่าตั้งระบบของบริษัทนี้เรียบร้อยแล้ว']);
    }

    protected function auditTable(): string
    {
        return 'COMPANY';
    }

    protected function auditFields(): array
    {
        return ['name', 'branch', 'address', 'phone', 'email'];
    }
}
