<?php

namespace App\Http\Controllers\Api\V1\Probation;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Resources\Probation\ProbationResource;
use App\Models\Probation;
use App\Models\SystemSetting;
use App\Models\User;
use App\Support\Probation\ProbationManager;
use App\Support\RoleCatalog;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Validation\Rule;

/**
 * ทดลองงาน (Feature 8) · ADR-0006 ชั้นที่ 1 ตรวจ role ที่ route (SA, ADMIN, HR)
 * ชั้นที่ 2 Admin และ HR เห็นเฉพาะบริษัทตน (Probation::visibleTo บริษัทอื่นได้ 404)
 * ชั้นที่ 3 HR และ Admin บันทึกผลได้เฉพาะพนักงานที่บัญชีเป็น Employee หรือ Lead (เหมือนการแก้ข้อมูลพนักงาน)
 */
class ProbationController extends Controller
{
    private const RELATIONS = ['employee.profile', 'employee.user', 'employee.org.company', 'employee.org.team', 'employee.org.position', 'employee.heldAssets'];

    public function index(Request $request): AnonymousResourceCollection
    {
        $request->validate([
            'status' => ['nullable', Rule::in([Probation::STATUS_IN, Probation::STATUS_PASSED, Probation::STATUS_FAILED, 'all'])],
            'company_id' => ['nullable', 'integer'],
            'employee_id' => ['nullable', 'integer'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ], ['status.in' => 'สถานะต้องเป็น in_probation, passed, failed หรือ all']);

        $status = $request->input('status', Probation::STATUS_IN);
        $probations = Probation::query()
            ->visibleTo($request->user())
            ->with(self::RELATIONS)
            ->when($status !== 'all', fn (Builder $q) => $q->where('status', $status))
            ->when($request->filled('company_id'), fn (Builder $q) => $q->whereHas('period', fn (Builder $p) => $p->where('company_id', $request->integer('company_id'))))
            ->when($request->filled('employee_id'), fn (Builder $q) => $q->where('employee_id', $request->integer('employee_id')))
            // รอบที่ครบก่อนอยู่บนสุด เพื่อให้ HR เห็นรายการที่ต้องประเมินก่อน
            ->orderBy('end_date')->orderBy('id')
            ->paginate($request->integer('per_page', 20));

        // กติกาทดลองงานของบริษัทที่ดูอยู่ (อ่านจาก SYSTEM_SETTING ทุกครั้ง) · Super admin ที่ดูทุกบริษัทได้ null
        $companyId = $request->user()->isSuperAdmin()
            ? ($request->filled('company_id') ? $request->integer('company_id') : null)
            : $request->user()->employee?->org?->company_id;
        $setting = $companyId !== null ? SystemSetting::forCompany($companyId) : null;
        $rules = $setting?->only(['pre_probation_days', 'pre_probation_alert_days', 'probation_days', 'probation_alert_days']);

        return ProbationResource::collection($probations)->additional(['meta' => ['rules' => $rules]]);
    }

    public function show(Request $request, int $probation): ProbationResource
    {
        return new ProbationResource($this->findVisible($request, $probation));
    }

    public function recordResult(Request $request, int $probation): ProbationResource
    {
        $target = $this->findVisible($request, $probation);
        /** @var User $actor */
        $actor = $request->user();
        $targetRole = $target->employee->user?->roleCode();
        if (! $actor->isSuperAdmin() && $targetRole !== null && ! in_array($targetRole, RoleCatalog::GENERAL_ROLES, true)) {
            throw new ApiException(403, 'FORBIDDEN', 'ท่านบันทึกผลทดลองงานได้เฉพาะพนักงานที่มีบทบาท Employee หรือ Lead');
        }
        if ($target->employee_id === $actor->employee_id) {
            throw new ApiException(403, 'CANNOT_DECIDE_SELF', 'ไม่สามารถบันทึกผลทดลองงานของตนเองได้');
        }

        $data = $request->validate([
            'status' => ['required', Rule::in([Probation::STATUS_PASSED, Probation::STATUS_FAILED])],
            'result' => ['nullable', 'string', 'max:500'],
        ], [
            'status.*' => 'กรุณาเลือกผลการทดลองงาน ผ่าน (passed) หรือไม่ผ่าน (failed)',
            'result.max' => 'ผลประเมินหรือหมายเหตุยาวได้ไม่เกิน 500 ตัวอักษร',
        ]);

        ProbationManager::recordResult($target, $data['status'], $data['result'] ?? null, $actor);

        $message = match (true) {
            $data['status'] === Probation::STATUS_FAILED => 'บันทึกผลไม่ผ่านทดลองงานแล้ว หากสิ้นสุดการจ้าง กรุณาบันทึกลาออกด้วยเหตุผล "ไม่ผ่านทดลองงาน"',
            $target->stage === Probation::STAGE_PRE => 'บันทึกผลผ่านช่วงทดลองแรกแล้ว และเริ่มนับทดลองงานรอบใหม่ให้อัตโนมัติ',
            default => 'บันทึกผลผ่านทดลองงานแล้ว และเปลี่ยนประเภทพนักงานเป็นพนักงานประจำ',
        };

        return (new ProbationResource($target->fresh(self::RELATIONS)))->additional(['message' => $message]);
    }

    private function findVisible(Request $request, int $id): Probation
    {
        return Probation::query()->visibleTo($request->user())->with([...self::RELATIONS, 'period'])->findOrFail($id);
    }
}
