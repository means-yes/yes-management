<?php

use App\Support\Holidays\CalendarRollover;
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
