<?php

namespace App\Http\Controllers\Api\V1\Attendance;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Resources\Attendance\TimeCorrectionResource;
use App\Models\TimeCorrection;
use App\Support\Attendance\AttendanceRecorder;
use App\Support\Attendance\CorrectionEvidence;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;

/**
 * ขอแก้เวลา (Feature 4) · ทุก role ยื่นและดูคำขอของตนเอง
 * การอนุมัติ 3 ขั้น (Lead → HR / Admin → Super admin) อยู่ในกล่องรออนุมัติของ Feature 7
 */
class TimeCorrectionController extends Controller
{
    /** กติกาของช่องที่ยื่นและแก้ไขใช้ร่วมกัน (วันที่ยื่นแล้วแก้ไม่ได้) */
    private const RULES = [
        'new_check_in' => ['nullable', 'date_format:H:i', 'required_without:new_check_out'],
        'new_check_out' => ['nullable', 'date_format:H:i', 'required_without:new_check_in'],
        'reason' => ['required', 'string', 'max:1000'],
    ];

    private const MESSAGES = [
        'new_check_in.date_format' => 'เวลาเข้าต้องเป็นรูปแบบ HH:MM',
        'new_check_out.date_format' => 'เวลาออกต้องเป็นรูปแบบ HH:MM',
        'new_check_in.required_without' => 'กรุณากรอกเวลาเข้าหรือเวลาออกที่ต้องการแก้อย่างน้อย 1 ช่อง',
        'new_check_out.required_without' => 'กรุณากรอกเวลาเข้าหรือเวลาออกที่ต้องการแก้อย่างน้อย 1 ช่อง',
        'reason.required' => 'กรุณากรอกเหตุผลการขอแก้เวลา',
        'reason.max' => 'เหตุผลยาวได้ไม่เกิน 1000 ตัวอักษร',
    ];

    public function index(Request $request): AnonymousResourceCollection
    {
        $corrections = TimeCorrection::query()
            ->with(['attendance', 'attachments'])
            ->whereHas('attendance', fn ($q) => $q->where('employee_id', $request->user()->employee_id ?? 0))
            ->orderByDesc('id')
            ->paginate($request->integer('per_page', 20));

        return TimeCorrectionResource::collection($corrections);
    }

    /**
     * ถอนคำขอแก้เวลาของตนเองที่ยังไม่มีผู้พิจารณา (TimeCorrection::canBeWithdrawn)
     * ลบแถวแทนการเพิ่มสถานะ เพราะคำขอที่ยังไม่มีผู้พิจารณาไม่มีประวัติใน APPROVAL_LOG ที่ต้องเก็บ
     * แถว ATTENDANCE ว่างที่สร้างให้คำขอนี้ (ยังไม่ check in และไม่มีคำขออื่น) ถูกลบด้วย
     */
    public function destroy(Request $request, int $correction): array
    {
        $target = $this->findOwn($request, $correction);

        DB::transaction(function () use ($target) {
            // ล็อกก่อนตรวจ เพื่อไม่ให้ถอนชนกับการอนุมัติที่เกิดพร้อมกัน
            if (TimeCorrection::lockForUpdate()->find($target->id)?->canBeWithdrawn() !== true) {
                throw new ApiException(409, 'CORRECTION_ALREADY_DECIDED', 'ยกเลิกได้เฉพาะคำขอที่ยังไม่มีผู้พิจารณา');
            }
            $attendance = $target->attendance;
            $target->delete();
            if ($attendance->check_in === null && $attendance->check_out === null && ! $attendance->corrections()->exists()) {
                $attendance->delete();
            }
        });
        CorrectionEvidence::deleteFiles([$target->id]);

        return ['message' => 'ยกเลิกคำขอแก้เวลาแล้ว'];
    }

    /** แก้เหตุผลเมื่อผู้อนุมัติขอเหตุผลเพิ่ม (24 ธ.ค. 2569 · test-plan TF5) */
    public function updateReason(Request $request, int $correction): TimeCorrectionResource
    {
        $target = $this->findOwn($request, $correction);
        $data = $request->validate(['reason' => ['required', 'string', 'max:1000']], [
            'reason.required' => 'กรุณากรอกเหตุผลเพิ่มเติม',
            'reason.max' => 'เหตุผลยาวได้ไม่เกิน 1000 ตัวอักษร',
        ]);

        return (new TimeCorrectionResource(AttendanceRecorder::editCorrectionReason($target, $data['reason'])->load(['attendance', 'attachments'])))
            ->additional(['message' => 'ส่งเหตุผลเพิ่มเติมแล้ว รอการอนุมัติ']);
    }

    /** แก้เวลา เหตุผล และรูปก่อนอนุมัติขั้นแรก (25 ธ.ค. 2569) · ใช้ POST เพราะ PHP ไม่อ่าน multipart ของ PATCH */
    public function edit(Request $request, int $correction): TimeCorrectionResource
    {
        $target = $this->findOwn($request, $correction);
        $data = $request->validate([
            ...self::RULES,
            'evidence' => ['nullable', ...CorrectionEvidence::RULES],
        ], self::MESSAGES + CorrectionEvidence::MESSAGES);

        $edited = AttendanceRecorder::editCorrection(
            $target, $data['new_check_in'] ?? null, $data['new_check_out'] ?? null, $data['reason'], $request->file('evidence'),
        );

        return (new TimeCorrectionResource($edited->load(['attendance', 'attachments'])))
            ->additional(['message' => 'แก้ไขคำขอแก้เวลาแล้ว']);
    }

    private function findOwn(Request $request, int $id): TimeCorrection
    {
        return TimeCorrection::with('attendance')
            ->whereHas('attendance', fn ($q) => $q->where('employee_id', $request->user()->employee_id ?? 0))
            ->find($id) ?? throw new ApiException(404, 'NOT_FOUND', 'ไม่พบคำขอแก้เวลาที่ต้องการ');
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'work_date' => ['required', 'date_format:Y-m-d', 'before_or_equal:today'],
            ...self::RULES,
            // รูปหลักฐานประกอบการพิจารณา บังคับแนบ (24 ธ.ค. 2569 ตรงกับฟอร์ม) · ส่งแบบ multipart/form-data
            'evidence' => ['required', ...CorrectionEvidence::RULES],
        ], [
            'work_date.required' => 'กรุณาเลือกวันที่ที่ต้องการแก้เวลา',
            'work_date.date_format' => 'วันที่ต้องเป็นรูปแบบ YYYY-MM-DD',
            'work_date.before_or_equal' => 'ขอแก้เวลาของวันในอนาคตไม่ได้',
            'evidence.required' => 'กรุณาแนบรูปหลักฐานประกอบคำขอแก้เวลา',
        ] + self::MESSAGES + CorrectionEvidence::MESSAGES);

        $correction = AttendanceRecorder::requestCorrection(
            $request->user(), $data['work_date'], $data['new_check_in'] ?? null, $data['new_check_out'] ?? null, $data['reason'],
            $request->file('evidence'),
        );

        return (new TimeCorrectionResource($correction->load(['attendance', 'attachments'])))
            ->additional(['message' => 'ส่งคำขอแก้เวลาแล้ว รอการอนุมัติ'])
            ->response()->setStatusCode(201);
    }
}
