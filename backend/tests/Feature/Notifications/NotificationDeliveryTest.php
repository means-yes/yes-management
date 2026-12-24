<?php

namespace Tests\Feature\Notifications;

use App\Models\NotificationChannel;
use App\Models\NotificationLog;
use App\Models\NotificationSetting;
use App\Support\Notifications\NotificationMessage;
use App\Support\Notifications\Notifier;
use Illuminate\Support\Facades\Http;
use Tests\Feature\Organization\OrganizationTestCase;

/** Feature 11 · ส่งผ่าน queue จริงโดยไม่ใช้ Notification::fake (mailer = array · test-plan NT13) */
class NotificationDeliveryTest extends OrganizationTestCase
{
    public function test_nt13_history_status_and_slack_failure_does_not_affect_email(): void
    {
        NotificationSetting::rule($this->companyA->id, 'birthday')->update(['channels' => ['email', 'slack']]);
        NotificationChannel::create(['company_id' => $this->companyA->id, 'channel' => 'slack', 'enabled' => true, 'target' => 'group',
            'access_token' => 'xoxb-test', 'destination_id' => 'C0123456789']);
        Http::fake(['slack.com/*' => Http::sequence()->push(['ok' => true])->push('', 500)]);
        $message = new NotificationMessage('หัวข้อทดสอบ', 'สรุป', ['รายละเอียด'], 'เปิด', '/x');
        $statuses = fn () => NotificationLog::orderBy('id')->get()->map(fn ($l) => "{$l->channel}:{$l->status}:{$l->error}")->all();

        Notifier::send('birthday', $this->companyA->id, [$this->users['hr']], $message);
        $this->assertSame(['email:sent:', 'slack:sent:'], $statuses());
        $this->assertNotNull(NotificationLog::first()->sent_at);

        Notifier::send('birthday', $this->companyA->id, [$this->users['hr']], $message);
        $this->assertSame(['email:sent:', 'slack:sent:', 'email:sent:', 'slack:failed:service_unavailable'], $statuses());

        $html = app('mailer')->getSymfonyTransport()->messages()->first()->getOriginalMessage()->getHtmlBody();
        $this->assertStringContainsString('รายละเอียด', $html);
    }
}
