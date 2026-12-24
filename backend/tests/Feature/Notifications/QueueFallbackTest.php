<?php

namespace Tests\Feature\Notifications;

use App\Notifications\AccountSetupNotification;
use Illuminate\Console\Scheduling\Event;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Tests\Feature\Organization\OrganizationTestCase;

/** ส่งอีเมลที่ค้างใน queue ผ่าน scheduler เมื่อ queue worker หยุด (test-plan QW1, QW2) */
class QueueFallbackTest extends OrganizationTestCase
{
    private function event(): Event
    {
        return collect($this->app->make(Schedule::class)->events())
            ->sole(fn (Event $event) => str_contains((string) $event->command, 'queue:work'));
    }

    public function test_qw1_scheduler_drains_queue_every_minute_without_overlap(): void
    {
        $event = $this->event();

        $this->assertSame('* * * * *', $event->expression);
        $this->assertTrue($event->withoutOverlapping);
        $this->assertTrue($event->runInBackground);
    }

    public function test_qw2_scheduled_command_sends_waiting_setup_email(): void
    {
        config(['queue.default' => 'database', 'mail.default' => 'array']);
        $this->users['emp']->notify(new AccountSetupNotification);
        $sent = fn () => Mail::mailer('array')->getSymfonyTransport()->messages();
        $this->assertSame(1, DB::table('jobs')->count());
        $this->assertCount(0, $sent());

        // รันคำสั่งเดียวกับที่ scheduler ใช้จริง
        Artisan::call('queue:work'.Str::after($this->event()->command, 'queue:work'));

        $this->assertSame(0, DB::table('jobs')->count());
        $this->assertSame(0, DB::table('failed_jobs')->count());
        $this->assertCount(1, $sent());
        $this->assertSame('emp@example.com', $sent()->first()->getEnvelope()->getRecipients()[0]->getAddress());
    }
}
