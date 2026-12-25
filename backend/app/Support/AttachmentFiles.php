<?php

namespace App\Support;

use App\Exceptions\ApiException;
use App\Models\Attachment;
use App\Models\EarlyLeaveRequest;
use App\Models\LeaveRequest;
use App\Models\TimeCorrection;
use Closure;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

/**
 * ไฟล์แนบของคำขอทุกประเภท (ใบลา คำขอแก้เวลา คำขอออกก่อนเวลา) · คำขอหนึ่งมีได้ 1 ไฟล์
 * เก็บใน disk local (ไม่เปิดเป็น URL สาธารณะ) และเข้ารหัสเนื้อไฟล์ด้วย APP_KEY ตามข้อกำหนดข้อมูลส่วนบุคคล
 */
class AttachmentFiles
{
    /**
     * บันทึกคำขอพร้อมไฟล์แนบใน transaction เดียว · มีไฟล์เดิมอยู่แล้วให้ไฟล์ใหม่แทน
     * ไฟล์เดิมถูกลบหลัง commit เท่านั้น และหาก transaction ล้ม ไฟล์ใหม่ถูกลบ จึงไม่มีไฟล์ค้างหรือไฟล์หาย
     *
     * @template T of LeaveRequest|TimeCorrection|EarlyLeaveRequest
     *
     * @param  Closure(): T  $write  ล็อก ตรวจ และบันทึกคำขอ
     * @param  (Closure(T): array{file_url: string, original_name: string})|null  $put  เก็บไฟล์ใหม่ · null = ไม่เปลี่ยนไฟล์
     * @return T
     */
    public static function save(Closure $write, ?Closure $put): LeaveRequest|TimeCorrection|EarlyLeaveRequest
    {
        $new = null;
        $old = [];

        try {
            $request = DB::transaction(function () use ($write, $put, &$new, &$old) {
                $request = $write();
                if ($put !== null) {
                    $new = $put($request);
                    $old = $request->attachments()->pluck('file_url')->all();
                    $request->attachments()->delete();
                    $request->attachments()->create([...$new, 'uploaded_at' => now()]);
                }

                return $request;
            });
        } catch (Throwable $e) {
            if ($new !== null) {
                Storage::disk('local')->delete($new['file_url']);
            }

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
