<?php

namespace App\Http\Controllers\Api\V1\Organization;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\Organization\OrgChartLayoutRequest;
use App\Models\Company;
use App\Models\OrgChartLayout;
use App\Models\User;
use App\Support\AuditTrail;
use App\Support\Organization\OrgChart;
use App\Support\Organization\OrgChartLayoutBuilder;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * หน้าแก้ไขแผนผังองค์กร (Feature 2 · ผู้ใช้สั่ง 30 ธ.ค. 2569 · test-plan OC3–OC16)
 * - Super admin แก้ได้ทุกบริษัท · Admin และ HR เฉพาะบริษัทตน (role ตรวจที่ route · บริษัทอื่นตอบ 404)
 * - มีผลกับการแสดงแผนผังเท่านั้น ไม่เปลี่ยนทีม หัวหน้าทีม role และผู้อนุมัติจริง
 */
class OrgChartLayoutController extends Controller
{
    public function show(Request $request): array
    {
        $request->validate(['company_id' => ['nullable', 'integer']], ['company_id.integer' => 'กรุณาเลือกบริษัท']);

        /** @var User $user */
        $user = $request->user();
        $companyId = $request->filled('company_id') ? $request->integer('company_id') : $user->companyId();
        $company = Company::query()->visibleTo($user)
            ->when($companyId !== null, fn ($q) => $q->whereKey($companyId))
            ->orderBy('name')->orderBy('branch')->firstOrFail();

        return $this->response($user, OrgChart::forCompany($company));
    }

    public function update(OrgChartLayoutRequest $request): array
    {
        $chart = $this->save($request, function (OrgChart $chart) use ($request): array {
            if (! hash_equals($chart->token(), $request->validated('version'))) {
                throw new ApiException(409, 'ORG_CHART_VERSION_CONFLICT',
                    'แผนผังหรือข้อมูลทีมถูกแก้ไขระหว่างที่ท่านเปิดหน้านี้ กรุณาโหลดข้อมูลใหม่แล้วแก้ไขอีกครั้ง');
            }

            return (new OrgChartLayoutBuilder($chart))->build($request->layoutInput());
        });

        return [...$this->response($request->user(), $chart), 'message' => 'บันทึกแผนผังองค์กรเรียบร้อยแล้ว'];
    }

    /** กลับเป็นแผนผังอัตโนมัติ · เก็บแถวไว้และเพิ่ม version เพื่อไม่ให้หน้าแก้ไขที่เปิดค้างบันทึกทับ และเพื่อไม่ใช้เลขกลุ่มซ้ำ */
    public function destroy(Request $request): array
    {
        $request->validate(['company_id' => ['required', 'integer']], ['company_id.*' => 'กรุณาเลือกบริษัท']);
        $chart = $this->save($request, fn (OrgChart $chart): array => OrgChartLayout::blank($chart->layout['next_custom']));

        return [...$this->response($request->user(), $chart), 'message' => 'คืนค่าแผนผังองค์กรเป็นแบบอัตโนมัติเรียบร้อยแล้ว'];
    }

    /**
     * ล็อกแถวบริษัทก่อนอ่าน เพราะการบันทึกครั้งแรกยังไม่มีแถว layout ให้ล็อก · ค่าไม่เปลี่ยนไม่เพิ่ม version และไม่บันทึกประวัติ
     *
     * @param  Closure(OrgChart): array<string, mixed>  $build
     */
    private function save(Request $request, Closure $build): OrgChart
    {
        return DB::transaction(function () use ($request, $build): OrgChart {
            /** @var User $user */
            $user = $request->user();
            $company = Company::query()->visibleTo($user)->lockForUpdate()->findOrFail($request->integer('company_id'));
            $saved = OrgChartLayout::query()->where('company_id', $company->id)->lockForUpdate()->first();
            $chart = new OrgChart($company, $saved);
            $layout = $build($chart);

            // MySQL เรียง key ของ JSON ใหม่ จึงเทียบด้วย == ซึ่งไม่สนลำดับ key
            if ($layout == $chart->layout) {
                return $chart;
            }

            $row = $saved ?? new OrgChartLayout(['company_id' => $company->id]);
            $row->fill(['layout' => $layout, 'version' => $chart->version + 1, 'updated_by' => $user->id])->save();
            AuditTrail::record($user, AuditTrail::UPDATE, 'ORG_CHART_LAYOUT', $row->id,
                OrgChartLayoutBuilder::auditValues($chart, $chart->layout, $chart->version),
                OrgChartLayoutBuilder::auditValues($chart, $layout, $row->version), $company->id);

            return new OrgChart($company, $row);
        });
    }

    /** @return array{data: array<string, mixed>} */
    private function response(User $user, OrgChart $chart): array
    {
        $company = $chart->company;

        return ['data' => [
            'company' => [
                'id' => $company->id,
                'name' => $company->name,
                'branch' => $company->branch,
                'logo_url' => $company->logo?->url(),
            ],
            'companies' => Company::query()->visibleTo($user)->orderBy('name')->orderBy('branch')
                ->get(['id', 'name', 'branch'])
                ->map(fn (Company $c) => ['id' => $c->id, 'name' => $c->name, 'branch' => $c->branch])->all(),
            ...$chart->editor(),
        ]];
    }
}
