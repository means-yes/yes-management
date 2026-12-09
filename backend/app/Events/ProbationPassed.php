<?php

namespace App\Events;

use App\Models\Probation;
use Illuminate\Foundation\Events\Dispatchable;

/**
 * พนักงานผ่านทดลองงานรอบ 119 วัน (Feature 8 → Feature 6)
 * Feature 6 ต้องเพิ่ม listener ที่สร้างโควตาวันลาจาก event นี้ (test-plan P5) ส่งหลัง commit แล้วเท่านั้น
 */
class ProbationPassed
{
    use Dispatchable;

    public function __construct(public readonly Probation $probation) {}
}
