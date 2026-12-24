<?php

namespace App\Http\Controllers\Api\V1\Organization;

use App\Exceptions\ApiException;
use App\Http\Requests\Organization\CompanyRequest;
use App\Http\Resources\Organization\CompanyResource;
use App\Models\Asset;
use App\Models\Company;
use App\Models\CompanyLogo;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\HolidayCalendar;
use App\Support\AuditTrail;
use App\Support\Mail\EmailTheme;
use App\Support\Organization\LogoImage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/** บริษัท / branch (Feature 2) · Super admin เพิ่มบริษัทใหม่ได้เอง */
class CompanyController extends OrganizationController
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $companies = Company::query()
            ->visibleTo($request->user())
            ->with('logo')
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

    /** ตัวรูปโลโก้สำหรับแสดงในหน้าองค์กร · ในอีเมลฝังตัวรูปไปด้วย ไม่ใช้ URL นี้ (BrandedMail) */
    public function logo(Request $request, int $company): Response
    {
        $target = Company::query()->visibleTo($request->user())->findOrFail($company);
        $logo = CompanyLogo::firstWhere('company_id', $target->id);
        if ($logo === null) {
            throw new ApiException(404, 'COMPANY_LOGO_NOT_FOUND', 'ไม่พบโลโก้บริษัท');
        }

        return response($logo->content, 200, [
            'Content-Type' => $logo->mime,
            'Cache-Control' => 'no-store',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function store(CompanyRequest $request): JsonResponse
    {
        $image = $this->logoImage($request);
        $company = DB::transaction(function () use ($request, $image) {
            $company = Company::create($request->safe()->except(['logo', 'remove_logo']));
            $this->auditCreated($request->user(), $company);
            $this->saveLogo($request, $company, $image);

            return $company;
        });

        return (new CompanyResource($company->loadCount('employeeOrgs')))
            ->additional(['message' => 'เพิ่มข้อมูลบริษัทและสาขาเรียบร้อยแล้ว'])
            ->response()->setStatusCode(201);
    }

    public function update(CompanyRequest $request, int $company): CompanyResource
    {
        $target = Company::query()->visibleTo($request->user())->findOrFail($company);

        $image = $this->logoImage($request);
        DB::transaction(function () use ($request, $target, $image) {
            $target->fill($request->safe()->except(['logo', 'remove_logo']));
            $this->auditUpdating($request->user(), $target);
            $target->save();
            $this->saveLogo($request, $target, $image);
        });

        return (new CompanyResource($target->loadCount('employeeOrgs')))
            ->additional(['message' => 'แก้ไขข้อมูลบริษัทและสาขาเรียบร้อยแล้ว']);
    }

    /** @return array{mime: string, content: string}|null ไม่ได้ส่งโลโก้มา = null */
    private function logoImage(CompanyRequest $request): ?array
    {
        $file = $request->file('logo');
        if ($file === null) {
            return null;
        }

        return LogoImage::normalize($file->get())
            ?? throw $this->invalid(['logo' => [CompanyRequest::LOGO_TYPE_MESSAGE]]);
    }

    /**
     * ตั้งหรือลบโลโก้ · ไม่ส่งทั้งโลโก้และ remove_logo = คงโลโก้เดิม · ส่งมาทั้งคู่ถือว่าเปลี่ยนโลโก้
     * AUDIT_LOG เก็บเฉพาะ version ไม่เก็บตัวรูป
     *
     * @param  array{mime: string, content: string}|null  $image
     */
    private function saveLogo(CompanyRequest $request, Company $company, ?array $image): void
    {
        $old = $company->logo()->first()?->version;
        if ($image === null && ($old === null || ! $request->boolean('remove_logo'))) {
            return;
        }

        $new = $image !== null ? Str::random(16) : null;
        if ($image !== null) {
            CompanyLogo::updateOrCreate(['company_id' => $company->id], ['version' => $new, ...$image]);
        } else {
            CompanyLogo::where('company_id', $company->id)->delete();
        }
        $company->unsetRelation('logo');

        AuditTrail::record($request->user(), AuditTrail::UPDATE, $this->auditTable(), $company->id,
            ['name' => $company->name, 'logo' => $old], ['name' => $company->name, 'logo' => $new], $company->id);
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
        return ['name', 'branch', 'address', 'phone', 'email', 'email_primary_color', ...EmailTheme::fields()];
    }
}
