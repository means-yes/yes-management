<?php

namespace App\Http\Controllers\Api\V1\Attendance;

use App\Http\Controllers\Controller;
use App\Http\Resources\Attendance\TimeCorrectionResource;
use App\Models\TimeCorrection;
use App\Support\Attendance\AttendanceRecorder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

/**
 * ขอแก้เวลา (Feature 4) · ทุก role ยื่นและดูคำขอของตนเอง
 * การอนุมัติและปฏิเสธ (เฉพาะ Super admin · test-plan A1) อยู่ในกล่องรออนุมัติของ Feature 7
 */
class TimeCorrectionController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $corrections = TimeCorrection::query()
            ->with('attendance')
            ->whereHas('attendance', fn ($q) => $q->where('employee_id', $request->user()->employee_id ?? 0))
            ->orderByDesc('id')
            ->paginate($request->integer('per_page', 20));

        return TimeCorrectionResource::collection($corrections);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'work_date' => ['required', 'date_format:Y-m-d', 'before_or_equal:today'],
            'new_check_in' => ['nullable', 'date_format:H:i', 'required_without:new_check_out'],
            'new_check_out' => ['nullable', 'date_format:H:i', 'required_without:new_check_in'],
            'reason' => ['required', 'string', 'max:1000'],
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
        ]);

        $correction = AttendanceRecorder::requestCorrection(
            $request->user(), $data['work_date'], $data['new_check_in'] ?? null, $data['new_check_out'] ?? null, $data['reason'],
        );

        return (new TimeCorrectionResource($correction->load('attendance')))
            ->additional(['message' => 'ส่งคำขอแก้เวลาแล้ว รอการอนุมัติ'])
            ->response()->setStatusCode(201);
    }
}
