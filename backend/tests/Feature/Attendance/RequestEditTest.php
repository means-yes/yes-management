<?php

namespace Tests\Feature\Attendance;

use App\Models\ApprovalLog;
use App\Models\Attachment;
use App\Models\Attendance;
use App\Models\EarlyLeaveRequest;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\NotificationLog;
use App\Models\Team;
use App\Models\TimeCorrection;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use RuntimeException;
use Tests\Feature\Employees\EmployeeTestCase;

/**
 * Feature 4 · ผู้ยื่นแก้คำขอแก้เวลาและคำขอออกก่อนเวลาก่อนอนุมัติขั้นแรก และเปิดรูปของตนเอง (ผู้ใช้สั่ง 25 ธ.ค. 2569 · test-plan RE1–RE14)
 * RE1–RE9 คำขอแก้เวลา · RE10–RE14 คำขอออกก่อนเวลา · emp อยู่ทีมที่ lead เป็นหัวหน้า
 */
class RequestEditTest extends EmployeeTestCase
{
    /** PNG 1x1 จริง 2 ภาพที่เนื้อไฟล์ต่างกัน เพื่อตรวจว่าเปิดได้รูปล่าสุด */
    private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    private const PNG_2 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    private const TC = '/api/v1/time-corrections';

    private const EL = '/api/v1/early-leave-requests';

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->at('2027-03-02 10:00:00');

        foreach (['emp', 'lead', 'hr', 'admin', 'sa'] as $key) {
            Employment::updateOrCreate(['employee_id' => $this->employeeId($key)], [
                'employee_type' => 'permanent', 'employment_type' => 'monthly', 'manpower_type' => 'new',
                'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00',
            ]);
            EmploymentPeriod::updateOrCreate(['employee_id' => $this->employeeId($key)], ['company_id' => $this->companyA->id, 'start_date' => '2026-01-05']);
        }
        $team = $this->org[$this->companyA->id]['team'];
        $this->assignOrg('emp', ['team_id' => $team]);
        $this->assignOrg('lead', ['team_id' => $team]);
        Team::whereKey($team)->update(['lead_employee_id' => $this->employeeId('lead')]);
    }

    private function at(string $datetime): void
    {
        $this->travelTo(Carbon::parse($datetime, 'Asia/Bangkok'));
    }

    private function iso(string $datetime): string
    {
        return Carbon::parse($datetime, 'Asia/Bangkok')->toIso8601String();
    }

    private function png(string $name = 'หลักฐาน.png', string $content = self::PNG): UploadedFile
    {
        return UploadedFile::fake()->createWithContent($name, base64_decode($content));
    }

    private function send(string $key, string $url, array $body): TestResponse
    {
        return $this->as($key)->post($url, $body, ['Accept' => 'application/json']);
    }

    private function correction(string $key = 'emp', array $body = []): int
    {
        return $this->send($key, self::TC, $body + [
            'work_date' => '2027-03-01', 'new_check_in' => '09:20', 'new_check_out' => '18:40', 'reason' => 'ลืมบันทึกเวลา', 'evidence' => $this->png(),
        ])->assertCreated()->assertJsonPath('data.can_edit', true)->assertJsonPath('data.edited_at', null)->json('data.id');
    }

    private function editCorrection(int $id, array $body = [], string $key = 'emp'): TestResponse
    {
        return $this->send($key, self::TC."/{$id}/edit", $body + ['new_check_in' => '09:20', 'new_check_out' => '18:40', 'reason' => 'แก้ไขเหตุผล']);
    }

    private function earlyLeave(string $key = 'emp', array $body = []): int
    {
        return $this->send($key, self::EL, $body + ['work_date' => '2027-03-05', 'leave_time' => '15:00', 'reason' => 'ไปพบแพทย์ตามนัด'])
            ->assertCreated()->assertJsonPath('data.can_edit', true)->assertJsonPath('data.edited_at', null)->json('data.id');
    }

    private function editEarly(int $id, array $body = [], string $key = 'emp'): TestResponse
    {
        return $this->send($key, self::EL."/{$id}/edit", $body + ['leave_time' => '16:00', 'reason' => 'เลื่อนเวลานัด']);
    }

    private function approval(string $key, int $id, string $action, array $body = []): TestResponse
    {
        $url = $key === 'sa' ? '/api/v1/approvals/time_correction' : '/api/v1/approvals/time-corrections';

        return $this->as($key)->postJson("{$url}/{$id}/{$action}", $body);
    }

    /** can_edit ที่หน้าจอได้รับต้องตรงกับผลที่ endpoint ยอมรับ */
    private function assertLocked(string $url, int $id): void
    {
        $row = collect($this->as('emp')->getJson($url)->assertOk()->json('data'))->firstWhere('id', $id);
        $this->assertFalse($row['can_edit']);
        ($url === self::TC ? $this->editCorrection($id) : $this->editEarly($id))->assertStatus(409)->assertJsonPath('code', 'REQUEST_NOT_EDITABLE');
        // ไม่เหลือไฟล์ของการแก้ที่ถูกปฏิเสธ
        $files = Storage::disk('local')->allFiles();
        $body = ['evidence' => $this->png('ใหม่.png', self::PNG_2)];
        ($url === self::TC ? $this->editCorrection($id, $body) : $this->editEarly($id, $body))->assertStatus(409);
        $this->assertSame($files, Storage::disk('local')->allFiles());
    }

    // ---------- คำขอแก้เวลา ----------

    public function test_re1_requester_edits_times_and_reason_while_pending(): void
    {
        $id = $this->correction();
        $attachment = Attachment::sole();
        $this->as('lead')->getJson("/api/v1/approvals/time-corrections/{$id}")->assertJsonPath('data.edited_at', null);

        $this->at('2027-03-02 11:15:00');
        $this->editCorrection($id, ['work_date' => '2027-02-26', 'new_check_in' => '09:10', 'reason' => ' ลืม check in ตอนเช้า '])->assertOk()
            ->assertJsonPath('data.work_date', '2027-03-01') // วันที่แก้ไม่ได้
            ->assertJsonPath('data.new_check_in', $this->iso('2027-03-01 09:10:00'))
            ->assertJsonPath('data.new_check_out', $this->iso('2027-03-01 18:40:00'))
            ->assertJsonPath('data.reason', 'ลืม check in ตอนเช้า')
            ->assertJsonPath('data.status', 'pending')->assertJsonPath('data.can_edit', true)
            ->assertJsonPath('data.edited_at', $this->iso('2027-03-02 11:15:00'))
            // ไม่ส่งรูป = คงรูปเดิม
            ->assertJsonPath('data.attachments', [['id' => $attachment->id, 'name' => 'หลักฐาน.png']])
            ->assertJsonPath('message', 'แก้ไขคำขอแก้เวลาแล้ว');

        // ผู้อนุมัติเห็นข้อมูลล่าสุดและเวลาที่แก้
        $this->as('lead')->getJson('/api/v1/approvals/time-corrections')
            ->assertJsonPath('data.0.edited_at', $this->iso('2027-03-02 11:15:00'))->assertJsonPath('data.0.detail.reason', 'ลืม check in ตอนเช้า');
        $this->as('sa')->getJson("/api/v1/approvals/time_correction/{$id}")->assertJsonPath('data.edited_at', $this->iso('2027-03-02 11:15:00'));

        // การอนุมัติไม่เปลี่ยนเวลาที่แก้ไขล่าสุด
        $this->at('2027-03-02 12:00:00');
        $this->approval('lead', $id, 'approve')->assertOk()->assertJsonPath('data.edited_at', $this->iso('2027-03-02 11:15:00'));
    }

    public function test_re2_replacing_image_leaves_one_file_and_one_row(): void
    {
        $id = $this->correction();
        $old = Attachment::sole();

        $response = $this->editCorrection($id, ['evidence' => $this->png('ใหม่.png', self::PNG_2)])->assertOk()->assertJsonCount(1, 'data.attachments');
        $new = Attachment::sole();
        $response->assertJsonPath('data.attachments.0', ['id' => $new->id, 'name' => 'ใหม่.png']);
        $this->assertSame([$new->file_url], Storage::disk('local')->allFiles());
        $this->assertNotSame($old->file_url, $new->file_url);
        $this->assertStringNotContainsString('PNG', Storage::disk('local')->get($new->file_url));

        // ผู้ยื่นและผู้อนุมัติเปิดได้รูปล่าสุด
        $file = $this->as('emp')->get("/api/v1/me/attachments/{$new->id}")->assertOk()->assertHeader('Content-Type', 'image/png');
        $this->assertSame(base64_decode(self::PNG_2), $file->getContent());
        $this->assertStringContainsString('no-store', $file->headers->get('Cache-Control'));
        $this->assertStringStartsWith('inline', $file->headers->get('Content-Disposition'));
        $this->assertSame($file->getContent(), $this->as('lead')->get("/api/v1/approvals/time-corrections/attachments/{$new->id}")->assertOk()->getContent());
    }

    public function test_re3_edit_is_validated_like_submission(): void
    {
        $id = $this->correction(body: ['work_date' => '2027-03-02', 'new_check_in' => '09:20', 'new_check_out' => null]);
        // เวลาในอนาคต และเวลาออกไม่หลังเวลาเข้า ใช้กติกาเดียวกันทั้งตอนยื่นและตอนแก้
        $future = ['new_check_in' => '10:30', 'new_check_out' => null];
        $reversed = ['new_check_in' => '09:20', 'new_check_out' => '09:20'];
        $create = ['work_date' => '2027-03-02', 'reason' => 'ลืม', 'evidence' => $this->png()];
        foreach ([$this->editCorrection($id, $future), $this->send('lead', self::TC, $future + $create)] as $response) {
            $response->assertStatus(422)->assertJsonPath('errors.new_check_in.0', 'ขอแก้เป็นเวลาในอนาคตไม่ได้');
        }
        foreach ([$this->editCorrection($id, $reversed), $this->send('lead', self::TC, $reversed + $create)] as $response) {
            $response->assertStatus(422)->assertJsonPath('errors.new_check_out.0', 'เวลาออกต้องหลังเวลาเข้า');
        }

        $this->editCorrection($id, ['new_check_in' => '', 'new_check_out' => ''])->assertStatus(422)->assertJsonValidationErrors(['new_check_in', 'new_check_out']);
        $this->editCorrection($id, ['new_check_out' => null, 'reason' => '   '])->assertStatus(422)->assertJsonPath('errors.reason.0', 'กรุณากรอกเหตุผลการขอแก้เวลา');
        $this->editCorrection($id, ['new_check_out' => null, 'evidence' => UploadedFile::fake()->create('doc.pdf', 10, 'application/pdf')])
            ->assertStatus(422)->assertJsonPath('errors.evidence.0', 'รูปหลักฐานต้องเป็นไฟล์ JPG หรือ PNG');
        $this->assertNull(TimeCorrection::findOrFail($id)->edited_at);

        // เว้นว่าง = ไม่ขอแก้ฝั่งนั้น จึงล้างเวลาที่เคยขอไว้
        $this->editCorrection($id, ['new_check_in' => '', 'new_check_out' => '09:50'])->assertOk()
            ->assertJsonPath('data.new_check_in', null)->assertJsonPath('data.new_check_out', $this->iso('2027-03-02 09:50:00'));
    }

    public function test_re4_unchanged_times_are_not_checked_again(): void
    {
        // ขอแก้เฉพาะเวลาออกไว้ก่อน แล้วเวลาเข้าของวันนั้นถูกบันทึกหลังเวลาออกที่ขอ
        $id = $this->correction(body: ['work_date' => '2027-03-02', 'new_check_in' => null, 'new_check_out' => '09:40']);
        Attendance::sole()->update(['check_in' => '2027-03-02 09:55:00']);

        $this->editCorrection($id, ['new_check_in' => null, 'new_check_out' => '09:40', 'reason' => 'เพิ่มรายละเอียด', 'evidence' => $this->png('ใหม่.png')])->assertOk()
            ->assertJsonPath('data.reason', 'เพิ่มรายละเอียด')->assertJsonPath('data.new_check_out', $this->iso('2027-03-02 09:40:00'));
        $this->editCorrection($id, ['new_check_in' => null, 'new_check_out' => '09:45'])->assertStatus(422)->assertJsonValidationErrors('new_check_out');
    }

    public function test_re5_edit_around_need_reason_and_lead_approval(): void
    {
        $id = $this->correction();
        $this->approval('lead', $id, 'ask-reason', ['comment' => 'ขอรายละเอียด'])->assertOk();
        $this->assertLocked(self::TC, $id);

        // ตอบเหตุผลเพิ่มนับเป็นการแก้ไข แล้วแก้คำขอได้อีกเพราะยังไม่ผ่านขั้นแรก
        $this->at('2027-03-02 13:00:00');
        $this->as('emp')->patchJson(self::TC."/{$id}/reason", ['reason' => 'ประชุมนอกสถานที่'])->assertOk()
            ->assertJsonPath('data.can_edit', true)->assertJsonPath('data.edited_at', $this->iso('2027-03-02 13:00:00'));
        $this->editCorrection($id, ['new_check_in' => '09:15'])->assertOk();
        $this->assertSame(1, TimeCorrection::findOrFail($id)->reason_edit_count);

        $this->approval('lead', $id, 'approve')->assertOk();
        $this->assertLocked(self::TC, $id);
    }

    public function test_re5_reply_to_hr_after_lead_approval_stays_locked(): void
    {
        $id = $this->correction();
        $this->approval('lead', $id, 'approve')->assertOk();
        $this->approval('hr', $id, 'ask-reason', ['comment' => 'ขอรายละเอียด'])->assertOk();
        $this->as('emp')->patchJson(self::TC."/{$id}/reason", ['reason' => 'ประชุมนอกสถานที่'])->assertOk()->assertJsonPath('data.status', 'pending');
        $this->assertLocked(self::TC, $id);
    }

    public function test_re6_locked_after_hr_approval_without_lead_and_after_final_decision(): void
    {
        // ทีมไม่มีหัวหน้า คำขอเริ่มที่ HR
        Team::query()->update(['lead_employee_id' => null]);
        $id = $this->correction();
        $this->approval('hr', $id, 'approve')->assertOk();
        $this->assertNull(TimeCorrection::findOrFail($id)->lead_approved_at);
        $this->assertLocked(self::TC, $id);
        $this->approval('sa', $id, 'approve')->assertOk();
        $this->assertLocked(self::TC, $id);

        $rejected = $this->correction(body: ['work_date' => '2027-02-26']);
        $this->approval('hr', $rejected, 'reject', ['comment' => 'เวลาไม่ตรง'])->assertOk();
        $this->assertLocked(self::TC, $rejected);
    }

    public function test_re7_other_people_cannot_edit_or_open_the_file(): void
    {
        $correction = $this->correction();
        $early = $this->earlyLeave(body: ['evidence' => $this->png()]);

        // ผู้อนุมัติก็เปิดผ่านช่องทางของผู้ยื่นไม่ได้
        foreach (['lead', 'hr', 'sa', 'empB'] as $key) {
            $this->editCorrection($correction, key: $key)->assertNotFound();
            $this->editEarly($early, key: $key)->assertNotFound();
            foreach (Attachment::pluck('id') as $file) {
                $this->as($key)->getJson("/api/v1/me/attachments/{$file}")->assertNotFound();
            }
        }
        foreach (Attachment::pluck('id') as $file) {
            $this->as('emp')->get("/api/v1/me/attachments/{$file}")->assertOk();
        }
        $this->as('emp')->getJson('/api/v1/me/attachments/999999')->assertNotFound();
        $this->assertNull(TimeCorrection::sole()->edited_at);
        $this->assertNull(EarlyLeaveRequest::sole()->edited_at);
    }

    public function test_re8_edit_sends_no_notification_and_writes_no_approval_log(): void
    {
        $correction = $this->correction();
        $early = $this->earlyLeave();
        $this->assertGreaterThan(0, NotificationLog::count());
        NotificationLog::query()->delete();
        Notification::fake();

        $this->editCorrection($correction, ['new_check_in' => '09:00', 'evidence' => $this->png('ใหม่.png')])->assertOk();
        $this->editEarly($early, ['evidence' => $this->png()])->assertOk();

        Notification::assertNothingSent();
        $this->assertSame([0, 0], [NotificationLog::count(), ApprovalLog::count()]);
    }

    public function test_re9_failed_replace_keeps_the_old_request_and_file(): void
    {
        $id = $this->correction();
        $old = Attachment::sole();
        Attachment::creating(fn () => throw new RuntimeException('จำลองฐานข้อมูลล้ม'));

        $this->editCorrection($id, ['new_check_in' => '09:00', 'evidence' => $this->png('ใหม่.png', self::PNG_2)])->assertStatus(500);

        $this->assertSame($old->id, Attachment::sole()->id);
        $this->assertSame([$old->file_url], Storage::disk('local')->allFiles());
        $correction = TimeCorrection::findOrFail($id);
        $this->assertSame(['ลืมบันทึกเวลา', '09:20', null], [$correction->reason, $correction->new_check_in->format('H:i'), $correction->edited_at]);
    }

    // ---------- คำขอออกก่อนเวลา ----------

    public function test_re10_early_leave_image_is_optional_and_can_be_added_or_replaced(): void
    {
        $id = $this->earlyLeave();
        $this->as('emp')->getJson(self::EL)->assertJsonPath('data.0.attachments', []);

        $this->at('2027-03-02 14:00:00');
        $this->editEarly($id, ['work_date' => '2027-03-08', 'evidence' => $this->png('นัดหมอ.png')])->assertOk()
            ->assertJsonPath('data.work_date', '2027-03-05')->assertJsonPath('data.leave_time', '16:00')->assertJsonPath('data.reason', 'เลื่อนเวลานัด')
            ->assertJsonPath('data.edited_at', $this->iso('2027-03-02 14:00:00'))->assertJsonPath('data.attachments.0.name', 'นัดหมอ.png')
            ->assertJsonPath('message', 'แก้ไขคำขอออกก่อนเวลาแล้ว')->assertJsonMissingPath('data.employee');
        $this->assertStringStartsWith("early-leave-evidence/{$id}/", Attachment::sole()->file_url);

        $this->editEarly($id, ['evidence' => $this->png('ใหม่.png', self::PNG_2)])->assertOk()->assertJsonPath('data.attachments.0.id', Attachment::sole()->id);
        $attachment = Attachment::sole();
        $this->assertSame([$attachment->file_url], Storage::disk('local')->allFiles());
        $this->assertStringNotContainsString('PNG', Storage::disk('local')->get($attachment->file_url));
        $this->assertSame(base64_decode(self::PNG_2), $this->as('emp')->get("/api/v1/me/attachments/{$attachment->id}")->assertOk()->getContent());

        // แก้โดยไม่ส่งรูป = คงรูปเดิม · ยื่นพร้อมรูปตั้งแต่แรกได้
        $this->editEarly($id)->assertOk()->assertJsonPath('data.attachments.0.id', $attachment->id);
        $second = $this->earlyLeave(body: ['work_date' => '2027-03-09', 'evidence' => $this->png()]);
        $this->assertSame(1, EarlyLeaveRequest::findOrFail($second)->attachments()->count());
        $this->send('emp', self::EL, ['work_date' => '2027-03-10', 'leave_time' => '15:00', 'reason' => 'x', 'evidence' => UploadedFile::fake()->create('a.pdf', 10, 'application/pdf')])
            ->assertStatus(422)->assertJsonPath('errors.evidence.0', 'รูปหลักฐานต้องเป็นไฟล์ JPG หรือ PNG');
    }

    public function test_re11_early_leave_edit_rules(): void
    {
        $id = $this->earlyLeave();
        $this->editEarly($id, ['reason' => '  '])->assertStatus(422)->assertJsonValidationErrors('reason');
        $this->editEarly($id, ['leave_time' => '18:30'])->assertStatus(422)->assertJsonValidationErrors('leave_time');
        // เวลาเลิกงานอ่านจากตั้งค่าทุกครั้ง
        $this->configure($this->companyA, ['work_end' => '17:30:00']);
        $this->editEarly($id, ['leave_time' => '17:45'])->assertStatus(422)->assertJsonValidationErrors('leave_time');
        // เวลาเดิมไม่ชนกับคำขอของตนเอง
        $this->editEarly($id, ['leave_time' => '15:00'])->assertOk();
        $editedAt = $this->iso('2027-03-02 10:00:00');

        $this->at('2027-03-02 15:00:00');
        $this->as('hr')->getJson('/api/v1/approvals/early-leave')->assertJsonPath('data.0.edited_at', $editedAt);
        $this->as('hr')->postJson("/api/v1/approvals/early-leave/{$id}/approve")->assertOk()
            ->assertJsonPath('data.edited_at', $editedAt)->assertJsonPath('data.can_edit', false)->assertJsonPath('data.attachments', []);
        $this->assertLocked(self::EL, $id);

        $rejected = $this->earlyLeave(body: ['work_date' => '2027-03-09']);
        $this->as('hr')->postJson("/api/v1/approvals/early-leave/{$rejected}/reject", ['comment' => 'งานเร่ง'])->assertOk();
        $this->assertLocked(self::EL, $rejected);
    }

    public function test_re12_only_approvers_of_the_company_open_the_early_leave_image(): void
    {
        $this->earlyLeave(body: ['evidence' => $this->png()]);
        $id = Attachment::sole()->id;
        $url = '/api/v1/approvals/early-leave/attachments/';

        foreach (['sa', 'admin', 'hr'] as $key) {
            $file = $this->as($key)->get($url.$id)->assertOk()->assertHeader('Content-Type', 'image/png');
            $this->assertStringContainsString('no-store', $file->headers->get('Cache-Control'));
            $this->as($key)->getJson('/api/v1/approvals/early-leave')->assertJsonPath('data.0.attachments.0.id', $id);
        }
        $this->as('hrB')->getJson($url.$id)->assertNotFound();
        foreach (['lead', 'emp'] as $key) {
            $this->as($key)->getJson($url.$id)->assertForbidden();
        }
        // ช่องทางอนุมัติอื่นเปิดรูปของคำขอออกก่อนเวลาไม่ได้
        foreach (['attachments', 'time-corrections/attachments', 'intern-leaves/attachments'] as $path) {
            $this->as('sa')->getJson("/api/v1/approvals/{$path}/{$id}")->assertNotFound()->assertJsonPath('code', 'REQUEST_NOT_FOUND');
        }

        // และช่องทางนี้เปิดไฟล์ของคำขอแก้เวลาหรือใบลาไม่ได้
        $correction = Attachment::where('time_correction_id', $this->correction())->sole()->id;
        $type = LeaveType::create(['name' => 'ลากิจ', 'default_days' => 3, 'max_days' => null, 'team_overlap_ok' => true]);
        $leave = LeaveRequest::create(['employee_id' => $this->employeeId('emp'), 'leave_type_id' => $type->id, 'start_date' => '2027-03-03',
            'end_date' => '2027-03-03', 'period' => 'full', 'reason' => 'ธุระ', 'status' => LeaveRequest::PENDING]);
        $leaveFile = $leave->attachments()->create(['file_url' => 'leave-certificates/x.enc', 'original_name' => 'x.pdf', 'uploaded_at' => now()])->id;
        foreach ([$correction, $leaveFile] as $other) {
            $this->as('sa')->getJson($url.$other)->assertNotFound();
        }
    }

    public function test_re13_early_leave_image_is_removed_in_every_delete_path(): void
    {
        $image = fn () => ['evidence' => $this->png()];
        // ผู้ยื่นยกเลิก
        $id = $this->earlyLeave(body: $image());
        $this->as('emp')->deleteJson(self::EL."/{$id}")->assertOk();
        $this->assertSame([], Storage::disk('local')->allFiles());

        // Super admin ล้างข้อมูล · ไฟล์ของคำขอนอกช่วงยังอยู่
        $this->earlyLeave(body: ['work_date' => '2027-03-01'] + $image());
        $kept = $this->earlyLeave(body: $image());
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-01', 'date_to' => '2027-03-01', 'confirm' => true])
            ->assertOk()->assertJsonPath('data.early_leave_requests', 1);
        $this->assertSame([Attachment::where('early_leave_request_id', $kept)->sole()->file_url], Storage::disk('local')->allFiles());

        // ลบพนักงานถาวร
        $employee = $this->users['emp']->employee;
        $this->as('sa')->deleteJson("/api/v1/employees/{$employee->id}", ['confirm_code' => $employee->employee_code, 'reason' => 'ทดสอบ'])->assertOk();
        $this->assertSame([], Storage::disk('local')->allFiles());
        $this->assertSame([0, 0], [Attachment::count(), EarlyLeaveRequest::count()]);
    }

    public function test_re14_refused_duplicate_early_leave_leaves_no_file(): void
    {
        $this->earlyLeave();
        $this->send('emp', self::EL, ['work_date' => '2027-03-05', 'leave_time' => '16:00', 'reason' => 'ซ้ำ', 'evidence' => $this->png()])
            ->assertStatus(409)->assertJsonPath('code', 'EARLY_LEAVE_REQUEST_EXISTS');
        $this->assertSame([[], 0], [Storage::disk('local')->allFiles(), Attachment::count()]);
    }
}
