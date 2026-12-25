<?php

namespace App\Http\Controllers\Api\V1\Attachments;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Attachment;
use App\Support\AttachmentFiles;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * ผู้ยื่นเปิดไฟล์แนบของคำขอตนเอง (ผู้ใช้สั่ง 25 ธ.ค. 2569) · ใบลา คำขอแก้เวลา และคำขอออกก่อนเวลา
 * ไฟล์ของผู้อื่นตอบ 404 ทุก role · ผู้อนุมัติเปิดผ่านช่องทางอนุมัติเท่านั้น
 */
class MyAttachmentController extends Controller
{
    public function __invoke(Request $request, int $attachment): Response
    {
        $own = fn (Builder $q) => $q->where('employee_id', $request->user()->employee_id ?? 0);
        $file = Attachment::query()
            ->where(fn (Builder $q) => $q
                ->whereHas('leaveRequest', $own)
                ->orWhereHas('timeCorrection.attendance', $own)
                ->orWhereHas('earlyLeaveRequest', $own))
            ->find($attachment) ?? throw new ApiException(404, 'NOT_FOUND', 'ไม่พบไฟล์แนบที่ต้องการ');

        return AttachmentFiles::response($file);
    }
}
