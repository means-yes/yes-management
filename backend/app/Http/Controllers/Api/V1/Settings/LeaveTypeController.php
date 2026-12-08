<?php

namespace App\Http\Controllers\Api\V1\Settings;

use App\Http\Controllers\Controller;
use App\Http\Requests\Settings\LeaveTypeRequest;
use App\Http\Resources\Settings\LeaveTypeResource;
use App\Models\LeaveType;
use App\Support\AuditTrail;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;

/**
 * ประเภทลา (Feature 14) · Super admin เพิ่มและแก้ได้ (ตรวจที่ route)
 * ไม่มีการลบ เพราะ feature-summary.md กำหนดเพียงเพิ่มและแก้ และใบลา (Feature 5) จะอ้างถึงประเภทลา
 */
class LeaveTypeController extends Controller
{
    public function index(): AnonymousResourceCollection
    {
        return LeaveTypeResource::collection(LeaveType::query()->orderBy('id')->get());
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
}
