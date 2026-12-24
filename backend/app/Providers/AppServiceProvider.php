<?php

namespace App\Providers;

use App\Models\NotificationLog;
use Illuminate\Notifications\Events\NotificationSent;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // Feature 11 · บันทึกว่าส่งแล้วเมื่อผู้ให้บริการตอบรับ (แจ้งเตือนที่ไม่มี logId เช่น อีเมลตั้งรหัสผ่าน ไม่อยู่ในประวัติ)
        Event::listen(function (NotificationSent $event) {
            if (($logId = $event->notification->logId ?? null) !== null) {
                NotificationLog::markSent($logId);
            }
        });
    }
}
