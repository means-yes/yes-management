<?php

namespace App\Http\Controllers\Api\V1\Attendance;

use App\Http\Controllers\Controller;
use App\Models\Attendance;
use Illuminate\Http\Request;

/**
 * เครื่องมือทดสอบ Feature 4 (APP_ENV=local เท่านั้น · route ลงทะเบียนเฉพาะ local)
 * ลบการลงเวลาของวันนี้ (ตามเวลา X-Dev-Now ถ้าส่งมา) ของผู้ใช้เอง เพื่อทดสอบ check in / out ซ้ำได้
 */
class DevAttendanceController extends Controller
{
    public function reset(Request $request): array
    {
        abort_unless(app()->environment('local'), 404);

        $date = now()->toDateString();
        // คำขอแก้เวลาถูกลบตาม cascadeOnDelete ของ time_corrections
        $deleted = Attendance::where('employee_id', $request->user()->employee_id ?? 0)->whereDate('work_date', $date)->delete();

        return ['message' => $deleted ? "ล้างการลงเวลาวันที่ {$date} แล้ว" : "วันที่ {$date} ยังไม่มีการลงเวลา", 'data' => ['date' => $date, 'deleted' => $deleted]];
    }
}
