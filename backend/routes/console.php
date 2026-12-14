<?php

use App\Support\Holidays\CalendarRollover;
use App\Support\Probation\ProbationAlerts;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Feature 9 · ปฏิทินวันหยุด (ADR-0007) ใช้เขตเวลา Asia/Bangkok ตาม APP_TIMEZONE
Artisan::command('holidays:prepare-next-year', function (CalendarRollover $rollover) {
    foreach ($rollover->prepareNextYear(now()) as $line) {
        $this->info($line);
    }
})->purpose('สร้างปฏิทินวันหยุดปีหน้าเป็น draft และนำเข้าวันหยุดราชการไทย (ทำงานในเดือนธันวาคม)');

Artisan::command('holidays:rollover', function (CalendarRollover $rollover) {
    foreach ($rollover->rollover(now()) as $line) {
        $this->info($line);
    }
})->purpose('เปิดใช้ปฏิทินวันหยุดปีใหม่ เก็บปีก่อน และย้ายพนักงานไปปฏิทินปีใหม่');

Schedule::command('holidays:prepare-next-year')->dailyAt('02:00')->when(fn () => now()->month === 12);
Schedule::command('holidays:rollover')->yearlyOn(1, 1, '00:05');

// Feature 8 · ทดลองงาน: แจ้ง HR เมื่อถึงวันแจ้งเตือน (อีเมลส่งผ่าน queue ต้องรัน queue:listen)
Artisan::command('probation:send-alerts', function () {
    foreach (ProbationAlerts::send(now()) as $line) {
        $this->info($line);
    }
})->purpose('ส่งอีเมลแจ้ง HR ก่อนครบทดลองงาน (คนไทย 20 วัน คนต่างชาติช่วงแรก 5 วัน ตามค่าในตั้งค่าระบบ)');

Schedule::command('probation:send-alerts')->dailyAt('08:00');
