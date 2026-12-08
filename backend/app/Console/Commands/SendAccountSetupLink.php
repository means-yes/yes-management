<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Notifications\AccountSetupNotification;
use Illuminate\Console\Command;

/**
 * ส่งลิงก์ยืนยันอีเมลและตั้งรหัสผ่านให้บัญชีที่ยังไม่ได้ตั้งรหัส
 * ใช้ตอนพัฒนาและทดสอบ ส่วนหน้าจอของ HR (ส่งอีเมลยืนยันซ้ำ) จะเรียกใช้ AccountSetupNotification เดียวกัน
 */
class SendAccountSetupLink extends Command
{
    protected $signature = 'account:send-setup-link {email : อีเมลของบัญชี}';

    protected $description = 'ส่งอีเมลลิงก์ยืนยันอีเมลและตั้งรหัสผ่านครั้งแรก';

    public function handle(): int
    {
        $user = User::query()->where('email', strtolower((string) $this->argument('email')))->first();

        if (! $user) {
            $this->error('ไม่พบบัญชีนี้');

            return self::FAILURE;
        }

        if (! $user->hasPendingSetup()) {
            $this->error('บัญชีนี้ตั้งรหัสผ่านแล้ว ให้ใช้เมนูลืมรหัสผ่านแทน');

            return self::FAILURE;
        }

        $user->notify(new AccountSetupNotification);
        $this->info("ส่งลิงก์ให้ {$user->email} แล้ว (ตอน MAIL_MAILER=log ดูลิงก์ได้ใน storage/logs/laravel.log)");

        return self::SUCCESS;
    }
}
