<?php

namespace App\Http\Controllers\Api\V1\Holidays;

use App\Http\Controllers\Controller;
use App\Models\Company;
use App\Models\CompanyThaiHoliday;
use App\Models\ThaiHoliday;
use App\Models\User;
use App\Support\AuditTrail;
use App\Support\Holidays\ThaiHolidayCatalog;
use App\Support\Holidays\ThaiHolidayFeed;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * วันสำคัญของไทยที่บริษัทเลือกหยุด (ADR-0007) · ตั้งครั้งเดียวและใช้กับการนำเข้าทุกปี
 * SA เลือกบริษัทด้วย company_id ส่วน HR และ Admin ใช้บริษัทของตนเสมอ
 */
class ThaiHolidayController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $company = $this->company($request);
        ThaiHolidayCatalog::ensurePreferences($company->id);
        $observed = ThaiHolidayCatalog::observedIds($company->id);

        $items = ThaiHoliday::orderBy('kind')->orderBy('name')->get()->map(fn ($h) => [
            'id' => $h->id,
            'name' => $h->name,
            'kind' => $h->kind,
            'observed' => isset($observed[$h->id]),
        ]);

        return response()->json(['data' => $items, 'meta' => ['company_id' => $company->id, 'company_label' => $company->label()]]);
    }

    /** ดึงรายชื่อวันสำคัญจาก feed มาเก็บ เพื่อให้เลือกได้ก่อนนำเข้าครั้งแรก */
    public function sync(ThaiHolidayFeed $feed): JsonResponse
    {
        $before = ThaiHoliday::count();
        ThaiHolidayCatalog::sync($feed->fetch());
        $added = ThaiHoliday::count() - $before;

        return response()->json(['message' => $added > 0 ? "พบวันสำคัญใหม่ {$added} รายการ" : 'รายการวันสำคัญเป็นปัจจุบันแล้ว', 'meta' => ['added' => $added]]);
    }

    /** observed_ids = วันที่บริษัทหยุด วันที่ไม่อยู่ในรายการถือว่าไม่หยุด */
    public function updatePreferences(Request $request): JsonResponse
    {
        $company = $this->company($request);
        $data = $request->validate([
            'observed_ids' => ['present', 'array'],
            'observed_ids.*' => ['integer', 'exists:thai_holidays,id'],
        ], ['observed_ids.*' => 'รายการวันสำคัญไม่ถูกต้อง']);

        ThaiHolidayCatalog::ensurePreferences($company->id);
        $before = array_keys(ThaiHolidayCatalog::observedIds($company->id));
        $after = array_map('intval', $data['observed_ids']);

        DB::transaction(function () use ($company, $after, $before, $request) {
            CompanyThaiHoliday::where('company_id', $company->id)->update(['observed' => false]);
            CompanyThaiHoliday::where('company_id', $company->id)->whereIn('thai_holiday_id', $after)->update(['observed' => true]);

            $added = ThaiHoliday::whereIn('id', array_diff($after, $before))->pluck('name')->all();
            $removed = ThaiHoliday::whereIn('id', array_diff($before, $after))->pluck('name')->all();
            if ($added !== [] || $removed !== []) {
                AuditTrail::record($request->user(), AuditTrail::UPDATE, 'COMPANY', $company->id,
                    ['observed_removed' => $removed], ['observed_added' => $added], $company->id, 'เลือกวันสำคัญของไทยที่บริษัทหยุด');
            }
        });

        return response()->json(['message' => 'บันทึกวันสำคัญที่บริษัทหยุดแล้ว มีผลกับการนำเข้าครั้งถัดไป หากต้องการใช้กับปฏิทินที่มีอยู่ให้กดนำเข้าวันหยุดไทยอีกครั้ง']);
    }

    private function company(Request $request): Company
    {
        /** @var User $actor */
        $actor = $request->user();
        $request->validate(['company_id' => [$actor->isSuperAdmin() ? 'required' : 'nullable', 'integer']],
            ['company_id.*' => 'กรุณาเลือกบริษัท']);
        $id = $actor->isSuperAdmin() ? $request->integer('company_id') : $actor->companyId();
        if (! $actor->isSuperAdmin() && $request->filled('company_id') && $request->integer('company_id') !== $id) {
            abort(404);
        }

        return Company::findOrFail($id);
    }
}
