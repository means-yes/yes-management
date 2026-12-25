<?php

namespace App\Support\Attendance;

use App\Models\EarlyLeaveRequest;
use App\Models\TimeCorrection;
use App\Support\AttachmentFiles;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;

/**
 * รูปหลักฐานของคำขอแก้เวลา (Feature 4 · ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan TC1–TC8) และคำขอออกก่อนเวลา (25 ธ.ค. 2569)
 * ย่อรูปก่อนเก็บด้วย EvidenceImage แล้วเข้ารหัสด้วย AttachmentFiles แบบเดียวกับใบรับรองแพทย์ของใบลา
 */
class CorrectionEvidence
{
    /** กติกาของไฟล์รูป ใช้คู่กับ required หรือ nullable */
    public const RULES = ['file', 'mimes:jpg,jpeg,png', 'max:5120'];

    public const MESSAGES = [
        'evidence.mimes' => 'รูปหลักฐานต้องเป็นไฟล์ JPG หรือ PNG',
        'evidence.max' => 'รูปหลักฐานต้องมีขนาดไม่เกิน 5 MB',
        'evidence.uploaded' => 'อัปโหลดรูปหลักฐานไม่สำเร็จ ไฟล์อาจมีขนาดใหญ่เกินกำหนด กรุณาลดขนาดรูปแล้วลองอีกครั้ง',
        'evidence.*' => 'ไฟล์รูปหลักฐานไม่ถูกต้อง',
    ];

    private const FOLDERS = [
        TimeCorrection::class => 'time-correction-evidence',
        EarlyLeaveRequest::class => 'early-leave-evidence',
    ];

    /** @return array{file_url: string, original_name: string} */
    public static function put(TimeCorrection|EarlyLeaveRequest $request, UploadedFile $file): array
    {
        $name = $file->getClientOriginalName();
        $compressed = EvidenceImage::compress($file->get());
        if ($compressed !== null) {
            // ไฟล์ที่ย่อแล้วเป็น JPEG เสมอ นามสกุลจึงต้องตรงกับเนื้อไฟล์
            $name = preg_replace('/\.png$/i', '.jpg', $name);
        }

        return [
            'file_url' => AttachmentFiles::putEncrypted(self::folder($request::class, $request->id), $compressed ?? $file->get()),
            'original_name' => mb_substr($name, 0, 255),
        ];
    }

    /**
     * ลบไฟล์ทั้งโฟลเดอร์ของคำขอที่ถูกลบ · แถว ATTACHMENT ถูกลบตาม FK cascade แต่ไฟล์ไม่ถูกลบตาม
     * เรียกหลัง commit เท่านั้น หาก transaction ล้ม ไฟล์ยังอยู่คู่กับข้อมูลเดิม · ห้ามใช้ตอนเปลี่ยนรูป (ใช้ AttachmentFiles::save)
     *
     * @param  iterable<int>  $ids
     * @param  class-string<TimeCorrection|EarlyLeaveRequest>  $type
     */
    public static function deleteFiles(iterable $ids, string $type = TimeCorrection::class): void
    {
        foreach ($ids as $id) {
            Storage::disk('local')->deleteDirectory(self::folder($type, $id));
        }
    }

    private static function folder(string $type, int $id): string
    {
        return self::FOLDERS[$type].'/'.$id;
    }
}
