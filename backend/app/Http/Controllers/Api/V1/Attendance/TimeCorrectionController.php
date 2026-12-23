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
 * การอนุมัติและปฏิเสธ (เฉพาะ Super admin · test-plan A1) อยู่ในกล่องรออนุมัติของ Feature 7
 */
class TimeCorrectionController extends Controller
{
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
     * ถอนคำขอแก้เวลาของตนเองที่ยังรออนุมัติ
     * ลบแถวแทนการเพิ่มสถานะ เพราะ TIME_CORRECTION.status ตาม ER มีเพียง pending / approved / rejected
     * และคำขอที่ยังไม่มีผู้พิจารณาไม่มีประวัติใน APPROVAL_LOG ที่ต้องเก็บ
     * แถว ATTENDANCE ว่างที่สร้างให้คำขอนี้ (ยังไม่ check in และไม่มีคำขออื่น) ถูกลบด้วย
     */
    public function destroy(Request $request, int $correction): array
    {
        $target = TimeCorrection::with('attendance')
            ->whereHas('attendance', fn ($q) => $q->where('employee_id', $request->user()->employee_id ?? 0))
            ->find($correction);
        if ($target === null) {
            throw new ApiException(404, 'NOT_FOUND', 'ไม่พบคำขอแก้เวลาที่ต้องการ');
        }
        if ($target->status !== TimeCorrection::PENDING) {
            throw new ApiException(409, 'CORRECTION_ALREADY_DECIDED', 'ยกเลิกได้เฉพาะคำขอที่ยังรออนุมัติ');
        }

        DB::transaction(function () use ($target) {
            $attendance = $target->attendance;
            $target->delete();
            if ($attendance->check_in === null && $attendance->check_out === null && ! $attendance->corrections()->exists()) {
                $attendance->delete();
            }
        });
        CorrectionEvidence::deleteFiles([$target->id]);

        return ['message' => 'ยกเลิกคำขอแก้เวลาแล้ว'];
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'work_date' => ['required', 'date_format:Y-m-d', 'before_or_equal:today'],
            'new_check_in' => ['nullable', 'date_format:H:i', 'required_without:new_check_out'],
            'new_check_out' => ['nullable', 'date_format:H:i', 'required_without:new_check_in'],
            'reason' => ['required', 'string', 'max:1000'],
            // รูปหลักฐานประกอบการพิจารณา ไม่บังคับ (ผู้ใช้สั่ง 23 ธ.ค. 2569) · ส่งแบบ multipart/form-data
            'evidence' => ['nullable', 'file', 'mimes:jpg,jpeg,png', 'max:5120'],
        ], [
            'work_date.required' => 'กรุณาเลือกวันที่ที่ต้องการแก้เวลา',
            'work_date.date_format' => 'วันที่ต้องเป็นรูปแบบ YYYY-MM-DD',
            'work_date.before_or_equal' => 'ขอแก้เวลาของวันในอนาคตไม่ได้',
            'new_check_in.date_format' => 'เวลาเข้าต้องเป็นรูปแบบ HH:MM',
            'new_check_out.date_format' => 'เวลาออกต้องเป็นรูปแบบ HH:MM',
            'new_check_in.required_without' => 'กรุณากรอกเวลาเข้าหรือเวลาออกที่ต้องการแก้อย่างน้อย 1 ช่อง',
            'new_check_out.required_without' => 'กรุณากรอกเวลาเข้าหรือเวลาออกที่ต้องการแก้อย่างน้อย 1 ช่อง',
            'reason.required' => 'กรุณากรอกเหตุผลการขอแก้เวลา',
            'reason.max' => 'เหตุผลยาวได้ไม่เกิน 1000 ตัวอักษร',
            'evidence.mimes' => 'รูปหลักฐานต้องเป็นไฟล์ JPG หรือ PNG',
            'evidence.max' => 'รูปหลักฐานต้องมีขนาดไม่เกิน 5 MB',
            'evidence.uploaded' => 'อัปโหลดรูปหลักฐานไม่สำเร็จ ไฟล์อาจมีขนาดใหญ่เกินกำหนด กรุณาลดขนาดรูปแล้วลองอีกครั้ง',
            'evidence.*' => 'ไฟล์รูปหลักฐานไม่ถูกต้อง',
        ]);

        $correction = AttendanceRecorder::requestCorrection(
            $request->user(), $data['work_date'], $data['new_check_in'] ?? null, $data['new_check_out'] ?? null, $data['reason'],
            $request->file('evidence'),
        );

        return (new TimeCorrectionResource($correction->load(['attendance', 'attachments'])))
            ->additional(['message' => 'ส่งคำขอแก้เวลาแล้ว รอการอนุมัติ'])
            ->response()->setStatusCode(201);
    }
}
