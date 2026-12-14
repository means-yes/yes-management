<?php

namespace App\Http\Controllers\Api\V1\Settings;

use App\Http\Controllers\Controller;
use App\Http\Requests\Settings\SystemSettingRequest;
use App\Http\Resources\Settings\SystemSettingResource;
use App\Models\Company;
use App\Models\SystemSetting;
use App\Support\AuditTrail;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;

/**
 * กติกาทั้งบริษัท (Feature 14) · Super admin เท่านั้น (ตรวจที่ route)
 * ไม่มี cache: Feature อื่นอ่านจากฐานข้อมูลทุกครั้ง ค่าที่บันทึกจึงมีผลกับการคำนวณครั้งถัดไปทันที
 */
class SystemSettingController extends Controller
{
    public function index(): AnonymousResourceCollection
    {
        return SystemSettingResource::collection(Company::query()->with('systemSetting')->orderBy('id')->get());
    }

    /** บันทึกกติกาของบริษัท ถ้าบริษัทยังไม่มีชุดค่า (เช่นบริษัทที่เพิ่มใหม่) จะสร้างให้ */
    public function update(SystemSettingRequest $request, int $company): SystemSettingResource
    {
        $target = Company::findOrFail($company);
        $values = array_map(
            fn ($value) => is_string($value) ? $value.':00' : $value,
            $request->validated(),
        );

        DB::transaction(function () use ($request, $target, $values) {
            $setting = SystemSetting::firstOrNew(['company_id' => $target->id]);
            $isNew = ! $setting->exists;
            $setting->fill($values);
            $changed = $setting->getDirty();
            unset($changed['company_id']);

            if ($changed === []) {
                return;
            }

            AuditTrail::record(
                $request->user(),
                $isNew ? AuditTrail::CREATE : AuditTrail::UPDATE,
                'SYSTEM_SETTING',
                $target->id,
                $isNew ? null : array_intersect_key($setting->getOriginal(), $changed),
                $changed,
                $target->id,
            );
            $setting->save();
        });

        return (new SystemSettingResource($target->load('systemSetting')))
            ->additional(['message' => 'บันทึกกติกาทั้งบริษัทเรียบร้อยแล้ว']);
    }
}
