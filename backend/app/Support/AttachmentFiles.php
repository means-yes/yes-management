<?php

namespace App\Support;

use App\Exceptions\ApiException;
use App\Models\Attachment;
use App\Models\EarlyLeaveRequest;
use App\Models\LeaveRequest;
use App\Models\TimeCorrection;
use Closure;
use Illuminate\Http\Response;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

/**
 * ไฟล์แนบของคำขอทุกประเภท (ใบลา คำขอแก้เวลา คำขอออกก่อนเวลา) · คำขอหนึ่งมีได้หลายไฟล์ (AttachmentInput::MAX_FILES)
 * เก็บใน disk local (ไม่เปิดเป็น URL สาธารณะ) และเข้ารหัสเนื้อไฟล์ด้วย APP_KEY ตามข้อกำหนดข้อมูลส่วนบุคคล
 */
class AttachmentFiles
{
    /**
     * บันทึกคำขอพร้อมไฟล์แนบใน transaction เดียว · มีไฟล์เดิมอยู่แล้วให้ไฟล์ใหม่แทนทั้งชุด
     * ไฟล์เดิมถูกลบหลัง commit เท่านั้น และหาก transaction ล้ม ไฟล์ใหม่ทุกไฟล์ที่เก็บไปแล้วถูกลบ จึงไม่มีไฟล์ค้างหรือไฟล์หาย
     *
     * @template T of LeaveRequest|TimeCorrection|EarlyLeaveRequest
     *
     * @param  Closure(): T  $write  ล็อก ตรวจ และบันทึกคำขอ
     * @param  list<UploadedFile>  $files  ไฟล์ใหม่ · [] = ไม่เปลี่ยนไฟล์
     * @param  Closure(T, UploadedFile): array{file_url: string, original_name: string}  $put  เก็บไฟล์ใหม่ทีละไฟล์
     * @return T
     */
    public static function save(Closure $write, array $files, Closure $put): LeaveRequest|TimeCorrection|EarlyLeaveRequest
    {
        $new = [];
        $old = [];

        try {
            $request = DB::transaction(function () use ($write, $files, $put, &$new, &$old) {
                $request = $write();
                if ($files !== []) {
                    // จดที่เก็บทันทีทีละไฟล์ หากไฟล์ถัดไปล้มเหลวจะได้ลบไฟล์ก่อนหน้าได้ครบ
                    foreach ($files as $file) {
                        $new[] = $put($request, $file);
                    }
                    $old = $request->attachments()->pluck('file_url')->all();
                    $request->attachments()->delete();
                    $request->attachments()->createMany(array_map(fn (array $file) => [...$file, 'uploaded_at' => now()], $new));
                }

                return $request;
            });
        } catch (Throwable $e) {
            Storage::disk('local')->delete(array_column($new, 'file_url'));

            throw $e;
        }
        Storage::disk('local')->delete($old);

        return $request;
    }

    /** เข้ารหัสแล้วเก็บไฟล์ คืนที่เก็บไฟล์ */
    public static function putEncrypted(string $folder, string $content): string
    {
        $path = $folder.'/'.Str::uuid().'.enc';
        if (! Storage::disk('local')->put($path, Crypt::encrypt($content))) {
            // disk local ไม่โยน exception เอง หากปล่อยผ่านจะได้คำขอที่อ้างถึงไฟล์ซึ่งไม่มีอยู่จริง
            throw new RuntimeException('บันทึกไฟล์แนบของคำขอไม่สำเร็จ');
        }

        return $path;
    }

    /** ถอดรหัสแล้วส่งให้เปิดในเบราว์เซอร์ · ผู้เรียกต้องตรวจสิทธิ์ก่อน */
    public static function response(Attachment $file): Response
    {
        $encrypted = Storage::disk('local')->get($file->file_url);
        if ($encrypted === null) {
            throw new ApiException(404, 'NOT_FOUND', 'ไม่พบไฟล์แนบที่ต้องการ');
        }
        $content = Crypt::decrypt($encrypted);
        $name = $file->original_name ?: "attachment-{$file->id}";

        return response($content, 200, [
            'Content-Type' => (new \finfo(FILEINFO_MIME_TYPE))->buffer($content) ?: 'application/octet-stream',
            'Content-Disposition' => 'inline; filename="'.addcslashes($name, '"\\').'"',
            'Cache-Control' => 'no-store',
        ]);
    }
}
