<?php

namespace App\Support\Attendance;

use App\Models\Attachment;
use App\Models\TimeCorrection;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * รูปหลักฐานของคำขอแก้เวลา (Feature 4 · ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan TC1–TC8)
 * ย่อรูปก่อนเก็บด้วย EvidenceImage · เก็บใน disk local (ไม่เปิดเป็น URL สาธารณะ) และเข้ารหัสเนื้อไฟล์ด้วย APP_KEY แบบเดียวกับใบรับรองแพทย์ของใบลา
 */
class CorrectionEvidence
{
    public static function store(TimeCorrection $correction, UploadedFile $file): Attachment
    {
        $path = self::folder($correction->id).'/'.Str::uuid().'.enc';
        $name = $file->getClientOriginalName();
        $compressed = EvidenceImage::compress($file->get());
        if ($compressed !== null) {
            // ไฟล์ที่ย่อแล้วเป็น JPEG เสมอ นามสกุลจึงต้องตรงกับเนื้อไฟล์
            $name = preg_replace('/\.png$/i', '.jpg', $name);
        }
        if (! Storage::disk('local')->put($path, Crypt::encrypt($compressed ?? $file->get()))) {
            // disk local ไม่โยน exception เอง หากปล่อยผ่านจะได้คำขอที่อ้างถึงรูปซึ่งไม่มีอยู่จริง
            throw new RuntimeException('บันทึกรูปหลักฐานของคำขอแก้เวลาไม่สำเร็จ');
        }

        return $correction->attachments()->create([
            'file_url' => $path,
            'original_name' => mb_substr($name, 0, 255),
            'uploaded_at' => now(),
        ]);
    }

    /**
     * ลบไฟล์ของคำขอที่ถูกลบ · แถว ATTACHMENT ถูกลบตาม FK cascade แต่ไฟล์ไม่ถูกลบตาม
     * เรียกหลัง commit เท่านั้น หาก transaction ล้ม ไฟล์ยังอยู่คู่กับข้อมูลเดิม
     *
     * @param  iterable<int>  $correctionIds
     */
    public static function deleteFiles(iterable $correctionIds): void
    {
        foreach ($correctionIds as $id) {
            Storage::disk('local')->deleteDirectory(self::folder($id));
        }
    }

    private static function folder(int $correctionId): string
    {
        return 'time-correction-evidence/'.$correctionId;
    }
}
