<?php

namespace Tests\Feature\Attachments;

use App\Models\Attachment;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\TimeCorrection;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use RuntimeException;
use Tests\Feature\Employees\EmployeeTestCase;

/** Feature 4, 5 · แนบไฟล์ได้สูงสุด 5 ไฟล์ต่อคำขอ ทั้งใบลา คำขอแก้เวลา และคำขอออกก่อนเวลา (ผู้ใช้สั่ง 25 ธ.ค. 2569 · test-plan MF1–MF8) */
class MultipleAttachmentsTest extends EmployeeTestCase
{
    private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    private const TC = '/api/v1/time-corrections';

    private const EL = '/api/v1/early-leave-requests';

    private int $sickId;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->travelTo(Carbon::parse('2027-03-02 10:00:00', 'Asia/Bangkok'));
        $this->sickId = LeaveType::create(['name' => 'ลาป่วย', 'default_days' => 30, 'max_days' => 30, 'team_overlap_ok' => true, 'cert_required_days' => 3])->id;
        Employment::updateOrCreate(['employee_id' => $this->employeeId('emp')], [
            'employee_type' => 'permanent', 'employment_type' => 'monthly', 'manpower_type' => 'new',
            'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00',
        ]);
        EmploymentPeriod::updateOrCreate(['employee_id' => $this->employeeId('emp')], ['company_id' => $this->companyA->id, 'start_date' => '2026-01-05']);
    }

    private function png(string $name): UploadedFile
    {
        return UploadedFile::fake()->createWithContent($name, base64_decode(self::PNG));
    }

    /** @return list<UploadedFile> */
    private function pngs(int $count, string $prefix = 'รูป'): array
    {
        return array_map(fn (int $n) => $this->png("{$prefix}{$n}.png"), range(1, $count));
    }

    /** @return list<UploadedFile> ไฟล์ที่เนื้อหาต่างกัน เพื่อตรวจว่าเปิดได้ถูกไฟล์ */
    private function pdfs(int $count, string $prefix = 'ใบ'): array
    {
        return array_map(fn (int $n) => UploadedFile::fake()->createWithContent("{$prefix}{$n}.pdf", "%PDF-1.4 {$prefix}{$n}"), range(1, $count));
    }

    private function send(string $url, array $body): TestResponse
    {
        return $this->as('emp')->post($url, $body, ['Accept' => 'application/json']);
    }

    private function correction(array $files): TestResponse
    {
        return $this->send(self::TC, ['work_date' => '2027-03-01', 'new_check_in' => '09:20', 'reason' => 'ลืมบันทึกเวลา'] + $files);
    }

    private function leave(array $files): TestResponse
    {
        return $this->send('/api/v1/leaves', ['leave_type_id' => $this->sickId, 'period' => 'full',
            'start_date' => '2027-03-03', 'end_date' => '2027-03-05', 'reason' => 'ไข้หวัด'] + $files);
    }

    private function names(TestResponse $response): array
    {
        return array_column($response->json('data.attachments'), 'name');
    }

    private function assertFilesOnDisk(int $count): void
    {
        $this->assertSame($count, Attachment::count());
        $this->assertEqualsCanonicalizing(Attachment::pluck('file_url')->all(), Storage::disk('local')->allFiles());
    }

    public function test_mf1_leave_keeps_every_file_and_approver_opens_each(): void
    {
        // ใบที่บังคับใบรับรองแพทย์ (3 วัน) ผ่านได้ด้วยช่องแบบหลายไฟล์
        $response = $this->leave(['medical_certs' => $this->pdfs(3)])->assertCreated();
        $this->assertSame(['ใบ1.pdf', 'ใบ2.pdf', 'ใบ3.pdf'], $this->names($response));
        $this->assertFilesOnDisk(3);

        $files = $this->as('sa')->getJson("/api/v1/approvals/leave/{$response->json('data.id')}")->assertOk()->json('data.detail.attachments');
        $this->assertCount(3, $files);
        foreach ($files as $i => $file) {
            $this->assertSame('%PDF-1.4 ใบ'.($i + 1), $this->as('sa')->get("/api/v1/approvals/attachments/{$file['id']}")->assertOk()->getContent());
            $this->assertSame('%PDF-1.4 ใบ'.($i + 1), $this->as('emp')->get("/api/v1/me/attachments/{$file['id']}")->assertOk()->getContent());
        }
    }

    public function test_mf2_time_correction_and_early_leave_keep_every_image(): void
    {
        $this->assertCount(5, $this->names($this->correction(['evidences' => $this->pngs(5)])->assertCreated()));
        $early = $this->send(self::EL, ['work_date' => '2027-03-04', 'leave_time' => '15:00', 'reason' => 'พบแพทย์', 'evidences' => $this->pngs(2)])->assertCreated();
        $this->assertSame(['รูป1.png', 'รูป2.png'], $this->names($early));
        $this->assertFilesOnDisk(7);

        // ถอนคำขอแล้วไฟล์ทุกไฟล์ถูกลบ
        $this->as('emp')->deleteJson(self::TC.'/'.TimeCorrection::sole()->id)->assertOk();
        $this->assertFilesOnDisk(2);
    }

    public function test_mf3_old_screen_shape_does_not_duplicate_the_first_file(): void
    {
        // หน้าจอรุ่นก่อนส่งไฟล์แรกที่ช่องเดิม แล้วส่งทุกไฟล์ซ้ำที่ช่องแบบรายการ
        $files = $this->pngs(2);
        $this->assertSame(['รูป1.png', 'รูป2.png'], $this->names($this->correction(['evidence' => $files[0], 'evidences' => $files])->assertCreated()));
        $this->assertFilesOnDisk(2);

        // ส่งไฟล์เดียวที่ช่องเดิมยังใช้ได้
        $this->assertSame(['ใบ1.pdf'], $this->names($this->leave(['medical_cert' => $this->pdfs(1)[0]])->assertCreated()));
    }

    public function test_mf4_edit_replaces_the_whole_set_or_keeps_it(): void
    {
        $leave = $this->leave(['medical_certs' => $this->pdfs(3)])->json('data.id');
        $this->assertSame(['ใบ1.pdf', 'ใบ2.pdf', 'ใบ3.pdf'],
            $this->names($this->send("/api/v1/leaves/{$leave}/edit", ['reason' => 'แก้เหตุผล'])->assertOk()));
        $this->assertSame(['ใหม่1.pdf', 'ใหม่2.pdf'],
            $this->names($this->send("/api/v1/leaves/{$leave}/edit", ['reason' => 'แก้ไฟล์', 'medical_certs' => $this->pdfs(2, 'ใหม่')])->assertOk()));
        $this->assertFilesOnDisk(2);

        $correction = $this->correction(['evidences' => $this->pngs(3)])->json('data.id');
        $edited = $this->send(self::TC."/{$correction}/edit", ['new_check_in' => '09:20', 'reason' => 'เปลี่ยนรูป', 'evidences' => $this->pngs(1, 'ใหม่')])->assertOk();
        $this->assertSame(['ใหม่1.png'], $this->names($edited));
        $this->assertFilesOnDisk(3);
    }

    public function test_mf5_more_than_five_files_or_any_bad_file_is_rejected_at_the_form_field(): void
    {
        $this->correction(['evidences' => $this->pngs(6)])->assertStatus(422)
            ->assertJsonPath('errors', ['evidence' => ['แนบไฟล์ได้ไม่เกิน 5 ไฟล์ต่อคำขอ']]);
        $this->correction(['evidences' => [$this->png('ดี.png'), ...$this->pdfs(1, 'ผิด')]])->assertStatus(422)
            ->assertJsonPath('errors', ['evidence' => ['ผิด1.pdf: รูปหลักฐานต้องเป็นไฟล์ JPG หรือ PNG']]);
        $this->leave(['medical_certs' => [...$this->pdfs(1), UploadedFile::fake()->create('ใหญ่.pdf', 5121, 'application/pdf')]])->assertStatus(422)
            ->assertJsonPath('errors', ['medical_cert' => ['ใหญ่.pdf: ไฟล์ใบรับรองแพทย์ต้องมีขนาดไม่เกิน 5 MB']]);
        // ค่าที่ไม่ใช่ไฟล์
        $this->correction(['evidences' => ['ข้อความ']])->assertStatus(422)->assertJsonPath('errors.evidence.0', 'ไฟล์รูปหลักฐานไม่ถูกต้อง');

        $this->assertSame([0, 0], [TimeCorrection::count(), LeaveRequest::count()]);
        $this->assertFilesOnDisk(0);
    }

    public function test_mf6_failure_on_a_later_file_leaves_nothing_behind(): void
    {
        $id = $this->correction(['evidences' => $this->pngs(2)])->json('data.id');
        $before = Storage::disk('local')->allFiles();
        $created = 0;
        Attachment::creating(function () use (&$created) {
            if (++$created === 2) {
                throw new RuntimeException('จำลองฐานข้อมูลล้มที่ไฟล์ที่ 2');
            }
        });

        $this->send(self::TC."/{$id}/edit", ['new_check_in' => '09:00', 'reason' => 'เปลี่ยนรูป', 'evidences' => $this->pngs(3, 'ใหม่')])->assertStatus(500);

        $this->assertSame($before, Storage::disk('local')->allFiles());
        $this->assertFilesOnDisk(2);
        $this->assertSame('ลืมบันทึกเวลา', TimeCorrection::sole()->reason);
    }

    public function test_mf7_attach_later_accepts_many_files_once(): void
    {
        $id = $this->send('/api/v1/leaves', ['leave_type_id' => $this->sickId, 'period' => 'full', 'start_date' => '2027-03-03', 'reason' => 'ไข้หวัด'])->json('data.id');
        $this->assertCount(4, $this->names($this->send("/api/v1/leaves/{$id}/attachments", ['medical_certs' => $this->pdfs(4)])->assertOk()));
        $this->send("/api/v1/leaves/{$id}/attachments", ['medical_certs' => $this->pdfs(1)])->assertStatus(409)->assertJsonPath('code', 'LEAVE_CANNOT_ATTACH');
        $this->assertFilesOnDisk(4);
    }

    public function test_mf8_request_larger_than_post_max_size_gets_a_clear_message(): void
    {
        // PHP ทิ้งเนื้อหาทั้งคำขอเมื่อเกิน post_max_size เหลือเพียง Content-Length ให้ตรวจ
        $this->as('emp')->call('POST', self::TC, [], [], [], ['CONTENT_LENGTH' => (string) PHP_INT_MAX, 'HTTP_ACCEPT' => 'application/json'])
            ->assertStatus(413)->assertJsonPath('code', 'PAYLOAD_TOO_LARGE');
        $this->assertSame(0, TimeCorrection::count());
    }
}
