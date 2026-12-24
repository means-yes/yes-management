<?php

namespace Tests\Feature\Attendance;

use App\Models\Attachment;
use App\Models\Attendance;
use App\Models\TimeCorrection;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Feature\Employees\EmployeeTestCase;

/** Feature 4 · รูปหลักฐานของคำขอแก้เวลา (ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan TC1–TC8) */
class TimeCorrectionEvidenceTest extends EmployeeTestCase
{
    /** PNG 1x1 จริง เพื่อให้การตรวจชนิดไฟล์จากเนื้อหาทำงานเหมือนใช้งานจริง */
    private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->travelTo(Carbon::parse('2027-03-02 10:00:00', 'Asia/Bangkok'));
    }

    /** ไฟล์จริงบนดิสก์ (ไม่ใช้ UploadedFile::fake เพราะตัวจำลองตัดสินชนิดไฟล์จากชื่อ ไม่ใช่เนื้อหา) */
    private function file(string $name, string $content): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'tc');
        file_put_contents($path, $content);
        $this->beforeApplicationDestroyed(fn () => @unlink($path));

        return new UploadedFile($path, $name, null, null, true);
    }

    private function png(): UploadedFile
    {
        return $this->file('หลักฐาน.png', base64_decode(self::PNG));
    }

    private function submit(string $key, ?UploadedFile $evidence, array $body = []): TestResponse
    {
        return $this->as($key)->post('/api/v1/time-corrections', $body + [
            'work_date' => '2027-03-01', 'new_check_in' => '09:25', 'reason' => 'ลืมบันทึก check in', 'evidence' => $evidence,
        ], ['Accept' => 'application/json']);
    }

    /** ยื่นพร้อมรูปแล้วคืนคำขอและที่เก็บไฟล์ */
    private function submitted(string $key, array $body = []): array
    {
        $id = $this->submit($key, $this->png(), $body)->assertCreated()->json('data.id');
        $path = Attachment::where('time_correction_id', $id)->sole()->file_url;
        Storage::disk('local')->assertExists($path);

        return [$id, $path];
    }

    public function test_tc1_evidence_is_stored_encrypted_and_approver_can_open_it(): void
    {
        $response = $this->submit('emp', $this->png())->assertCreated()->assertJsonPath('data.attachments.0.name', 'หลักฐาน.png');
        $id = $response->json('data.id');
        $attachment = Attachment::sole();
        $this->assertSame($id, $attachment->time_correction_id);
        $this->assertNull($attachment->leave_request_id);
        $this->assertStringNotContainsString('PNG', Storage::disk('local')->get($attachment->file_url));
        $this->assertStringNotContainsString($attachment->file_url, $response->getContent());

        $this->as('emp')->getJson('/api/v1/time-corrections')->assertJsonPath('data.0.attachments.0.id', $attachment->id);
        $this->as('sa')->getJson('/api/v1/approvals?type=time_correction')->assertJsonPath('data.0.detail.attachments.0.id', $attachment->id);
        $this->as('sa')->getJson("/api/v1/approvals/time_correction/{$id}")->assertJsonPath('data.detail.attachments.0.name', 'หลักฐาน.png');

        $file = $this->as('sa')->get("/api/v1/approvals/attachments/{$attachment->id}")->assertOk()->assertHeader('Content-Type', 'image/png');
        $this->assertSame(base64_decode(self::PNG), $file->getContent());
        $this->assertStringContainsString('no-store', $file->headers->get('Cache-Control'));

        // อนุมัติแล้วยังเปิดดูหลักฐานย้อนหลังได้
        $this->as('hr')->postJson("/api/v1/approvals/time-corrections/{$id}/approve")->assertOk();
        $this->as('sa')->postJson("/api/v1/approvals/time_correction/{$id}/approve")->assertOk()->assertJsonPath('data.detail.attachments.0.id', $attachment->id);
        $this->as('sa')->get("/api/v1/approvals/attachments/{$attachment->id}")->assertOk();
    }

    public function test_tc2_only_approvers_can_open_evidence(): void
    {
        $this->submitted('emp');
        $id = Attachment::sole()->id;

        // ช่องทางของผู้อนุมัติขั้น 1 และ 2: HR / Admin เฉพาะบริษัทตน · Lead เฉพาะทีมที่ตนเป็นหัวหน้า
        $url = "/api/v1/approvals/time-corrections/attachments/{$id}";
        foreach (['sa', 'admin', 'hr'] as $key) {
            $this->assertSame(base64_decode(self::PNG), $this->as($key)->get($url)->assertOk()->getContent());
        }
        foreach (['hrB', 'lead'] as $key) {
            $this->as($key)->getJson($url)->assertNotFound();
        }
        $this->as('emp')->getJson($url)->assertForbidden();

        foreach (['admin', 'hr', 'lead', 'emp'] as $key) {
            $this->as($key)->getJson("/api/v1/approvals/attachments/{$id}")->assertForbidden();
        }
        // กล่องใบลา Intern เปิดให้ HR และ Lead แต่ต้องไม่เป็นทางอ้อมไปเปิดรูปของคำขอแก้เวลา
        foreach (['sa', 'admin', 'hr', 'lead'] as $key) {
            $this->as($key)->getJson("/api/v1/approvals/intern-leaves/attachments/{$id}")->assertNotFound();
        }
    }

    public function test_tc3_evidence_is_required(): void
    {
        $this->as('emp')->postJson('/api/v1/time-corrections', ['work_date' => '2027-03-01', 'new_check_in' => '09:25', 'reason' => 'ลืม'])
            ->assertStatus(422)->assertJsonPath('errors.evidence.0', 'กรุณาแนบรูปหลักฐานประกอบคำขอแก้เวลา');
        $this->assertSame([0, 0], [TimeCorrection::count(), Attendance::count()]);
    }

    public function test_tc4_rejects_non_image_and_oversized_file(): void
    {
        $this->submit('emp', $this->file('doc.pdf', '%PDF-1.4 test'))
            ->assertStatus(422)->assertJsonPath('errors.evidence.0', 'รูปหลักฐานต้องเป็นไฟล์ JPG หรือ PNG');
        // เปลี่ยนนามสกุลเป็นรูปแต่เนื้อหาไม่ใช่รูป
        $this->submit('emp', $this->file('fake.png', '<html><script>alert(1)</script></html>'))
            ->assertStatus(422)->assertJsonPath('errors.evidence.0', 'รูปหลักฐานต้องเป็นไฟล์ JPG หรือ PNG');
        $this->submit('emp', $this->file('big.png', base64_decode(self::PNG).str_repeat('0', 5120 * 1024)))
            ->assertStatus(422)->assertJsonPath('errors.evidence.0', 'รูปหลักฐานต้องมีขนาดไม่เกิน 5 MB');

        $this->assertSame(0, TimeCorrection::count());
        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    public function test_tc5_rejected_duplicate_request_leaves_no_file(): void
    {
        [, $path] = $this->submitted('emp');
        $this->submit('emp', $this->png())->assertStatus(409)->assertJsonPath('code', 'CORRECTION_PENDING');

        $this->assertSame([$path], Storage::disk('local')->allFiles());
    }

    /** รูปใหญ่ที่ซ้ายแดงขวาน้ำเงิน มีจุดรบกวนให้ขนาดไฟล์ใกล้เคียงรูปถ่าย */
    private function photo(int $width, int $height): \GdImage
    {
        $image = imagecreatetruecolor($width, $height);
        imagefilledrectangle($image, 0, 0, intdiv($width, 2), $height, imagecolorallocate($image, 220, 20, 20));
        imagefilledrectangle($image, intdiv($width, 2), 0, $width, $height, imagecolorallocate($image, 20, 20, 220));
        mt_srand(1);
        for ($i = 0; $i < 40000; $i++) {
            imagesetpixel($image, mt_rand(0, $width - 1), mt_rand(0, $height - 1), imagecolorallocate($image, 128, 128, 128));
        }

        return $image;
    }

    /** ยื่นรูปแล้วคืน [ชื่อไฟล์, เนื้อไฟล์ที่ผู้อนุมัติเปิดได้, Content-Type] */
    private function opened(string $workDate, string $name, string $content): array
    {
        $attachment = $this->submit('emp', $this->file($name, $content), ['work_date' => $workDate])->assertCreated()->json('data.attachments.0');
        $file = $this->as('sa')->get("/api/v1/approvals/attachments/{$attachment['id']}")->assertOk();

        return [$attachment['name'], $file->getContent(), $file->headers->get('Content-Type')];
    }

    public function test_tc7_large_photo_is_shrunk_and_kept_upright(): void
    {
        // JPEG จากมือถือถ่ายแนวตั้ง: พิกเซลเก็บแนวนอน และ EXIF Orientation = 6 (ต้องหมุนตามเข็ม 90 องศา)
        ob_start();
        imagejpeg($this->photo(3000, 2000), null, 95);
        $jpeg = ob_get_clean();
        $tiff = "MM\0\x2A".pack('N', 8).pack('n', 1).pack('nnNnn', 0x0112, 3, 1, 6, 0).pack('N', 0);
        $jpeg = "\xFF\xD8\xFF\xE1".pack('n', strlen($tiff) + 8)."Exif\0\0".$tiff.substr($jpeg, 2);

        [$name, $content, $type] = $this->opened('2027-03-01', 'photo.JPG', $jpeg);
        $this->assertSame(['photo.JPG', 'image/jpeg'], [$name, $type]);
        $this->assertLessThan(strlen($jpeg) / 2, strlen($content));
        $this->assertStringNotContainsString('Exif', $content);
        $this->assertSame([1067, 1600], array_slice(getimagesizefromstring($content), 0, 2));
        $image = imagecreatefromstring($content);
        $top = imagecolorsforindex($image, imagecolorat($image, 500, 200));
        $bottom = imagecolorsforindex($image, imagecolorat($image, 500, 1400));
        $this->assertGreaterThan($top['blue'], $top['red']);
        $this->assertGreaterThan($bottom['red'], $bottom['blue']);

        // PNG เก็บเป็น JPEG ชื่อไฟล์จึงเปลี่ยนนามสกุลตาม
        ob_start();
        imagepng($this->photo(2400, 1200));
        [$name, $content, $type] = $this->opened('2027-02-26', 'หน้าจอ.png', ob_get_clean());
        $this->assertSame(['หน้าจอ.jpg', 'image/jpeg'], [$name, $type]);
        $this->assertSame([1600, 800], array_slice(getimagesizefromstring($content), 0, 2));

        // ภาพหน้าจอแบบเลื่อนยาว: ด้านสั้นไม่ต่ำกว่า 720 เพื่อให้ยังอ่านข้อความได้
        ob_start();
        imagepng($this->photo(1080, 8000));
        $png = ob_get_clean();
        [, $content] = $this->opened('2027-02-25', 'chat.png', $png);
        $this->assertSame([720, 5333], array_slice(getimagesizefromstring($content), 0, 2));
        $this->assertLessThan(strlen($png), strlen($content));
    }

    public function test_tc8_image_that_cannot_be_shrunk_is_kept_as_is(): void
    {
        // 64 ล้านพิกเซลแต่ไฟล์เล็ก: ไม่คลายรูปเพื่อไม่ให้หน่วยความจำเต็ม และคำขอยังยื่นได้
        $palette = imagecreate(8000, 8000);
        imagecolorallocate($palette, 255, 255, 255);
        ob_start();
        imagepng($palette);
        $png = ob_get_clean();
        unset($palette);

        $limit = ini_get('memory_limit');
        $this->assertSame(['big.png', $png, 'image/png'], $this->opened('2027-03-01', 'big.png', $png));
        $this->assertSame($limit, ini_get('memory_limit'));
    }

    public function test_tc6_file_is_removed_with_its_request_in_every_delete_path(): void
    {
        // ผู้ยื่นถอนคำขอ
        [$id, $path] = $this->submitted('emp');
        $this->as('emp')->deleteJson("/api/v1/time-corrections/{$id}")->assertOk();
        Storage::disk('local')->assertMissing($path);

        // Super admin ล้างข้อมูลการลงเวลา · ไฟล์ของคำขอนอกช่วงยังอยู่
        [, $path] = $this->submitted('emp');
        [, $outside] = $this->submitted('emp', ['work_date' => '2027-02-26']);
        // แถวของคำขอที่ยังไม่อนุมัติไม่มีสถานะ จึงไม่กรองสถานะ
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-01', 'date_to' => '2027-03-01', 'confirm' => true])
            ->assertOk()->assertJsonPath('data.time_corrections', 1);
        Storage::disk('local')->assertMissing($path);
        Storage::disk('local')->assertExists($outside);

        // เครื่องมือทดสอบเวลา (ลบคำขอผ่าน cascade ของแถวการลงเวลา)
        [, $path] = $this->submitted('sa', ['work_date' => '2027-03-02']);
        $this->as('sa')->postJson('/api/v1/dev/attendances/reset-today')->assertOk()->assertJsonPath('data.deleted', 1);
        Storage::disk('local')->assertMissing($path);

        // ลบพนักงานถาวร
        $employee = $this->users['emp']->employee;
        $this->as('sa')->deleteJson("/api/v1/employees/{$employee->id}", ['confirm_code' => $employee->employee_code, 'reason' => 'ทดสอบ'])->assertOk();
        Storage::disk('local')->assertMissing($outside);

        $this->assertSame(0, Attachment::count());
        $this->assertSame(0, Attendance::count());
        $this->assertSame([], Storage::disk('local')->allFiles());
    }
}
