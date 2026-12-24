<?php

namespace App\Http\Controllers\Api\V1\Attendance;

use App\Http\Controllers\Controller;
use App\Models\Attendance;
use App\Models\User;
use App\Support\Attendance\CorrectionEvidence;
use App\Support\Attendance\TestClock;
use App\Support\AuditTrail;
use Illuminate\Http\Request;

/**
 * เครื่องมือทดสอบ Feature 4: ลบการลงเวลาของวันที่ทดสอบ (ตามเวลา X-Dev-Now ถ้าส่งมา) ของผู้ใช้เอง เพื่อทดสอบ check in / out ซ้ำได้
 * ใช้ได้ตาม TestClock::allowedFor (เฉพาะ Super admin ทุก environment · แก้ 22 ธ.ค. 2569) ผู้ไม่มีสิทธิ์ได้ 404 เหมือนไม่มี route
 * บันทึก AUDIT_LOG ทุกครั้งที่ลบ เพราะบนเซิร์ฟเวอร์จริงเป็นการลบข้อมูลการลงเวลาจริง
 */
class DevAttendanceController extends Controller
{
    public function reset(Request $request): array
    {
        /** @var User $user */
        $user = $request->user();
        abort_unless(TestClock::allowedFor($user), 404);

        $date = now()->toDateString();
        $attendance = Attendance::where('employee_id', $user->employee_id ?? 0)->whereDate('work_date', $date)->first();
        if ($attendance !== null) {
            AuditTrail::record($user, AuditTrail::DELETE, 'ATTENDANCE', $attendance->id, [
                'work_date' => $date,
                'check_in' => $attendance->check_in?->toDateTimeString(),
                'check_out' => $attendance->check_out?->toDateTimeString(),
                'status' => $attendance->status,
            ], null, $user->employee?->org?->company_id, 'รีเซตการลงเวลาด้วยเครื่องมือทดสอบเวลา');
            // คำขอแก้เวลาถูกลบตาม cascadeOnDelete ของ time_corrections แต่ไฟล์รูปหลักฐานต้องลบเอง
            $correctionIds = $attendance->corrections()->pluck('id');
            $attendance->delete();
            CorrectionEvidence::deleteFiles($correctionIds);
        }

        return [
            'message' => $attendance ? "ล้างการลงเวลาวันที่ {$date} แล้ว" : "วันที่ {$date} ยังไม่มีการลงเวลา",
            'data' => ['date' => $date, 'deleted' => $attendance ? 1 : 0],
        ];
    }
}
