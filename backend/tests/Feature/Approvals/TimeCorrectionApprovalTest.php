<?php

namespace Tests\Feature\Approvals;

use App\Models\ApprovalLog;
use App\Models\Attachment;
use App\Models\Attendance;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\NotificationLog;
use App\Models\Team;
use App\Models\TimeCorrection;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Feature\Employees\EmployeeTestCase;

/** คำขอแก้เวลาอนุมัติ 3 ขั้น หัวหน้าทีม → HR / Admin → Super admin (ผู้ใช้สั่ง 24 ธ.ค. 2569 · test-plan TF1–TF9) */
class TimeCorrectionApprovalTest extends EmployeeTestCase
{
    private const URL = '/api/v1/approvals/time-corrections';

    private int $team;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->travelTo(Carbon::parse('2027-03-02 10:00:00', 'Asia/Bangkok'));

        $this->team = $this->org[$this->companyA->id]['team'];
        foreach (['emp', 'lead', 'hr', 'admin', 'sa'] as $key) {
            Employment::updateOrCreate(['employee_id' => $this->employeeId($key)], [
                'employee_type' => 'permanent', 'employment_type' => 'monthly', 'manpower_type' => 'new',
                'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00',
            ]);
            EmploymentPeriod::updateOrCreate(['employee_id' => $this->employeeId($key)], ['company_id' => $this->companyA->id, 'start_date' => '2026-01-05']);
        }
        $this->assignOrg('emp', ['team_id' => $this->team]);
        $this->assignOrg('lead', ['team_id' => $this->team]);
        $this->setLead('lead');
    }

    private function setLead(?string $key): void
    {
        Team::whereKey($this->team)->update(['lead_employee_id' => $key !== null ? $this->employeeId($key) : null]);
    }

    private function submit(string $key = 'emp', string $date = '2027-03-01'): int
    {
        return $this->as($key)->postJson('/api/v1/time-corrections', [
            'work_date' => $date, 'new_check_in' => '09:20', 'new_check_out' => '18:40', 'reason' => '[ลืมบันทึกเวลา] ลืม check in',
            'evidence' => UploadedFile::fake()->image('evidence.png'),
        ])->assertCreated()->json('data.id');
    }

    /** Super admin ใช้กล่องรออนุมัติเดิม ผู้อนุมัติขั้น 1 และ 2 ใช้กล่องคำขอแก้เวลา */
    private function act(string $key, int $id, string $action, array $body = []): TestResponse
    {
        $url = $key === 'sa' ? '/api/v1/approvals/time_correction' : self::URL;

        return $this->as($key)->postJson("{$url}/{$id}/{$action}", $body);
    }

    private function step(int $id): ?string
    {
        return TimeCorrection::findOrFail($id)->approval_step;
    }

    /** @return list<string> */
    private function recipients(string $event): array
    {
        $keys = NotificationLog::where('event', $event)->with('user')->get()->map(fn ($l) => explode('@', (string) $l->user?->email)[0])->sort()->values()->all();
        NotificationLog::query()->delete();

        return $keys;
    }

    public function test_tf1_three_steps_and_time_changes_only_at_the_last_one(): void
    {
        $id = $this->submit();
        $this->assertSame('lead', $this->step($id));
        $this->assertSame(['lead'], $this->recipients('pending_approval'));

        $this->act('lead', $id, 'approve')->assertOk()
            ->assertJsonPath('data.status', 'pending')->assertJsonPath('data.approval_step', 'hr')->assertJsonPath('data.can_decide', false);
        $this->assertNull(Attendance::sole()->check_in);
        $this->assertSame(['admin', 'hr'], $this->recipients('pending_approval'));

        $this->act('admin', $id, 'approve', ['comment' => 'ตรวจแล้ว'])->assertOk()
            ->assertJsonPath('data.status', 'pending')->assertJsonPath('data.approval_step', 'sa');
        $this->assertNull(Attendance::sole()->check_in);
        $this->assertSame(0, NotificationLog::where('event', 'request_result')->count());
        $this->assertSame(['sa'], $this->recipients('pending_approval'));

        $this->act('sa', $id, 'approve')->assertOk()->assertJsonPath('data.status', 'approved')->assertJsonCount(3, 'data.history');
        $this->assertSame(['09:20', '18:40', 'on_time'], [Attendance::sole()->check_in->format('H:i'), Attendance::sole()->check_out->format('H:i'), Attendance::sole()->status]);
        $this->assertSame(['emp'], $this->recipients('request_result'));

        $correction = TimeCorrection::findOrFail($id);
        $this->assertSame(
            [$this->users['lead']->id, $this->users['admin']->id, $this->users['sa']->id],
            [$correction->lead_approver_id, $correction->hr_approver_id, $correction->approver_id],
        );
        $this->assertSame(3, ApprovalLog::for('time_correction', $id)->where('action', 'approve')->count());
    }

    public function test_tf2_only_the_current_step_can_decide(): void
    {
        $id = $this->submit();
        foreach (['approve' => [], 'reject' => ['comment' => 'x'], 'ask-reason' => ['comment' => 'x']] as $action => $body) {
            foreach (['hr', 'admin', 'sa'] as $key) {
                $this->act($key, $id, $action, $body)->assertForbidden()->assertJsonPath('code', 'NOT_CURRENT_APPROVER');
            }
            $this->act('hrB', $id, $action, $body)->assertNotFound();
            $this->act('emp', $id, $action, $body)->assertForbidden();
        }

        $this->act('lead', $id, 'approve')->assertOk();
        foreach (['lead', 'sa'] as $key) {
            $this->act($key, $id, 'approve')->assertForbidden()->assertJsonPath('code', 'NOT_CURRENT_APPROVER');
        }
        $this->act('hr', $id, 'approve')->assertOk();
        $this->act('hr', $id, 'approve')->assertForbidden();
        // กล่องรออนุมัติเดิมยังเปิดให้เฉพาะ Super admin
        $this->as('hr')->postJson("/api/v1/approvals/time_correction/{$id}/approve")->assertForbidden();
        $this->assertNull(Attendance::sole()->check_in);
    }

    public function test_tf3_steps_without_an_approver_are_skipped(): void
    {
        // หัวหน้าทีมยื่นเอง → เริ่มที่ HR · HR ยื่น → เริ่มที่ Super admin
        $this->assertSame('hr', $this->step($this->submit('lead')));
        $this->assertSame('sa', $this->step($this->submit('hr')));
        // ทีมไม่มีหัวหน้า → เริ่มที่ HR
        $this->setLead(null);
        $this->assertSame('hr', $this->step($this->submit('emp')));
        // บริษัทไม่มีบัญชี HR และ Admin ที่ใช้งานได้ → หัวหน้าทีมอนุมัติแล้วส่งถึง Super admin
        $this->setLead('lead');
        $id = $this->submit('emp', '2027-02-26');
        foreach (['hr', 'admin'] as $key) {
            $this->users[$key]->update(['is_active' => false]);
        }
        $this->act('lead', $id, 'approve')->assertOk()->assertJsonPath('data.approval_step', 'sa');
        $this->act('sa', $id, 'approve')->assertOk()->assertJsonPath('data.status', 'approved');
    }

    public function test_tf3_team_lead_may_have_any_role(): void
    {
        $this->setLead('hr');
        $id = $this->submit();
        $this->act('admin', $id, 'approve')->assertForbidden();
        $this->act('hr', $id, 'approve')->assertOk()->assertJsonPath('data.approval_step', 'hr');

        // Super admin เป็นหัวหน้าทีม อนุมัติขั้น 1 ได้ แล้วต้องผ่าน HR ก่อนกลับมาขั้น 3
        $this->setLead('sa');
        $id = $this->submit('emp', '2027-02-26');
        $this->act('sa', $id, 'approve')->assertOk()->assertJsonPath('data.status', 'pending')->assertJsonPath('data.approval_step', 'hr');
        $this->act('sa', $id, 'approve')->assertForbidden();
    }

    public function test_tf4_each_step_can_reject_and_the_request_ends(): void
    {
        foreach (['lead' => [], 'hr' => ['lead'], 'sa' => ['lead', 'hr']] as $rejecter => $before) {
            $id = $this->submit();
            foreach ($before as $key) {
                $this->act($key, $id, 'approve')->assertOk();
            }
            $this->act($rejecter, $id, 'reject')->assertStatus(422)->assertJsonValidationErrors('comment');
            $this->act($rejecter, $id, 'reject', ['comment' => 'หลักฐานไม่ชัด'])->assertOk()->assertJsonPath('data.status', 'rejected');
            $this->as('emp')->getJson('/api/v1/time-corrections')->assertJsonPath('data.0.approver_comment', 'หลักฐานไม่ชัด');
            $this->act('sa', $id, 'approve')->assertStatus(409)->assertJsonPath('code', 'REQUEST_ALREADY_DECIDED');
        }
        $this->assertNull(Attendance::sole()->check_in);
    }

    public function test_tf5_ask_reason_returns_to_the_same_step_once(): void
    {
        $id = $this->submit();
        $url = "/api/v1/time-corrections/{$id}/reason";
        $this->as('emp')->patchJson($url, ['reason' => 'x'])->assertStatus(409)->assertJsonPath('code', 'CORRECTION_NOT_EDITABLE');
        $this->act('lead', $id, 'approve')->assertOk();

        $this->act('hr', $id, 'ask-reason', ['comment' => 'ขอรายละเอียด'])->assertOk()->assertJsonPath('data.status', 'need_reason');
        $this->act('hr', $id, 'approve')->assertStatus(409);
        // ระหว่างรอชี้แจงยังถือว่าค้าง: ยื่นซ้ำวันเดิมไม่ได้ และรายงานเดือนนั้นยังออกไม่ได้
        $this->as('emp')->postJson('/api/v1/time-corrections', ['work_date' => '2027-03-01', 'new_check_in' => '09:10', 'reason' => 'ซ้ำ',
            'evidence' => UploadedFile::fake()->image('b.png')])->assertStatus(409)->assertJsonPath('code', 'CORRECTION_PENDING');
        $this->as('sa')->getJson('/api/v1/approvals')->assertJsonPath('meta.gate.time_correction', 1);
        $this->as('emp')->getJson('/api/v1/dashboard/personal')->assertJsonPath('data.pending_actions.0.type', 'time_correction_need_reason');

        $this->as('lead')->patchJson($url, ['reason' => 'x'])->assertNotFound();
        $this->as('emp')->patchJson($url, ['reason' => ''])->assertStatus(422);
        $this->as('emp')->patchJson($url, ['reason' => '[ลืมบันทึกเวลา] ประชุมเช้า'])->assertOk()
            ->assertJsonPath('data.status', 'pending')->assertJsonPath('data.approval_step', 'hr')->assertJsonPath('data.reason', '[ลืมบันทึกเวลา] ประชุมเช้า');

        // แก้เหตุผลได้ 1 ครั้งต่อคำขอ นับรวมทุกขั้น
        $this->act('hr', $id, 'approve')->assertOk();
        $this->act('sa', $id, 'ask-reason', ['comment' => 'ขออีก'])->assertStatus(409)->assertJsonPath('code', 'REASON_EDIT_LIMIT_REACHED');
        $this->act('sa', $id, 'approve')->assertOk();
    }

    public function test_tf6_requests_from_before_the_steps_existed_follow_the_same_order(): void
    {
        $id = $this->submit();
        TimeCorrection::whereKey($id)->update(['approval_step' => null]);

        $this->act('sa', $id, 'approve')->assertForbidden()->assertJsonPath('code', 'NOT_CURRENT_APPROVER');
        $this->act('hr', $id, 'approve')->assertForbidden();
        $this->as('lead')->getJson(self::URL)->assertJsonPath('meta.awaiting_me_count', 1)->assertJsonPath('data.0.approval_step', 'lead');
        $this->act('lead', $id, 'approve')->assertOk()->assertJsonPath('data.approval_step', 'hr');
        $this->act('hr', $id, 'approve')->assertOk()->assertJsonPath('data.approval_step', 'sa');
        $this->act('sa', $id, 'approve')->assertOk()->assertJsonPath('data.status', 'approved');

        // HR อนุมัติไปแล้วก่อนมีขั้นอนุมัติ: ไปต่อที่ Super admin ไม่ย้อนกลับไปขั้น 1
        $approvedByHr = $this->submit('emp', '2027-02-26');
        TimeCorrection::whereKey($approvedByHr)->update(['approval_step' => null, 'hr_approver_id' => $this->users['hr']->id, 'hr_approved_at' => now()]);
        $this->act('lead', $approvedByHr, 'approve')->assertForbidden();
        $this->act('hr', $approvedByHr, 'approve')->assertForbidden();
        $this->act('sa', $approvedByHr, 'approve')->assertOk()->assertJsonPath('data.status', 'approved');
    }

    public function test_tf7_requester_can_withdraw_only_before_the_first_decision(): void
    {
        $id = $this->submit();
        $this->as('emp')->getJson('/api/v1/time-corrections')->assertJsonPath('data.0.can_cancel', true);
        $this->act('lead', $id, 'approve')->assertOk();

        $this->as('emp')->getJson('/api/v1/time-corrections')->assertJsonPath('data.0.can_cancel', false)->assertJsonPath('data.0.approval_step', 'hr');
        $this->as('emp')->deleteJson("/api/v1/time-corrections/{$id}")->assertStatus(409)->assertJsonPath('code', 'CORRECTION_ALREADY_DECIDED');
        $this->assertSame(1, TimeCorrection::count());
    }

    public function test_tf8_each_approver_sees_and_counts_only_own_scope(): void
    {
        $atLead = $this->submit();
        $atHr = $this->submit('emp', '2027-02-26');
        $this->act('lead', $atHr, 'approve')->assertOk();
        $evidence = Attachment::where('time_correction_id', $atLead)->sole()->id;

        $awaiting = fn (string $key) => collect($this->as($key)->getJson('/api/v1/dashboard/personal')->json('data.awaiting_approvals'))->pluck('count', 'type')->all();
        foreach (['lead' => $atLead, 'hr' => $atHr, 'admin' => $atHr] as $key => $mine) {
            $this->as($key)->getJson(self::URL)->assertOk()
                ->assertJsonPath('meta.awaiting_me_count', 1)->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $mine);
            $this->as($key)->getJson(self::URL.'?status=all')->assertJsonCount(2, 'data');
            $this->assertSame(['time_correction' => 1], $awaiting($key), $key);
        }
        $this->assertSame(['time_correction' => 2], $awaiting('sa'));
        $this->as('hrB')->getJson(self::URL.'?status=all')->assertOk()->assertJsonCount(0, 'data');
        $this->as('emp')->getJson(self::URL)->assertForbidden();
        $this->as('lead')->get(self::URL."/attachments/{$evidence}")->assertOk();

        // Lead ที่เพียงสังกัดทีมนั้นแต่ไม่ได้เป็นหัวหน้า ไม่เห็นคำขอและรูปหลักฐาน
        $this->setLead('hr');
        $this->as('lead')->getJson(self::URL.'?status=all')->assertOk()->assertJsonCount(0, 'data')->assertJsonPath('meta.awaiting_me_count', 0);
        $this->as('lead')->getJson(self::URL."/{$atLead}")->assertNotFound();
        $this->as('lead')->getJson(self::URL."/attachments/{$evidence}")->assertNotFound();
        $this->assertSame([], $awaiting('lead'));
    }

    public function test_tf9_step_is_rechecked_while_waiting(): void
    {
        // หัวหน้าถูกปลดระหว่างรอ: คำขอไม่ค้าง ไปที่ HR
        $id = $this->submit();
        $this->setLead(null);
        $this->act('hr', $id, 'approve')->assertOk()->assertJsonPath('data.approval_step', 'sa');
        $this->assertNull(TimeCorrection::find($id)->lead_approver_id);

        // ผู้อนุมัติตัดสินคำขอของตนเองไม่ได้
        $own = $this->submit('hr');
        $this->act('hr', $own, 'approve')->assertForbidden()->assertJsonPath('code', 'CANNOT_DECIDE_SELF');
    }
}
