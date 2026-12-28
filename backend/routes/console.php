<?php

use App\Support\Employees\InternshipAlerts;
use App\Support\Employees\ResignationService;
use App\Support\Holidays\CalendarRollover;
use App\Support\Notifications\ScheduledAlerts;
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
// ตรวจทุกชั่วโมง ไม่ใช่เฉพาะ 1 ม.ค. 00:05 เพื่อให้ขึ้นปีใหม่ได้แม้เซิร์ฟเวอร์หยุดหรือดึงวันหยุดไม่ได้ในเวลานั้น · ปกติไม่มีงานค้างจึงไม่ทำอะไร
Schedule::command('holidays:rollover')->hourlyAt(5)->withoutOverlapping(30);

// Feature 8 · ทดลองงาน: แจ้ง HR เมื่อถึงวันแจ้งเตือน (อีเมลส่งผ่าน queue ต้องรัน queue:listen)
Artisan::command('probation:send-alerts', function () {
    foreach (ProbationAlerts::send(now()) as $line) {
        $this->info($line);
    }
})->purpose('ส่งอีเมลแจ้ง HR ก่อนครบทดลองงาน (คนไทย 20 วัน คนต่างชาติช่วงแรก 5 วัน ตามค่าในตั้งค่าระบบ)');

Schedule::command('probation:send-alerts')->dailyAt('08:00');

// นักศึกษาฝึกงาน: แจ้ง HR เมื่อใกล้ครบกำหนดฝึกงาน กลไกเดียวกับทดลองงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569 · อีเมลส่งผ่าน queue ต้องรัน queue:listen)
Artisan::command('internships:send-alerts', function () {
    foreach (InternshipAlerts::send(now()) as $line) {
        $this->info($line);
    }
})->purpose('ส่งอีเมลแจ้ง HR ก่อนนักศึกษาฝึกงานครบกำหนด (ตามจำนวนวันแจ้งเตือนในตั้งค่าระบบ)');

Schedule::command('internships:send-alerts')->dailyAt('08:05');

// Feature 3 · คำขอลาออกที่ CEO อนุมัติแล้ว: บัญชีใช้ได้ถึงวันที่มีผล 23:59:59 แล้วบันทึกลาออกจริง (18 ธ.ค. 2569)
// รันทุกนาทีเพื่อให้ปิดบัญชีทันทีหลังเที่ยงคืน และตามเก็บรอบที่ scheduler หยุดไป
Artisan::command('resignations:complete', function () {
    foreach (ResignationService::completeDue(now()) as $line) {
        $this->info($line);
    }
})->purpose('บันทึกลาออกและปิดบัญชีของคำขอลาออกที่อนุมัติแล้วและพ้นวันที่มีผล');

Schedule::command('resignations:complete')->everyMinute()->withoutOverlapping();

// Feature 11 · เตือน check in ก่อนเวลาเข้างาน ตรวจทุกนาทีเพราะเวลาเข้างานและนาทีล่วงหน้าแก้ได้รายบริษัท (กันส่งซ้ำด้วย dedupe_key)
Artisan::command('notifications:check-in', function () {
    $this->info('เตือน check in '.ScheduledAlerts::checkIn(now()).' รายการ');
})->purpose('เตือนพนักงานที่ยังไม่ได้ check in ก่อนเวลาเข้างาน');

Schedule::command('notifications:check-in')->everyMinute()->withoutOverlapping(5);

// Feature 11 · วันเกิดล่วงหน้า และคำขอที่ค้างเมื่อถึงกำหนดอนุมัติสิ้นเดือน
Artisan::command('notifications:daily', function () {
    $this->info('แจ้งวันเกิด '.ScheduledAlerts::birthdays(now()).' รายการ');
    $this->info('เตือนกำหนดอนุมัติ '.ScheduledAlerts::approvalDeadline(now()).' รายการ');
})->purpose('แจ้งวันเกิดล่วงหน้า และเตือนคำขอค้างก่อนสิ้นเดือน');

Schedule::command('notifications:daily')->dailyAt('08:10');

// อีเมลทั้งระบบส่งผ่าน queue: ส่งงานที่ค้างทุกนาที เพื่อให้อีเมลยังออกแม้ queue worker ของเซิร์ฟเวอร์หยุด เช่น หลัง queue:restart ตอน deploy (24 ธ.ค. 2569 · test-plan QW1, QW2)
// ทำงานคู่กับ worker ปกติได้ เพราะ queue แบบ database ล็อกงานทีละตัว · runInBackground เพื่อไม่ให้ SMTP ที่ช้าถ่วงงานตามเวลาอื่น
Schedule::command('queue:work --stop-when-empty --tries=3 --max-time=50')->everyMinute()->withoutOverlapping(5)->runInBackground();
