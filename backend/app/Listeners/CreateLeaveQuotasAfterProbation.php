<?php

namespace App\Listeners;

use App\Events\ProbationPassed;
use App\Support\LeaveQuota\QuotaManager;

/** Feature 8 → Feature 6: ผ่านทดลองงานแล้วสร้าง/คำนวณโควตาปีปัจจุบันใหม่ทันที (test-plan P5) */
class CreateLeaveQuotasAfterProbation
{
    public function handle(ProbationPassed $event): void
    {
        $employee = $event->probation->employee()->with('currentPeriod')->first();
        if ($employee !== null) {
            QuotaManager::forYear($employee, now()->year);
        }
    }
}
