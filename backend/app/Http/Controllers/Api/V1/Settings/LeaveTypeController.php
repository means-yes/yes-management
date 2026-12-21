<?php

namespace App\Http\Controllers\Api\V1\Settings;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\Settings\LeaveTypeRequest;
use App\Http\Resources\Settings\LeaveTypeResource;
use App\Models\LeaveQuota;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Role;
use App\Support\AuditTrail;
use App\Support\LeaveQuota\QuotaRule;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;

/**
 * ประเภทลา (Feature 14) · Super admin เพิ่ม แก้ และลบได้ (ตรวจที่ route)
 * ลบได้เฉพาะประเภทที่ยังไม่มีใบลา (Feature 5) อ้างถึง (ผู้ดูแลโครงการเพิ่มการลบ 18 ธ.ค. 2569)
 */
class LeaveTypeController extends Controller
{
    /**
     * scope=all (HR ขึ้นไป ใช้ในหน้าตั้งค่าและภาพรวม) ได้ทุกประเภท
     * ค่าเริ่มต้นได้เฉพาะประเภทที่ผู้ใช้ยื่นได้ ลาคลอดแสดงเฉพาะพนักงานหญิง และประเภทสำหรับ Intern แสดงเฉพาะ Intern (21 ธ.ค. 2569)
     */
    public function index(Request $request): AnonymousResourceCollection
    {
        $user = $request->user();
        $types = LeaveType::query()->orderBy('id')->get();
        $seeAll = $request->query('scope') === 'all' && $user->hasRole(Role::SUPER_ADMIN, Role::ADMIN, Role::HR);
        if (! $seeAll) {
            $employee = $user->employee;
            $employee?->setRelation('user', $user);
            $types = $types->filter(fn (LeaveType $t) => QuotaRule::allows($t, $employee))->values();
        }

        return LeaveTypeResource::collection($types);
    }

    public function store(LeaveTypeRequest $request): JsonResponse
    {
        $leaveType = DB::transaction(function () use ($request) {
            $leaveType = LeaveType::create($request->validated());
            AuditTrail::record($request->user(), AuditTrail::CREATE, 'LEAVE_TYPE', $leaveType->id,
                null, $leaveType->only(LeaveType::FIELDS));

            return $leaveType;
        });

        return (new LeaveTypeResource($leaveType->refresh()))
            ->additional(['message' => 'เพิ่มประเภทลาเรียบร้อยแล้ว'])
            ->response()->setStatusCode(201);
    }

    public function update(LeaveTypeRequest $request, int $leaveType): LeaveTypeResource
    {
        $target = LeaveType::findOrFail($leaveType);
        $target->fill($request->validated());

        if ($target->isDirty()) {
            DB::transaction(function () use ($request, $target) {
                $changed = $target->getDirty();
                $label = ['name' => $target->getOriginal('name')];
                AuditTrail::record($request->user(), AuditTrail::UPDATE, 'LEAVE_TYPE', $target->id,
                    $label + array_intersect_key($target->getOriginal(), $changed), $label + $changed);
                $target->save();
            });
        }

        return (new LeaveTypeResource($target))->additional(['message' => 'แก้ไขประเภทลาเรียบร้อยแล้ว']);
    }

    /**
     * ลบได้เฉพาะประเภทที่ยังไม่มีใบลาอ้างถึง เพื่อไม่ให้ประวัติใบลาเสีย (มีใบลาแล้ว = 409 ให้แก้ไขแทน)
     * โควตาของประเภทนี้ (ระบบสร้างให้ทุกคนอัตโนมัติ และยังไม่มีการใช้เพราะไม่มีใบลา) ถูกลบไปพร้อมกัน
     */
    public function destroy(Request $request, int $leaveType): JsonResponse
    {
        $target = LeaveType::findOrFail($leaveType);

        DB::transaction(function () use ($request, $target) {
            LeaveType::whereKey($target->id)->lockForUpdate()->first();
            if (LeaveRequest::where('leave_type_id', $target->id)->exists()) {
                throw new ApiException(409, 'LEAVE_TYPE_IN_USE',
                    'ไม่สามารถลบประเภทลานี้ได้ เนื่องจากมีใบลาอ้างอิงอยู่ กรุณาแก้ไขข้อมูลแทน');
            }

            LeaveQuota::where('leave_type_id', $target->id)->delete();
            AuditTrail::record($request->user(), AuditTrail::DELETE, 'LEAVE_TYPE', $target->id,
                $target->only(LeaveType::FIELDS), null);
            $target->delete();
        });

        return response()->json(['message' => 'ลบประเภทลาเรียบร้อยแล้ว']);
    }
}
