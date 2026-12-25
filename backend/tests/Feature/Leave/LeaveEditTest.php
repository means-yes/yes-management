<?php

namespace Tests\Feature\Leave;

use App\Models\ApprovalLog;
use App\Models\Attachment;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\NotificationLog;
use App\Models\Role;
use App\Models\Team;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Feature\Employees\EmployeeTestCase;

/**
 * Feature 5 · ผู้ยื่นแก้เหตุผลและไฟล์ของใบลา และแนบไฟล์ย้อนหลังก่อนอนุมัติขั้นแรก (ผู้ใช้สั่ง 25 ธ.ค. 2569 · test-plan LE1–LE8)
 * intern อยู่ทีมที่ lead เป็นหัวหน้า ใบลาจึงอนุมัติ 2 ขั้น · ใบลาของ emp Super admin อนุมัติขั้นเดียว
 */
class LeaveEditTest extends EmployeeTestCase
{
    /** @var array<string, int> */
    private array $types = [];

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        foreach ([
            ['name' => 'ลากิจ', 'default_days' => 3, 'max_days' => null, 'team_overlap_ok' => true],
            ['name' => 'ลาป่วย', 'default_days' => 30, 'max_days' => 30, 'team_overlap_ok' => true, 'cert_required_days' => 3],
            // ชื่อไม่มีคำว่าป่วยแต่กำหนดให้แนบใบรับรอง จึงใช้กติกาเดียวกับลาป่วย
            ['name' => 'ลาผ่าตัด', 'default_days' => 30, 'max_days' => 30, 'team_overlap_ok' => true, 'cert_required_days' => 5],
            ['name' => 'ลาไม่รับค่าจ้าง', 'default_days' => 0, 'max_days' => null, 'team_overlap_ok' => true, 'intern_only' => true],
        ] as $type) {
            $this->types[$type['name']] = LeaveType::create($type)->id;
        }
        $this->at('2027-03-01 10:00:00');

        $this->users['intern'] = User::factory()->withRole(Role::INTERN)->forCompany($this->companyA)->create(['email' => 'intern@example.com']);
        $team = $this->org[$this->companyA->id]['team'];
        foreach (['emp' => 'permanent', 'lead' => 'permanent', 'intern' => Employment::INTERN] as $key => $type) {
            Employment::updateOrCreate(['employee_id' => $this->employeeId($key)], [
                'employee_type' => $type, 'employment_type' => $type === Employment::INTERN ? 'unpaid' : 'monthly', 'manpower_type' => 'new',
                'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00',
            ]);
            EmploymentPeriod::updateOrCreate(['employee_id' => $this->employeeId($key)], ['company_id' => $this->companyA->id, 'start_date' => '2026-01-05']);
            $this->assignOrg($key, ['team_id' => $team]);
        }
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

    private function pdf(string $name = 'ไฟล์.pdf', string $content = '%PDF-1.4 test'): UploadedFile
    {
        return UploadedFile::fake()->createWithContent($name, $content);
    }

    private function send(string $key, string $url, array $body): TestResponse
    {
        return $this->as($key)->post("/api/v1/leaves{$url}", $body, ['Accept' => 'application/json']);
    }

    private function leave(string $type = 'ลากิจ', array $body = [], string $key = 'emp'): int
    {
        return $this->send($key, '', $body + ['leave_type_id' => $this->types[$type], 'period' => 'full', 'start_date' => '2027-03-02', 'reason' => 'ธุระส่วนตัว'])
            ->assertCreated()->assertJsonPath('data.can_edit', true)->assertJsonPath('data.edited_at', null)->json('data.id');
    }

    private function edit(int $id, array $body = [], string $key = 'emp'): TestResponse
    {
        return $this->send($key, "/{$id}/edit", $body + ['reason' => 'แก้ไขเหตุผล']);
    }

    private function attach(int $id, string $key = 'emp', ?UploadedFile $file = null): TestResponse
    {
        return $this->send($key, "/{$id}/attachments", ['medical_cert' => $file ?? $this->pdf()]);
    }

    private function row(int $id, string $key = 'emp'): array
    {
        return collect($this->as($key)->getJson('/api/v1/me/leaves')->assertOk()->json('data'))->firstWhere('id', $id);
    }

    private function assertNotEditable(int $id, string $key = 'emp'): void
    {
        $this->assertFalse($this->row($id, $key)['can_edit']);
        $files = Storage::disk('local')->allFiles();
        $this->edit($id, ['medical_cert' => $this->pdf()], $key)->assertStatus(409)->assertJsonPath('code', 'REQUEST_NOT_EDITABLE');
        $this->assertSame($files, Storage::disk('local')->allFiles());
    }

    public function test_le1_requester_edits_only_reason_and_file_while_pending(): void
    {
        $id = $this->leave();
        $this->as('sa')->getJson("/api/v1/approvals/leave/{$id}")->assertJsonPath('data.edited_at', null);

        $this->at('2027-03-01 11:30:00');
        // ประเภทและวันลาที่ส่งมาไม่มีผล
        $this->edit($id, ['reason' => ' พาบุตรไปฉีดวัคซีน ', 'leave_type_id' => $this->types['ลาป่วย'], 'start_date' => '2027-03-09', 'end_date' => '2027-03-10', 'period' => 'am'])
            ->assertOk()->assertJsonPath('message', 'แก้ไขใบลาเรียบร้อยแล้ว')
            ->assertJsonPath('data.reason', 'พาบุตรไปฉีดวัคซีน')->assertJsonPath('data.leave_type_name', 'ลากิจ')
            ->assertJsonPath('data.start_date', '2027-03-02')->assertJsonPath('data.end_date', '2027-03-02')->assertJsonPath('data.period', 'full')
            ->assertJsonPath('data.status', 'pending')->assertJsonPath('data.edit_count', 0)
            ->assertJsonPath('data.edited_at', $this->iso('2027-03-01 11:30:00'))->assertJsonPath('data.attachments', []);

        $this->edit($id, ['medical_cert' => $this->pdf('บัตรนัด.pdf')])->assertOk()
            ->assertJsonPath('data.attachments', [['id' => Attachment::sole()->id, 'name' => 'บัตรนัด.pdf']])
            ->assertJsonPath('data.has_attachment', true)->assertJsonPath('data.medical_cert_name', 'บัตรนัด.pdf')
            ->assertJsonPath('data.can_edit', true)->assertJsonPath('data.can_attach', false);

        // ผู้อนุมัติเห็นเวลาที่แก้ และการอนุมัติไม่เปลี่ยนค่านี้
        $this->as('sa')->getJson('/api/v1/approvals?type=leave')->assertJsonPath('data.0.edited_at', $this->iso('2027-03-01 11:30:00'));
        $this->at('2027-03-01 15:00:00');
        $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/approve")->assertOk()->assertJsonPath('data.edited_at', $this->iso('2027-03-01 11:30:00'));
        $this->assertNotEditable($id);
    }

    public function test_le2_replacing_file_leaves_one_file_and_required_certificate_stays(): void
    {
        $id = $this->leave('ลาป่วย', ['end_date' => '2027-03-04', 'medical_cert' => $this->pdf('เดิม.pdf', '%PDF-1.4 old')]);
        // แก้เฉพาะเหตุผล ใบรับรองที่บังคับแนบยังอยู่
        $this->edit($id)->assertOk()->assertJsonPath('data.medical_cert_name', 'เดิม.pdf');

        $this->edit($id, ['medical_cert' => $this->pdf('ใหม่.pdf', '%PDF-1.4 new')])->assertOk()->assertJsonCount(1, 'data.attachments');
        $attachment = Attachment::sole();
        $this->assertSame([$attachment->file_url], Storage::disk('local')->allFiles());
        $this->assertStringNotContainsString('%PDF', Storage::disk('local')->get($attachment->file_url));
        $file = $this->as('emp')->get("/api/v1/me/attachments/{$attachment->id}")->assertOk()->assertHeader('Content-Type', 'application/pdf');
        $this->assertSame('%PDF-1.4 new', $file->getContent());
        $this->assertStringContainsString('no-store', $file->headers->get('Cache-Control'));
        $this->assertSame('%PDF-1.4 new', $this->as('sa')->get("/api/v1/approvals/attachments/{$attachment->id}")->assertOk()->getContent());
    }

    public function test_le3_edit_after_need_reason_reply_but_not_while_waiting_or_decided(): void
    {
        $id = $this->leave();
        $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/ask-reason", ['comment' => 'ขอรายละเอียด'])->assertOk();
        $this->assertNotEditable($id);

        $this->at('2027-03-01 13:00:00');
        $this->as('emp')->patchJson("/api/v1/leaves/{$id}/reason", ['reason' => 'พาบุตรไปโรงพยาบาล'])->assertOk()
            ->assertJsonPath('data.can_edit', true)->assertJsonPath('data.edited_at', $this->iso('2027-03-01 13:00:00'));
        $this->edit($id)->assertOk()->assertJsonPath('data.edit_count', 1);

        $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/reject", ['comment' => 'งานเร่ง'])->assertOk();
        $this->assertNotEditable($id);

        $cancelled = $this->leave(body: ['start_date' => '2027-03-04']);
        $this->as('emp')->postJson("/api/v1/leaves/{$cancelled}/cancel")->assertOk();
        $this->assertNotEditable($cancelled);
    }

    public function test_le4_intern_leave_is_locked_after_lead_approval(): void
    {
        $id = $this->leave('ลาไม่รับค่าจ้าง', key: 'intern');
        $this->edit($id, key: 'intern')->assertOk();
        $this->as('lead')->getJson('/api/v1/approvals/intern-leaves')->assertJsonPath('data.0.edited_at', $this->iso('2027-03-01 10:00:00'));
        $this->assertTrue($this->row($id, 'intern')['can_attach']);

        // ผ่านขั้น Lead แล้วสถานะยังเป็น pending แต่แก้และแนบไฟล์ไม่ได้
        $this->as('lead')->postJson("/api/v1/approvals/intern-leaves/{$id}/approve")->assertOk()->assertJsonPath('data.status', 'pending');
        $this->assertNotEditable($id, 'intern');
        $this->assertFalse($this->row($id, 'intern')['can_attach']);
        $this->attach($id, 'intern')->assertStatus(409)->assertJsonPath('code', 'LEAVE_CANNOT_ATTACH');
        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    public function test_le5_input_and_owner_are_checked(): void
    {
        $personal = $this->leave();
        $sick = $this->leave('ลาป่วย', ['start_date' => '2027-03-03']);
        $exe = fn () => UploadedFile::fake()->create('a.exe', 10, 'application/x-msdownload');

        foreach ([[], ['reason' => '   ']] as $body) {
            $this->send('emp', "/{$personal}/edit", $body)->assertStatus(422)->assertJsonPath('errors.reason.0', 'กรุณาระบุเหตุผลการลา');
        }
        // ข้อความเรียกไฟล์ตามประเภทลา
        $this->edit($personal, ['medical_cert' => $exe()])->assertStatus(422)->assertJsonPath('errors.medical_cert.0', 'ไฟล์แนบต้องเป็นไฟล์ PDF, JPG หรือ PNG');
        $this->attach($personal, file: $exe())->assertStatus(422)->assertJsonPath('errors.medical_cert.0', 'ไฟล์แนบต้องเป็นไฟล์ PDF, JPG หรือ PNG');
        $this->edit($sick, ['medical_cert' => $exe()])->assertStatus(422)->assertJsonPath('errors.medical_cert.0', 'ไฟล์ใบรับรองแพทย์ต้องเป็นไฟล์ PDF, JPG หรือ PNG');
        $this->assertSame(0, LeaveRequest::whereNotNull('edited_at')->count());

        $this->attach($sick)->assertOk();
        foreach (['lead', 'sa', 'empB'] as $key) {
            $this->edit($sick, key: $key)->assertNotFound()->assertJsonPath('code', 'LEAVE_NOT_FOUND');
            $this->as($key)->getJson('/api/v1/me/attachments/'.Attachment::sole()->id)->assertNotFound();
        }
    }

    public function test_le6_any_leave_type_can_attach_before_the_first_approval(): void
    {
        $id = $this->leave();
        $this->assertTrue($this->row($id)['can_attach']);
        $this->at('2027-03-01 12:00:00');
        $this->attach($id)->assertOk()->assertJsonPath('message', 'แนบไฟล์เรียบร้อยแล้ว')
            ->assertJsonPath('data.can_attach', false)->assertJsonPath('data.edited_at', $this->iso('2027-03-01 12:00:00'));
        // มีไฟล์แล้วแนบซ้ำไม่ได้ (เปลี่ยนไฟล์ผ่านการแก้ไข)
        $this->attach($id)->assertStatus(409)->assertJsonPath('code', 'LEAVE_CANNOT_ATTACH');
        $this->assertCount(1, Storage::disk('local')->allFiles());

        // รอชี้แจงเหตุผลและยังไม่ผ่านขั้นแรก แนบได้
        $asked = $this->leave(body: ['start_date' => '2027-03-04']);
        $this->as('sa')->postJson("/api/v1/approvals/leave/{$asked}/ask-reason", ['comment' => 'ขอเอกสาร'])->assertOk();
        $this->assertTrue($this->row($asked)['can_attach']);
        $this->attach($asked)->assertOk()->assertJsonPath('data.status', 'need_reason');
    }

    public function test_le7_after_approval_only_certificate_types_can_attach(): void
    {
        foreach (['ลากิจ' => ['2027-03-02', false], 'ลาป่วย' => ['2027-03-03', true], 'ลาผ่าตัด' => ['2027-03-04', true]] as $type => [$date, $allowed]) {
            $id = $this->leave($type, ['start_date' => $date]);
            $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/approve")->assertOk();
            $this->assertSame($allowed, $this->row($id)['can_attach'], $type);

            $response = $this->attach($id);
            if ($allowed) {
                $response->assertOk()->assertJsonPath('message', 'แนบใบรับรองแพทย์เรียบร้อยแล้ว')->assertJsonPath('data.status', 'approved');
            } else {
                $response->assertStatus(409)->assertJsonPath('code', 'LEAVE_CANNOT_ATTACH');
                $this->assertStringNotContainsString('ใบรับรองแพทย์', $response->json('message'));
                $this->assertSame([], Storage::disk('local')->allFiles());
            }
        }
    }

    public function test_le8_edit_and_late_attachment_send_no_notification(): void
    {
        $edited = $this->leave();
        $attached = $this->leave(body: ['start_date' => '2027-03-04']);
        $this->assertGreaterThan(0, NotificationLog::count());
        NotificationLog::query()->delete();
        Notification::fake();

        $this->edit($edited, ['medical_cert' => $this->pdf()])->assertOk();
        $this->attach($attached)->assertOk();

        Notification::assertNothingSent();
        $this->assertSame([0, 0], [NotificationLog::count(), ApprovalLog::count()]);
    }
}
