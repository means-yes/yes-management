<?php

namespace Tests\Feature\Notifications;

use App\Models\ApprovalFlow;
use App\Models\ApprovalLog;
use App\Models\Attendance;
use App\Models\AuditLog;
use App\Models\Company;
use App\Models\EarlyLeaveRequest;
use App\Models\EmployeeOrg;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\NotificationChannel;
use App\Models\NotificationLog;
use App\Models\NotificationSetting;
use App\Models\Role;
use App\Models\Team;
use App\Models\User;
use App\Notifications\ResignationRequestedNotification;
use App\Notifications\SystemNotification;
use App\Support\Notifications\NotificationMessage;
use App\Support\Notifications\Notifier;
use App\Support\Notifications\RequestAlerts;
use App\Support\Notifications\ScheduledAlerts;
use App\Support\Notifications\SlackChannel;
use App\Support\Notifications\SlackException;
use App\Support\Probation\ProbationAlerts;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Tests\Feature\Employees\EmployeeTestCase;

/** Feature 11 · การแจ้งเตือน (ADR-0008 · test-plan NT1–NT20) */
class NotificationTest extends EmployeeTestCase
{
    private const TOKEN = 'xoxb-test-000-abc';

    private function at(string $datetime): void
    {
        $this->travelTo(Carbon::parse($datetime, 'Asia/Bangkok'));
    }

    private function rule(string $event, array $values, ?Company $company = null): void
    {
        NotificationSetting::rule(($company ?? $this->companyA)->id, $event)->update($values);
    }

    private function slack(string $target = NotificationChannel::GROUP, bool $enabled = true): NotificationChannel
    {
        return NotificationChannel::create(['company_id' => $this->companyA->id, 'channel' => 'slack', 'enabled' => $enabled,
            'target' => $target, 'access_token' => self::TOKEN, 'destination_id' => 'C0123456789']);
    }

    private function leaveOf(string $key, array $values = []): LeaveRequest
    {
        $type = LeaveType::firstOrCreate(['name' => 'ลาป่วย'], ['default_days' => 30, 'team_overlap_ok' => true]);

        return LeaveRequest::create($values + ['employee_id' => $this->employeeId($key), 'leave_type_id' => $type->id, 'start_date' => '2027-03-02',
            'end_date' => '2027-03-02', 'period' => 'full', 'days' => 1, 'paid_days' => 1, 'unpaid_days' => 0, 'reason' => 'เหตุผลลับ', 'status' => 'pending']);
    }

    private function message(?string $dedupe = null): NotificationMessage
    {
        return new NotificationMessage('หัวข้อ', 'สรุป <a> & b', ['รายละเอียดลับ'], 'เปิด', '/x', dedupeKey: $dedupe);
    }

    /** @return list<string> */
    private function recipients(string $event): array
    {
        return NotificationLog::where('event', $event)->with('user')->get()->map(fn ($l) => explode('@', (string) $l->user?->email)[0])->sort()->values()->all();
    }

    // ---------- NT1 สิทธิ์และขอบเขตบริษัท ----------

    public function test_nt1_access_by_role_and_company(): void
    {
        $a = $this->companyA->id;
        $b = $this->companyB->id;
        foreach (['lead', 'emp'] as $key) {
            $this->as($key)->getJson('/api/v1/notifications')->assertForbidden();
            $this->as($key)->getJson("/api/v1/notification-settings/{$a}")->assertForbidden();
        }
        foreach (['hr', 'admin'] as $key) {
            $this->as($key)->getJson("/api/v1/notification-settings/{$a}")->assertOk()->assertJsonCount(8, 'data.rules');
            $this->as($key)->getJson("/api/v1/notification-settings/{$b}")->assertNotFound();
            $this->as($key)->getJson("/api/v1/notifications?company_id={$b}")->assertNotFound();
            $this->as($key)->putJson("/api/v1/notification-settings/{$b}/birthday", ['enabled' => false, 'channels' => ['email'], 'recipient_roles' => ['HR'], 'lead_time' => 1])->assertNotFound();
            $this->as($key)->putJson("/api/v1/notification-channels/{$a}/slack", ['enabled' => false, 'target' => 'group'])->assertForbidden();
            $this->as($key)->postJson("/api/v1/notification-channels/{$a}/slack/test")->assertForbidden();
        }
        $this->as('sa')->getJson("/api/v1/notification-settings/{$b}")->assertOk();

        Notifier::send(NotificationSetting::BIRTHDAY, $a, [$this->users['hr']], $this->message());
        Notifier::send(NotificationSetting::BIRTHDAY, $b, [$this->users['hrB']], $this->message());
        $this->as('hr')->getJson('/api/v1/notifications')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.recipient.email', 'hr@example.com');
        $this->as('sa')->getJson('/api/v1/notifications')->assertJsonCount(2, 'data');
        $this->as('sa')->getJson('/api/v1/notifications?search=hrB')->assertJsonCount(1, 'data');
    }

    // ---------- NT2 แก้กติกา ----------

    public function test_nt2_rule_update_and_validation(): void
    {
        $url = "/api/v1/notification-settings/{$this->companyA->id}";
        $valid = ['enabled' => true, 'channels' => ['email', 'slack'], 'recipient_roles' => ['HR'], 'lead_time' => 5];
        $this->as('hr')->putJson("{$url}/birthday", $valid)->assertOk();
        $rule = NotificationSetting::rule($this->companyA->id, 'birthday');
        $this->assertSame([5, ['HR'], ['email', 'slack']], [$rule->lead_time, $rule->recipient_roles, $rule->channels]);
        $this->assertSame(2, NotificationSetting::rule($this->companyB->id, 'birthday')->lead_time);
        $this->assertSame(1, AuditLog::where('target_table', 'NOTIFICATION_SETTING')->count());

        $this->putJson("{$url}/birthday", ['channels' => []] + $valid)->assertStatus(422)->assertJsonValidationErrors('channels');
        $this->putJson("{$url}/birthday", ['channels' => ['line']] + $valid)->assertStatus(422);
        $this->putJson("{$url}/birthday", ['recipient_roles' => ['EMP']] + $valid)->assertStatus(422);
        // เวลาล่วงหน้าของเรื่องอื่นอยู่ในตั้งค่าระบบ แก้ที่นี่ไม่ได้
        $this->putJson("{$url}/probation_due", $valid)->assertStatus(422)->assertJsonValidationErrors('lead_time');
        $this->putJson("{$url}/unknown", $valid)->assertNotFound();
        $lead = collect($this->getJson($url)->json('data.rules'))->keyBy('event');
        $this->assertSame(['value' => 10, 'unit' => 'minutes', 'editable' => false], $lead['check_in_reminder']['lead']);
        $this->assertTrue($lead['birthday']['lead']['editable']);
        $this->assertNull($lead['pending_approval']['lead']);
    }

    // ---------- NT3 token Slack ไม่ถูกส่งกลับหรือบันทึกใน Audit Log ----------

    public function test_nt3_slack_token_is_never_exposed(): void
    {
        $url = "/api/v1/notification-channels/{$this->companyA->id}/slack";
        $this->as('sa')->putJson($url, ['enabled' => true, 'target' => 'group'])->assertStatus(422)->assertJsonValidationErrors(['access_token', 'destination_id']);
        $this->putJson($url, ['enabled' => false, 'target' => 'group', 'access_token' => 'abc'])->assertStatus(422)->assertJsonValidationErrors('access_token');

        $body = ['enabled' => true, 'target' => 'group', 'destination_id' => 'C0123456789'];
        $response = $this->putJson($url, $body + ['access_token' => self::TOKEN])->assertOk()->assertJsonPath('data.slack.has_token', true);
        $this->assertStringNotContainsString(self::TOKEN, $response->getContent());
        $this->assertStringNotContainsString(self::TOKEN, (string) DB::table('notification_channels')->value('access_token'));
        $this->assertStringNotContainsString(self::TOKEN, AuditLog::where('target_table', 'NOTIFICATION_CHANNEL')->get()->toJson());

        // เว้นว่าง = คงค่าเดิม · ลบได้เมื่อปิดใช้งาน
        $this->putJson($url, $body)->assertOk();
        $this->assertSame(self::TOKEN, NotificationChannel::slackFor($this->companyA->id)->access_token);
        $this->putJson($url, ['remove_token' => true] + $body)->assertStatus(422);
        $this->putJson($url, ['enabled' => false, 'remove_token' => true] + $body)->assertOk()->assertJsonPath('data.slack.has_token', false);
    }

    // ---------- NT4 คำขอใหม่ถึงผู้ที่อนุมัติได้จริง ----------

    public function test_nt4_new_request_goes_to_real_approvers_only(): void
    {
        RequestAlerts::submitted(ApprovalLog::TYPE_LEAVE, $this->leaveOf('emp')->id);
        $this->assertSame(['sa'], $this->recipients('pending_approval'));

        NotificationLog::query()->delete();
        $early = fn (string $key) => EarlyLeaveRequest::create(['employee_id' => $this->employeeId($key), 'work_date' => '2027-03-02', 'leave_time' => '16:00:00', 'reason' => 'x', 'status' => 'pending'])->id;
        RequestAlerts::submitted(ApprovalLog::TYPE_EARLY_LEAVE, $early('emp'));
        $this->assertSame(['admin', 'hr', 'sa'], $this->recipients('pending_approval'));

        // คำขอของ HR: Admin และ HR ตัดสินไม่ได้
        NotificationLog::query()->delete();
        RequestAlerts::submitted(ApprovalLog::TYPE_EARLY_LEAVE, $early('hr'));
        $this->assertSame(['sa'], $this->recipients('pending_approval'));

        // กติกาลดผู้รับได้ · ปิดแล้วไม่ส่ง
        NotificationLog::query()->delete();
        $this->rule('pending_approval', ['recipient_roles' => ['HR']]);
        RequestAlerts::submitted(ApprovalLog::TYPE_EARLY_LEAVE, $early('lead'));
        $this->assertSame(['hr'], $this->recipients('pending_approval'));
        $this->rule('pending_approval', ['enabled' => false]);
        RequestAlerts::submitted(ApprovalLog::TYPE_EARLY_LEAVE, $early('emp'));
        $this->assertSame(1, NotificationLog::count());
    }

    // ---------- NT5 ใบลา Intern 2 ขั้น ----------

    public function test_nt5_intern_leave_notifies_lead_then_hr_then_intern(): void
    {
        $team = $this->org[$this->companyA->id]['team'];
        $this->users['intern'] = User::factory()->withRole(Role::INTERN)->forCompany($this->companyA)->create(['email' => 'intern@example.com']);
        $this->assignOrg('intern', ['team_id' => $team]);
        DB::table('teams')->where('id', $team)->update(['lead_employee_id' => $this->employeeId('lead')]);
        $leave = $this->leaveOf('intern', ['approval_step' => LeaveRequest::STEP_LEAD]);

        RequestAlerts::submitted(ApprovalLog::TYPE_LEAVE, $leave->id);
        $this->assertSame(['lead'], $this->recipients('pending_approval'));

        NotificationLog::query()->delete();
        $this->as('lead')->postJson("/api/v1/approvals/intern-leaves/{$leave->id}/approve")->assertOk();
        $this->assertSame(['admin', 'hr', 'sa'], $this->recipients('pending_approval'));
        $this->assertSame([], $this->recipients('request_result'));

        $this->as('hr')->postJson("/api/v1/approvals/intern-leaves/{$leave->id}/reject", ['comment' => 'ความเห็นลับ'])->assertOk();
        $this->assertSame(['intern'], $this->recipients('request_result'));
    }

    // ---------- NT6 ผลคำขอถึงผู้ยื่น ไม่มีเหตุผลและความเห็น · ลาออกแจ้ง HR ผู้ยื่น ----------

    public function test_nt6_result_goes_to_requester_without_private_text(): void
    {
        $leave = $this->leaveOf('emp');
        $this->as('sa')->postJson("/api/v1/approvals/leave/{$leave->id}/reject", ['comment' => 'ความเห็นลับ'])->assertOk();
        $this->assertSame(['emp'], $this->recipients('request_result'));
        Notification::assertSentTo($this->users['emp'], SystemNotification::class, function (SystemNotification $n) {
            $text = $n->toSlack(false).$n->message->subject;

            return ! str_contains($text, 'ลับ') && str_contains($text, 'ไม่ได้รับการอนุมัติ');
        });

        NotificationLog::query()->delete();
        $this->at('2027-03-01 10:00:00');
        $employee = $this->createEmployee();
        $id = $this->as('hr')->postJson("/api/v1/employees/{$employee->id}/resign", ['end_date' => '2027-03-31', 'end_reason' => 'resigned'])->assertStatus(202)->json('meta.resignation_request.id');
        Notification::assertSentTo($this->users['sa'], ResignationRequestedNotification::class);
        $this->as('sa')->postJson("/api/v1/approvals/resignations/{$id}/approve")->assertOk();
        $this->assertSame(['hr'], $this->recipients('request_result'));
    }

    // ---------- NT14 หัวข้ออีเมลมีชื่อ ชื่อเล่น และตำแหน่ง ----------

    public function test_nt14_subject_has_name_nickname_and_position(): void
    {
        $this->at('2027-05-10 10:00:00');
        $employee = $this->createEmployee();
        $position = $employee->org->position;
        $position->update(['name' => 'Developer']);
        $name = $employee->displayName();
        $who = "{$employee->employee_code} {$name} (มุด) ตำแหน่ง Developer";
        $leave = fn () => LeaveRequest::create(['employee_id' => $employee->id, 'leave_type_id' => LeaveType::firstOrCreate(['name' => 'ลาป่วย'], ['default_days' => 30, 'team_overlap_ok' => true])->id,
            'start_date' => '2027-05-12', 'end_date' => '2027-05-12', 'period' => 'full', 'days' => 1, 'paid_days' => 1, 'unpaid_days' => 0, 'reason' => 'x', 'status' => 'pending']);
        $subject = fn (string $event) => NotificationLog::where('event', $event)->latest('id')->value('subject');

        RequestAlerts::submitted(ApprovalLog::TYPE_LEAVE, $leave()->id);
        $this->assertSame("ใบลารออนุมัติ {$who}", $subject('pending_approval'));

        // บัญชีที่ตั้งรหัสผ่านแล้วจึงได้รับผลคำขอ
        $employee->user->forceFill(['password' => 'test-only-password', 'is_active' => true])->save();
        RequestAlerts::decided(ApprovalLog::TYPE_LEAVE, tap($leave())->update(['status' => 'approved'])->id, ApprovalLog::APPROVE);
        $this->assertSame("ใบลาได้รับการอนุมัติแล้ว {$who}", $subject('request_result'));

        ScheduledAlerts::birthdays(now());
        $this->assertSame("อีก 2 วันวันเกิด {$name} (มุด) ตำแหน่ง Developer", $subject('birthday'));

        // อีเมลลาออกสร้างหัวข้อเอง ต้องตรงกับประวัติ
        $this->as('hr')->postJson("/api/v1/employees/{$employee->id}/resign", ['end_date' => '2027-05-31', 'end_reason' => 'resigned'])->assertStatus(202);
        Notification::assertSentTo($this->users['sa'], ResignationRequestedNotification::class,
            fn ($n) => $n->toMail($this->users['sa'])->subject === "คำขอลาออกรออนุมัติ {$who}");
        $this->assertSame("คำขอลาออกรออนุมัติ {$who}", $subject('pending_approval'));

        // ชื่อตำแหน่งยาวมากต้องไม่เกินคอลัมน์ · ไม่มีชื่อเล่นและตำแหน่งข้ามส่วนนั้น
        $position->update(['name' => str_repeat('ก', 250)]);
        $this->assertLessThanOrEqual(183, mb_strlen($employee->fresh()->subjectName()));
        $employee->org->update(['position_id' => null]);
        $employee->profile->update(['nickname_th' => null]);
        $this->assertSame($name, $employee->fresh()->subjectName());
    }

    // ---------- NT15 อ่านรายละเอียดจากประวัติ ----------

    public function test_nt15_detail_shows_delivery_and_subject_matter(): void
    {
        $detail = function (string $as, NotificationLog $log): array {
            $data = $this->as($as)->getJson("/api/v1/notifications/{$log->id}")->assertOk()->assertJsonPath('data.subject', $log->subject)->json('data');

            return array_column($data['details'], 'value', 'key');
        };
        $leave = $this->leaveOf('emp');
        RequestAlerts::submitted(ApprovalLog::TYPE_LEAVE, $leave->id);
        $log = NotificationLog::where('event', 'pending_approval')->firstOrFail();

        // เหตุผลของใบลาทั่วไปเห็นเฉพาะ Super admin เหมือนหน้าอนุมัติ
        $sa = $detail('sa', $log);
        $this->assertSame(['ลาป่วย', '2027-03-02', '2027-03-02', 'full', 'เหตุผลลับ', 'pending'],
            [$sa['leave_type'], $sa['start_date'], $sa['end_date'], $sa['period'], $sa['reason'], $sa['request_status']]);
        $hr = $detail('hr', $log);
        $this->assertSame('ลาป่วย', $hr['leave_type']);
        $this->assertArrayNotHasKey('reason', $hr);
        $leave->update(['approval_step' => LeaveRequest::STEP_HR]); // ใบลา Intern: HR เป็นผู้อนุมัติ
        $this->assertSame('เหตุผลลับ', $detail('hr', $log)['reason']);

        // สิทธิ์: Lead, Employee ไม่ได้ · บริษัทอื่นไม่พบ
        foreach (['lead' => 403, 'emp' => 403, 'hrB' => 404] as $key => $status) {
            $this->as($key)->getJson("/api/v1/notifications/{$log->id}")->assertStatus($status);
        }

        // คำขอแบบอื่น
        $early = EarlyLeaveRequest::create(['employee_id' => $this->employeeId('emp'), 'work_date' => '2027-03-02', 'leave_time' => '16:00:00', 'reason' => 'x', 'status' => 'pending']);
        $attendance = Attendance::create(['employee_id' => $this->employeeId('emp'), 'work_date' => '2027-03-02']);
        $correction = $attendance->corrections()->create(['new_check_in' => '2027-03-02 09:20:00', 'reason' => 'ลืมกด', 'status' => 'pending', 'approval_step' => 'hr']);
        $of = fn (string $type, int $id) => NotificationLog::create(['company_id' => $this->companyA->id, 'event' => 'request_result', 'channel' => 'email', 'subject' => 'x', 'ref_type' => $type, 'ref_id' => $id]);
        $row = $detail('hr', $of('EARLY_LEAVE_REQUESTS', $early->id));
        $this->assertSame(['2027-03-02', '16:00', 'x'], [$row['work_date'], $row['leave_time'], $row['reason']]);
        $row = $detail('hr', $of('TIME_CORRECTIONS', $correction->id));
        $this->assertStringStartsWith('2027-03-02T09:20:00', $row['new_check_in']);

        // วันเกิดไม่ส่งปีเกิด
        $this->setGender('emp', 'male'); // เกิด 1 ม.ค.
        $birthday = $of('EMPLOYEE', $this->employeeId('emp'));
        $birthday->update(['event' => 'birthday']);
        $this->assertSame('01/01', $detail('hr', $birthday)['birthday']);

        // ไม่มีเรื่องอ้างอิง หรือเรื่องถูกลบแล้ว: ยังเปิดดูข้อมูลการส่งได้
        $this->assertSame([], $detail('hr', $of('COMPANY', $this->companyA->id)));
        $leave->delete();
        $this->assertSame([], $detail('sa', $log));
    }

    // ---------- NT7 เตือน check in ----------

    public function test_nt7_check_in_reminder_window_and_exclusions(): void
    {
        foreach (['hr', 'admin', 'lead', 'sa'] as $key) {
            Attendance::create(['employee_id' => $this->employeeId($key), 'work_date' => '2027-03-02', 'check_in' => '2027-03-02 08:00:00']);
        }
        $this->at('2027-03-02 09:19:59');
        $this->assertSame(0, ScheduledAlerts::checkIn(now()));
        $this->at('2027-03-02 09:20:00');
        $this->assertSame(3, ScheduledAlerts::checkIn(now()));
        $this->assertSame(['emp', 'empB', 'hrB'], $this->recipients('check_in_reminder'));
        $this->at('2027-03-02 09:21:00');
        $this->assertSame(0, ScheduledAlerts::checkIn(now()));
        $this->at('2027-03-03 09:30:00');
        $this->assertSame(0, ScheduledAlerts::checkIn(now()));
        $this->at('2027-03-06 09:25:00'); // วันเสาร์
        $this->assertSame(0, ScheduledAlerts::checkIn(now()));
    }

    public function test_nt8_check_in_reminder_skips_leave_wfh_and_not_started(): void
    {
        EmployeeOrg::whereNotIn('employee_id', [$this->employeeId('emp'), $this->employeeId('lead'), $this->employeeId('hr'), $this->employeeId('admin')])->update(['require_attendance' => false]);
        $this->leaveOf('emp', ['status' => 'approved', 'period' => 'am']);
        $this->leaveOf('lead', ['status' => 'approved', 'period' => 'pm']);
        $this->assignOrg('hr', ['start_date' => '2027-04-01']);
        $this->at('2027-03-02 09:25:00');
        ScheduledAlerts::checkIn(now());
        $this->assertSame(['admin', 'lead'], $this->recipients('check_in_reminder'));
    }

    // ---------- NT9 วันเกิด ----------

    public function test_nt9_birthday_lead_days_across_year_and_once(): void
    {
        $this->setGender('emp', 'male'); // เกิด 1 ม.ค.
        $this->at('2027-12-29 08:10:00');
        $this->assertSame(0, ScheduledAlerts::birthdays(now()));
        $this->at('2027-12-30 08:10:00');
        $this->assertSame(2, ScheduledAlerts::birthdays(now()));
        $this->assertSame(['hr', 'sa'], $this->recipients('birthday'));
        $this->at('2028-01-01 08:10:00');
        $this->assertSame(0, ScheduledAlerts::birthdays(now()));
        $this->assertStringNotContainsString('1995', NotificationLog::first()->subject);
    }

    // ---------- NT10 กำหนดอนุมัติสิ้นเดือน ----------

    public function test_nt10_approval_deadline_once_a_month_when_pending(): void
    {
        $this->at('2027-03-28 08:10:00');
        $this->assertSame(0, ScheduledAlerts::approvalDeadline(now()));
        $this->leaveOf('emp');
        $this->at('2027-03-27 08:10:00');
        $this->assertSame(0, ScheduledAlerts::approvalDeadline(now()));
        $this->at('2027-03-28 08:10:00');
        $this->assertSame(1, ScheduledAlerts::approvalDeadline(now()));
        $this->assertSame(['sa'], $this->recipients('approval_deadline'));
        $this->at('2027-03-29 08:10:00');
        $this->assertSame(0, ScheduledAlerts::approvalDeadline(now()));
    }

    public function test_nt10_lead_is_reminded_only_of_requests_at_own_step(): void
    {
        $team = $this->org[$this->companyA->id]['team'];
        $this->users['intern'] = User::factory()->withRole(Role::INTERN)->forCompany($this->companyA)->create(['email' => 'intern@example.com']);
        $this->assignOrg('intern', ['team_id' => $team]);
        $this->assignOrg('emp', ['team_id' => $team]);
        $this->at('2027-03-28 08:10:00');

        // ใบลาทั่วไป และทีมที่ Lead ไม่ได้เป็นหัวหน้า: Lead ตัดสินไม่ได้ จึงไม่ถูกเตือน
        $this->leaveOf('emp');
        ScheduledAlerts::approvalDeadline(now());
        $this->assertSame(['sa'], $this->recipients('approval_deadline'));

        // ใบลา Intern 1 + คำขอแก้เวลา 1 ที่รอขั้น 1 · HR และ Admin ยังไม่ถึงขั้น จึงไม่ถูกเตือน
        NotificationLog::query()->delete();
        DB::table('teams')->where('id', $team)->update(['lead_employee_id' => $this->employeeId('lead')]);
        $this->leaveOf('intern', ['approval_step' => LeaveRequest::STEP_LEAD]);
        $attendance = Attendance::create(['employee_id' => $this->employeeId('emp'), 'work_date' => '2027-03-02']);
        $attendance->corrections()->create(['new_check_in' => '2027-03-02 09:20:00', 'reason' => 'x', 'status' => 'pending', 'approval_step' => 'lead']);
        ScheduledAlerts::approvalDeadline(now());
        $this->assertSame(['lead', 'sa'], $this->recipients('approval_deadline'));
        $this->assertSame('คำขอค้างอนุมัติก่อนสิ้นเดือน 2 รายการ', NotificationLog::where('user_id', $this->users['lead']->id)->value('subject'));

        // หน้าตั้งค่าเลือก Lead เข้าหรือออกได้ · นำออกแล้วไม่ส่ง
        NotificationLog::query()->delete();
        $url = "/api/v1/notification-settings/{$this->companyA->id}/approval_deadline";
        $this->as('hr')->putJson($url, ['enabled' => true, 'channels' => ['email'], 'recipient_roles' => ['LEAD']])->assertOk();
        $this->putJson($url, ['enabled' => true, 'channels' => ['email'], 'recipient_roles' => ['SA', 'HR']])->assertOk();
        ScheduledAlerts::approvalDeadline(now());
        $this->assertSame(['sa'], $this->recipients('approval_deadline'));

        // migration เติม Lead ให้กติกาเดิมโดยคงผู้รับอื่นไว้ และรันซ้ำไม่ซ้ำแถว
        $migration = require database_path('migrations/2026_12_24_140000_add_lead_to_approval_deadline_rules.php');
        $migration->up();
        $migration->up();
        $this->assertSame(['SA', 'HR', 'LEAD'], NotificationSetting::rule($this->companyA->id, 'approval_deadline')->recipient_roles);
        $this->assertSame(['HR', 'SA'], NotificationSetting::rule($this->companyA->id, 'birthday')->recipient_roles);
    }

    // ---------- NT11 Slack: ปลายทางและความเป็นส่วนตัว ----------

    public function test_nt11_slack_target_and_group_privacy(): void
    {
        $this->rule('birthday', ['channels' => ['email', 'slack']]);
        $this->rule('request_result', ['channels' => ['slack']]);
        $config = $this->slack();
        $users = [$this->users['hr'], $this->users['sa']];

        // เข้าช่อง: 1 ข้อความต่อเรื่อง · เรื่องส่วนตัวไม่เข้าช่อง
        $this->assertSame(3, Notifier::send('birthday', $this->companyA->id, $users, $this->message('k')));
        $this->assertSame(0, Notifier::send('birthday', $this->companyA->id, $users, $this->message('k')));
        $this->assertSame(1, NotificationLog::where('channel', 'slack')->whereNull('user_id')->count());
        // เลือก Slack อย่างเดียวแต่ส่งเข้าช่องไม่ได้: ส่งอีเมลแทน ไม่เงียบหาย
        $this->assertSame(2, Notifier::send('request_result', $this->companyA->id, $users, $this->message()));
        $this->assertSame(['email'], NotificationLog::where('event', 'request_result')->distinct()->pluck('channel')->all());
        $this->rule('pending_approval', ['channels' => ['slack']]);
        $employee = $this->createEmployee();
        $this->as('hr')->postJson("/api/v1/employees/{$employee->id}/resign", ['end_date' => '2027-03-31', 'end_reason' => 'resigned'])->assertStatus(202);
        $this->assertSame(['sa'], $this->recipients('pending_approval'));
        $this->assertSame(['email'], NotificationLog::where('event', 'pending_approval')->pluck('channel')->all());

        $n = new SystemNotification($this->companyA->id, $this->message(), 'slack');
        $this->assertStringNotContainsString('ลับ', $n->toSlack(true));
        $this->assertStringContainsString('สรุป &lt;a&gt; &amp; b', $n->toSlack(true));
        $this->assertStringContainsString('ลับ', $n->toSlack(false));

        // รายบุคคล · ปิดใช้งานแล้วเหลืออีเมล
        $config->update(['target' => 'individual']);
        $this->assertSame(2, Notifier::send('request_result', $this->companyA->id, $users, $this->message()));
        $config->update(['enabled' => false]);
        $this->assertSame(2, Notifier::send('birthday', $this->companyA->id, $users, $this->message()));
        $this->assertSame(2, Notifier::send('request_result', $this->companyA->id, $users, $this->message()));
    }

    // ---------- NT12 ผลส่งจริงของ Slack และประวัติ ----------

    public function test_nt12_slack_delivery_results(): void
    {
        $config = $this->slack(NotificationChannel::INDIVIDUAL);
        $log = NotificationLog::create(['company_id' => $this->companyA->id, 'event' => 'birthday', 'channel' => 'slack', 'subject' => 'x']);
        $n = (new SystemNotification($this->companyA->id, $this->message(), 'slack'))->tracked($log->id);
        $lookup = ['slack.com/api/users.lookupByEmail*' => Http::response(['ok' => true, 'user' => ['id' => 'U123']])];

        Http::fake($lookup + ['slack.com/api/chat.postMessage' => Http::sequence()
            ->push(['ok' => true])
            ->push(['ok' => false, 'error' => 'ratelimited'])
            ->push(['ok' => false, 'error' => 'invalid_auth'])
            ->push(['ok' => false, 'error' => 'missing_scope'])]);

        (new SlackChannel)->send($this->users['hr'], $n);
        Http::assertSent(fn ($r) => str_contains($r->url(), 'chat.postMessage') && $r['channel'] === 'U123' && $r->hasHeader('Authorization', 'Bearer '.self::TOKEN));
        $this->assertSame('queued', $log->fresh()->status); // บันทึก sent โดย NotificationSent

        // ชั่วคราว = โยนต่อให้ queue ลองใหม่ · ถาวร = ไม่สำเร็จทันที แม้ HTTP เป็น 200
        try {
            (new SlackChannel)->send($this->users['hr'], $n);
            $this->fail('ต้องโยน SlackException');
        } catch (SlackException $e) {
            $this->assertSame('ratelimited', $e->reason);
        }
        (new SlackChannel)->send($this->users['hr'], $n);
        $this->assertSame(['failed', 'invalid_auth'], [$log->fresh()->status, $log->fresh()->error]);

        $this->as('sa')->postJson("/api/v1/notification-channels/{$this->companyA->id}/slack/test")->assertStatus(422)->assertJsonPath('code', 'SLACK_SEND_FAILED');

        // เปลี่ยนเป็นช่องของบริษัทระหว่างรอ: ข้อความรายบุคคลต้องไม่หลุดเข้าช่อง
        $config->update(['target' => 'group']);
        $log->update(['status' => 'queued', 'error' => null]);
        (new SlackChannel)->send($this->users['hr'], $n);
        $this->assertSame('channel_disabled', $log->fresh()->error);
    }

    // ---------- NT16 รายชื่อผู้รับที่เลือกปิดได้ ----------

    public function test_nt16_recipient_list_access_and_roles(): void
    {
        $url = fn (Company $company) => "/api/v1/notification-settings/{$company->id}/recipients";
        foreach (['lead', 'emp'] as $key) {
            $this->as($key)->getJson($url($this->companyA))->assertForbidden();
        }
        $this->as('hrB')->getJson($url($this->companyA))->assertNotFound();

        // หัวหน้าทีมที่บัญชีเป็น Employee ต้องค้นพบในกลุ่ม Lead · บัญชีที่ปิดหรือยังไม่ตั้งรหัสผ่านไม่อยู่ในรายชื่อ
        Team::whereKey($this->org[$this->companyA->id]['team'])->update(['lead_employee_id' => $this->employeeId('emp')]);
        $this->users['admin']->forceFill(['is_active' => false])->save();
        $rows = collect($this->as('hr')->getJson($url($this->companyA))->assertOk()->json('data'))->keyBy('email');
        $this->assertEqualsCanonicalizing(['sa@example.com', 'hr@example.com', 'lead@example.com', 'emp@example.com'], $rows->keys()->all());
        $this->assertSame(['EMP', 'LEAD'], $rows['emp@example.com']['roles']);
        $this->assertSame(['LEAD'], $rows['lead@example.com']['roles']);
        $this->assertSame([$this->users['hr']->id, 'บริษัท เอ จำกัด', $this->users['hr']->employee->employee_code],
            [$rows['hr@example.com']['id'], $rows['hr@example.com']['company_name'], $rows['hr@example.com']['employee_code']]);

        // บริษัท B มี Super admin ที่สังกัดบริษัท A ด้วย
        $emails = collect($this->as('sa')->getJson($url($this->companyB))->assertOk()->json('data'))->pluck('email')->all();
        $this->assertEqualsCanonicalizing(['sa@example.com', 'hrB@example.com', 'empB@example.com'], $emails);
    }

    // ---------- NT17 บันทึกการปิดรายบุคคล ----------

    public function test_nt17_excluded_users_update_and_validation(): void
    {
        $base = "/api/v1/notification-settings/{$this->companyA->id}";
        $url = "{$base}/request_result";
        $body = ['enabled' => true, 'channels' => ['email']];
        [$sa, $hr, $emp] = [$this->users['sa']->id, $this->users['hr']->id, $this->users['emp']->id];
        $saved = fn () => collect($this->getJson($base)->json('data.rules'))->keyBy('event');
        $audits = fn () => AuditLog::where('target_table', 'NOTIFICATION_SETTING')->count();

        $this->as('hr');
        $this->assertSame([], $saved()['request_result']['excluded_user_ids']);
        $this->putJson($url, $body + ['excluded_user_ids' => []])->assertOk();
        $this->assertSame(0, $audits());

        $this->putJson($url, $body + ['excluded_user_ids' => [$emp, $sa, $emp]])->assertOk();
        $expected = collect([$sa, $emp])->sort()->values()->all();
        $this->assertSame($expected, $saved()['request_result']['excluded_user_ids']);
        $this->assertSame([], $saved()['birthday']['excluded_user_ids']);
        $this->assertSame([], NotificationSetting::rule($this->companyB->id, 'request_result')->excludedUserIds());

        // ลำดับต่างกัน = ค่าเดิม ไม่มีแถว Audit Log เพิ่ม · ไม่ส่งมา = คงค่าเดิม
        $this->putJson($url, $body + ['excluded_user_ids' => array_reverse($expected)])->assertOk();
        $this->putJson($url, $body)->assertOk();
        $this->assertSame(1, $audits());
        $this->assertSame($expected, $saved()['request_result']['excluded_user_ids']);

        // บัญชีบริษัทอื่นหรือไม่มีอยู่จริงเลือกไม่ได้ · ผิดรูปแบบ
        foreach ([[$this->users['empB']->id], [999999], ['x'], 'x', null] as $bad) {
            $this->putJson($url, $body + ['excluded_user_ids' => $bad])->assertStatus(422);
        }

        // บัญชีที่บันทึกไว้แล้วถูกปิดภายหลัง ยังบันทึกกติกาต่อได้ แต่เลือกเพิ่มใหม่ไม่ได้
        $this->users['emp']->forceFill(['is_active' => false])->save();
        $this->users['lead']->forceFill(['is_active' => false])->save();
        $this->putJson($url, $body + ['excluded_user_ids' => [$emp, $hr]])->assertOk();
        $this->putJson($url, $body + ['excluded_user_ids' => [$this->users['lead']->id]])->assertStatus(422);

        $this->putJson($url, $body + ['excluded_user_ids' => []])->assertOk();
        $this->assertSame([], $saved()['request_result']['excluded_user_ids']);
    }

    // ---------- NT18 ผู้ที่ถูกปิดไม่ได้รับเฉพาะเรื่องนั้น ----------

    public function test_nt18_excluded_user_misses_only_that_event_and_company(): void
    {
        $emp = $this->users['emp']->id;
        $sa = $this->users['sa']->id;

        // เรื่องส่วนตัว: ปิดเตือน check in ยังได้รับผลคำขอ
        $this->rule('check_in_reminder', ['excluded_user_ids' => [$emp]]);
        $this->at('2027-03-02 09:20:00');
        ScheduledAlerts::checkIn(now());
        $this->assertSame(['admin', 'empB', 'hr', 'hrB', 'lead', 'sa'], $this->recipients('check_in_reminder'));
        RequestAlerts::decided(ApprovalLog::TYPE_LEAVE, $this->leaveOf('emp', ['status' => 'approved'])->id, ApprovalLog::APPROVE);
        $this->assertSame(['emp'], $this->recipients('request_result'));

        // เรื่องตาม role: ปิด Super admin ของบริษัท A บริษัท B ยังส่งถึง
        $this->rule('pending_approval', ['excluded_user_ids' => [$sa]]);
        RequestAlerts::submitted(ApprovalLog::TYPE_LEAVE, $this->leaveOf('emp')->id);
        $this->assertSame([], $this->recipients('pending_approval'));
        RequestAlerts::submitted(ApprovalLog::TYPE_LEAVE, $this->leaveOf('empB')->id);
        $this->assertSame(['sa'], $this->recipients('pending_approval'));
    }

    // ---------- NT19 การปิดรายบุคคลกับ Slack ----------

    public function test_nt19_exclusion_applies_to_individual_slack_not_company_channel(): void
    {
        $users = [$this->users['hr'], $this->users['sa']];
        $config = $this->slack();
        $this->rule('birthday', ['channels' => ['email', 'slack'], 'excluded_user_ids' => [$this->users['hr']->id, $this->users['sa']->id]]);

        // ปิดทุกคน: ข้อความเข้าช่องของบริษัทยังส่ง 1 ข้อความ
        $this->assertSame(1, Notifier::send('birthday', $this->companyA->id, $users, $this->message()));
        $this->assertSame(1, NotificationLog::where('channel', 'slack')->whereNull('user_id')->count());

        NotificationLog::query()->delete();
        $config->update(['target' => 'individual']);
        $this->rule('birthday', ['excluded_user_ids' => [$this->users['hr']->id]]);
        $this->assertSame(2, Notifier::send('birthday', $this->companyA->id, $users, $this->message()));
        $this->assertSame([$this->users['sa']->id], NotificationLog::distinct()->pluck('user_id')->all());
    }

    // ---------- NT20 ปิดผู้รับครบทุกคน ----------

    public function test_nt20_probation_alert_waits_when_every_recipient_is_excluded(): void
    {
        $probation = $this->createEmployee()->probations()->firstOrFail();
        $this->rule('probation_due', ['excluded_user_ids' => [$this->users['hr']->id]]);
        ProbationAlerts::send(Carbon::parse('2027-04-12'));
        $this->assertNull($probation->fresh()->alerted_at);
        $this->assertSame([], $this->recipients('probation_due'));

        // เปิดกลับแล้วส่งในรอบถัดไป
        $this->rule('probation_due', ['excluded_user_ids' => null]);
        ProbationAlerts::send(Carbon::parse('2027-04-13'));
        $this->assertNotNull($probation->fresh()->alerted_at);
        $this->assertSame(['hr'], $this->recipients('probation_due'));
    }

    // ---------- NT21 role ที่แสดงตามลำดับขั้นอนุมัติ ----------

    public function test_nt21_selectable_roles_follow_approval_flows(): void
    {
        $url = "/api/v1/notification-settings/{$this->companyA->id}";
        $shown = fn (string $event) => collect($this->as('hr')->getJson($url)->assertOk()->json('data.rules'))->keyBy('event')[$event]['selectable_roles'];
        $flows = fn (array $steps) => $this->as('sa')->putJson('/api/v1/approval-flows', ['flows' => array_fill_keys(ApprovalFlow::TYPES, $steps)])->assertOk();

        $flows([['LEAD'], ['HR']]);
        $this->assertSame(['HR', 'LEAD'], $shown('pending_approval'));
        // Super admin ได้รับเตือนกำหนดอนุมัติเสมอ จึงต้องเลือกปิดได้
        $this->assertSame(['SA', 'HR', 'LEAD'], $shown('approval_deadline'));
        $this->assertSame(['SA', 'ADMIN', 'HR'], $shown('birthday'));

        // อยู่ในขั้นของคำขอเพียงประเภทเดียวก็แสดง
        $this->as('sa')->putJson('/api/v1/approval-flows', ['flows' => ['asset' => [['ADMIN']]]])->assertOk();
        $this->assertSame(['ADMIN', 'HR', 'LEAD'], $shown('pending_approval'));

        // role ที่ซ่อนคงค่าไว้ได้ แต่ต้องมี role ที่แสดงอยู่อย่างน้อย 1
        $flows([['HR']]);
        $body = ['enabled' => true, 'channels' => ['email']];
        $this->as('hr')->putJson("{$url}/pending_approval", $body + ['recipient_roles' => ['ADMIN', 'HR']])->assertOk();
        $this->assertSame(['ADMIN', 'HR'], NotificationSetting::rule($this->companyA->id, 'pending_approval')->recipient_roles);
        $this->putJson("{$url}/pending_approval", $body + ['recipient_roles' => ['ADMIN']])->assertStatus(422)->assertJsonValidationErrors('recipient_roles');

        // ไม่มีลำดับขั้น: Super admin เป็นผู้อนุมัติ
        ApprovalFlow::query()->delete();
        $this->assertSame(['SA'], $shown('pending_approval'));
    }
}
