<?php

namespace App\Http\Controllers\Api\V1\Settings;

use App\Http\Controllers\Controller;
use App\Models\ApprovalFlow;
use App\Models\SystemSetting;
use App\Models\User;
use App\Support\Approvals\ApprovalSteps;
use App\Support\Approvals\AwaitingApprovals;
use App\Support\AuditTrail;
use Database\Seeders\SettingsSeeder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * ลำดับขั้นอนุมัติของคำขอแต่ละประเภท (Feature 14 · ผู้ใช้สั่ง 25 ธ.ค. 2569 · ADR-0009 · test-plan AF1, AF2, AF14)
 * อ่านและแก้ได้เฉพาะ Super admin (ตรวจที่ route) · ใช้ชุดเดียวกันทุกบริษัท และมีผลกับคำขอที่รออยู่ทันที
 */
class ApprovalFlowController extends Controller
{
    public function index(): array
    {
        return ['data' => ApprovalFlow::allSteps()];
    }

    /** บันทึกเฉพาะประเภทที่ส่งมา · ประเภทที่ค่าไม่เปลี่ยนไม่บันทึกประวัติ */
    public function update(Request $request): array
    {
        $this->save($request, $this->validated($request));

        return ['data' => ApprovalFlow::allSteps(), 'message' => 'บันทึกลำดับขั้นอนุมัติเรียบร้อยแล้ว'];
    }

    /** คืนค่าเริ่มต้นทุกประเภท (ผู้ใช้สั่ง 28 ธ.ค. 2569 · test-plan AF14) · ค่าเริ่มต้นอยู่ที่ SettingsSeeder ที่เดียว */
    public function reset(Request $request): array
    {
        $this->save($request, SettingsSeeder::APPROVAL_FLOW_DEFAULTS);

        return ['data' => ApprovalFlow::allSteps(), 'message' => 'คืนค่าเริ่มต้นลำดับขั้นอนุมัติเรียบร้อยแล้ว'];
    }

    /** ประเภทคำขอที่ผู้ใช้คนนี้เป็นผู้อนุมัติ และจำนวนที่รอตนตัดสิน · หน้ารออนุมัติและเมนูใช้เลือกแท็บและตัวเลข */
    public function mine(Request $request): array
    {
        /** @var User $user */
        $user = $request->user();
        $types = array_values(array_filter(ApprovalFlow::TYPES, fn (string $type) => ApprovalSteps::handles($type, $user)));

        return ['data' => [
            'types' => $types,
            'steps' => (object) array_intersect_key(ApprovalFlow::allSteps(), array_flip($types)),
            'awaiting' => (object) collect($types)->mapWithKeys(fn (string $type) => [$type => AwaitingApprovals::countFor($type, $user)])->all(),
        ], 'meta' => [
            // กำหนดอนุมัติของบริษัทผู้เปิด ใช้ในการ์ดสรุปหน้ารออนุมัติของ HR และ Admin
            'approval_deadline_days' => ($companyId = $user->companyId()) !== null ? SystemSetting::forCompany($companyId)?->approval_deadline_days : null,
        ]];
    }

    /** บันทึกและเก็บประวัติเฉพาะประเภทที่ค่าเปลี่ยน @param array<string, list<list<string>>> $flows */
    private function save(Request $request, array $flows): void
    {
        DB::transaction(function () use ($request, $flows) {
            foreach ($flows as $type => $steps) {
                $flow = ApprovalFlow::query()->lockForUpdate()->firstOrNew(['request_type' => $type]);
                $old = $flow->steps ?? [];
                if ($flow->exists && $old === $steps) {
                    continue;
                }
                $flow->fill(['steps' => $steps])->save();
                AuditTrail::record($request->user(), AuditTrail::UPDATE, 'APPROVAL_FLOW', $flow->id,
                    [$type => self::text($old)], [$type => self::text($steps)]);
            }
        });
    }

    /** @return array<string, list<list<string>>> */
    private function validated(Request $request): array
    {
        $flows = $request->validate([
            'flows' => ['required', 'array'],
            'flows.*' => ['array', 'list', 'min:1', 'max:'.ApprovalFlow::MAX_STEPS],
            'flows.*.*' => ['array', 'list', 'min:1'],
            'flows.*.*.*' => [Rule::in(ApprovalFlow::APPROVERS)],
        ], [
            'flows.required' => 'กรุณาระบุลำดับขั้นอนุมัติ',
            'flows.*.min' => 'ต้องมีผู้อนุมัติอย่างน้อย 1 ขั้น',
            'flows.*.max' => 'กำหนดได้ไม่เกิน '.ApprovalFlow::MAX_STEPS.' ขั้น',
            'flows.*.*.min' => 'ทุกขั้นต้องมีผู้อนุมัติอย่างน้อย 1 คน',
            'flows.*.*.*.in' => 'ผู้อนุมัติต้องเป็น LEAD, HR, ADMIN หรือ SA',
        ])['flows'];

        $clean = [];
        foreach ($flows as $type => $steps) {
            $all = array_merge(...$steps);
            $error = match (true) {
                ! in_array($type, ApprovalFlow::TYPES, true) => 'ไม่รู้จักประเภทคำขอนี้',
                count($all) !== count(array_unique($all)) => 'ผู้อนุมัติแต่ละบทบาทอยู่ได้เพียง 1 ขั้น',
                default => null,
            };
            if ($error !== null) {
                throw ValidationException::withMessages(["flows.{$type}" => [$error]]);
            }
            // เรียงผู้อนุมัติในขั้นเดียวกันตามลำดับคงที่ เพื่อเทียบว่าค่าเปลี่ยนหรือไม่
            $clean[$type] = array_map(fn (array $step) => array_values(array_intersect(ApprovalFlow::APPROVERS, $step)), $steps);
        }

        return $clean;
    }

    /** ข้อความในประวัติระบบ เช่น "LEAD → HR / ADMIN → SA" @param list<list<string>> $steps */
    private static function text(array $steps): string
    {
        return implode(' → ', array_map(fn (array $step) => implode(' / ', $step), $steps));
    }
}
