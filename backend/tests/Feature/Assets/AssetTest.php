<?php

namespace Tests\Feature\Assets;

use App\Models\ApprovalLog;
use App\Models\Asset;
use App\Models\AssetRequest;
use App\Models\AuditLog;
use App\Models\Company;
use Illuminate\Support\Carbon;
use Tests\Feature\Employees\EmployeeTestCase;

/** Feature 10 · ทรัพย์สิน (test-plan A2, R1, R2, R8, R9 และ er-diagram.md A7, A8) */
class AssetTest extends EmployeeTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2027-03-10 10:00:00', 'Asia/Bangkok'));
    }

    private function asset(array $values = [], ?Company $company = null): Asset
    {
        static $n = 0;
        $n++;

        return Asset::create(array_merge([
            'asset_code' => sprintf('TST-%03d', $n),
            'company_id' => ($company ?? $this->companyA)->id,
            'name' => "อุปกรณ์ทดสอบ {$n}",
            'type' => 'laptop',
            'status' => Asset::AVAILABLE,
            'condition' => 'สภาพดี',
            'warranty_end' => '2028-01-01',
        ], $values));
    }

    private function heldBy(string $key, array $values = []): Asset
    {
        return $this->asset(array_merge(['status' => Asset::IN_USE, 'holder_id' => $this->employeeId($key), 'assigned_at' => '2027-01-05'], $values));
    }

    private function request(string $key, string $type, Asset $asset, array $body = [])
    {
        return $this->as($key)->postJson('/api/v1/asset-requests', array_merge([
            'type' => $type, 'asset_id' => $asset->id, 'reason' => 'ใช้งานประจำวัน',
        ], $body));
    }

    // ---------- ทรัพย์สินของฉันและการสแกน ----------

    public function test_r8_my_assets_lists_only_own_holdings_in_api_format(): void
    {
        $mine = $this->heldBy('emp', ['type' => 'monitor', 'warranty_end' => '2027-03-25']);
        $this->heldBy('lead');

        $this->as('emp')->getJson('/api/v1/assets/my')->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $mine->id)
            ->assertJsonPath('data.0.status', 'borrowed')
            ->assertJsonPath('data.0.type', 'monitor')
            ->assertJsonPath('data.0.holder_employee_code', $this->users['emp']->employee->employee_code)
            ->assertJsonPath('data.0.assigned_at', '2027-01-05')
            ->assertJsonPath('data.0.warranty_expires_at', '2027-03-25')
            ->assertJsonPath('data.0.warranty_expiring_soon', true)
            ->assertJsonPath('data.0.company_name', $this->companyA->name);
    }

    public function test_scan_finds_asset_of_own_company_only(): void
    {
        $own = $this->asset(['asset_code' => 'AST-0042']);
        $this->asset(['asset_code' => 'AST-0099'], $this->companyB);

        $this->as('emp')->getJson('/api/v1/assets/scan/ast-0042')->assertOk()->assertJsonPath('data.id', $own->id);
        $this->as('emp')->getJson('/api/v1/assets/scan/AST-0099')->assertNotFound()->assertJsonPath('code', 'ASSET_NOT_FOUND');
    }

    public function test_available_assets_are_scoped_to_company(): void
    {
        $this->asset();
        $this->asset(['status' => Asset::REPAIR]);
        $this->asset([], $this->companyB);

        $this->as('emp')->getJson('/api/v1/assets/available')->assertOk()->assertJsonCount(1, 'data');
        $this->as('emp')->getJson("/api/v1/assets/available?company_id={$this->companyB->id}")->assertNotFound();
        $this->as('sa')->getJson('/api/v1/assets/available')->assertJsonCount(2, 'data');
    }

    /** AC2 รายการว่างไม่รวมชิ้นที่มีคำขอรออนุมัติ ทั้งชิ้นหลักและชิ้นที่ขอเปลี่ยนเป็น */
    public function test_ac2_available_list_excludes_assets_with_pending_request(): void
    {
        $free = $this->asset();
        $wanted = $this->asset();
        $spare = $this->asset();
        $borrowId = $this->request('lead', 'borrow', $wanted)->assertCreated()->json('data.id');
        $replaceId = $this->request('emp', 'replace', $this->heldBy('emp'), ['replacement_asset_id' => $spare->id])->assertCreated()->json('data.id');
        // คำขอเปลี่ยนที่ไม่ระบุชิ้น (replacement_asset_id เป็น NULL) ต้องไม่ทำให้ชิ้นอื่นหายจากรายการ
        $this->request('lead', 'replace', $this->heldBy('lead'))->assertCreated();
        $availableIds = fn (string $key) => collect($this->as($key)->getJson('/api/v1/assets/available')->assertOk()->json('data'))->pluck('id')->sort()->values()->all();

        $this->assertSame([$free->id], $availableIds('emp'));
        $this->assertSame([$free->id], $availableIds('hr'));
        // ผู้อนุมัติยังเห็นชิ้นที่ผู้ยื่นขอไว้จากตัวคำขอ และสแกนชิ้นที่มีคำขอค้างได้ตามเดิม
        $row = collect($this->as('hr')->getJson('/api/v1/asset-requests')->assertOk()->json('data'))->firstWhere('id', $replaceId);
        $this->assertSame([$spare->id, 'available'], [$row['replacement_asset_id'], $row['replacement_asset_status']]);
        $this->as('emp')->getJson("/api/v1/assets/scan/{$wanted->asset_code}")->assertOk()->assertJsonPath('data.status', 'available');
        $this->request('emp', 'borrow', $wanted)->assertStatus(409)->assertJsonPath('code', 'ASSET_DUPLICATE_PENDING_REQUEST');

        // ปฏิเสธหรือยกเลิกแล้วกลับมาในรายการ
        $this->as('hr')->postJson("/api/v1/approvals/asset/{$borrowId}/reject", ['comment' => 'ของสำรอง'])->assertOk();
        $this->as('emp')->postJson("/api/v1/asset-requests/{$replaceId}/cancel")->assertOk();
        $this->assertSame([$free->id, $wanted->id, $spare->id], $availableIds('emp'));
    }

    // ---------- ยื่นคำขอ ----------

    public function test_borrow_request_rules_and_duplicate_pending(): void
    {
        $free = $this->asset();
        $this->request('emp', 'borrow', $free)->assertCreated()
            ->assertJsonPath('data.type', 'borrow')
            ->assertJsonPath('data.status', 'pending')
            ->assertJsonPath('data.request_code', 'AR-'.AssetRequest::sole()->id)
            ->assertJsonPath('data.history.0.action', 'submitted');

        // A8: กันคำขอซ้ำที่ยังรออนุมัติบนทรัพย์สินชิ้นเดียวกัน
        $this->request('lead', 'borrow', $free)->assertStatus(409)->assertJsonPath('code', 'ASSET_DUPLICATE_PENDING_REQUEST');
        $this->request('emp', 'borrow', $this->heldBy('lead'))->assertStatus(409)->assertJsonPath('code', 'ASSET_NOT_AVAILABLE');
        $this->request('emp', 'borrow', $this->asset([], $this->companyB))->assertNotFound();
        $this->request('emp', 'borrow', $this->asset(), ['reason' => '   '])->assertStatus(422);
    }

    /** AC1 ผู้ยื่นยกเลิกคำขอของตนเองที่ยังรออนุมัติ (บัค 22 ธ.ค. 2569: หน้าจอมีปุ่มแต่ Backend ไม่มี endpoint) */
    public function test_ac1_requester_cancels_own_pending_request_of_every_type(): void
    {
        $free = $this->asset();
        $held = $this->heldBy('emp');
        $spare = $this->asset();
        $ids = [
            'borrow' => $this->request('emp', 'borrow', $free)->assertCreated()->json('data.id'),
            'return' => $this->request('emp', 'return', $held)->assertCreated()->json('data.id'),
        ];

        // คนอื่น (รวม HR) ยกเลิกคำขอของ emp ไม่ได้ (404 ไม่บอกว่ามีอยู่)
        $this->as('lead')->postJson("/api/v1/asset-requests/{$ids['borrow']}/cancel")->assertNotFound();
        $this->as('hr')->postJson("/api/v1/asset-requests/{$ids['borrow']}/cancel")->assertNotFound();

        foreach ($ids as $id) {
            $this->as('emp')->postJson("/api/v1/asset-requests/{$id}/cancel")->assertOk()->assertJsonPath('data.status', 'cancelled');
            // ยกเลิกซ้ำ · HR อนุมัติคำขอที่ยกเลิกแล้ว: 409
            $this->as('emp')->postJson("/api/v1/asset-requests/{$id}/cancel")->assertStatus(409)->assertJsonPath('code', 'REQUEST_ALREADY_DECIDED');
            $this->as('hr')->postJson("/api/v1/approvals/asset/{$id}/approve")->assertStatus(409)->assertJsonPath('code', 'REQUEST_ALREADY_DECIDED');
        }
        // ทรัพย์สินไม่เปลี่ยน · ไม่ค้างในรายการรออนุมัติ · กรองสถานะ cancelled ได้ · ยื่นคำขอชิ้นเดิมใหม่ได้
        $this->assertSame(Asset::AVAILABLE, $free->fresh()->status);
        $this->assertSame($this->employeeId('emp'), $held->fresh()->holder_id);
        $this->as('hr')->getJson('/api/v1/asset-requests')->assertJsonPath('meta.pending', 0);
        $this->as('hr')->getJson('/api/v1/asset-requests?status=cancelled')->assertJsonCount(2, 'data');
        $this->request('emp', 'borrow', $free)->assertCreated();

        // คำขอเปลี่ยนก็ยกเลิกได้ · คำขอที่อนุมัติแล้วยกเลิกไม่ได้
        $replace = $this->request('emp', 'replace', $held, ['replacement_asset_id' => $spare->id])->assertCreated()->json('data.id');
        $this->as('emp')->postJson("/api/v1/asset-requests/{$replace}/cancel")->assertOk()->assertJsonPath('data.status', 'cancelled');
        $approved = $this->request('lead', 'borrow', $spare)->json('data.id');
        $this->as('hr')->postJson("/api/v1/approvals/asset/{$approved}/approve")->assertOk();
        $this->as('lead')->postJson("/api/v1/asset-requests/{$approved}/cancel")->assertStatus(409);
    }

    public function test_return_or_replace_requires_holding_the_asset(): void
    {
        $this->request('emp', 'return', $this->heldBy('lead'))->assertStatus(422)->assertJsonPath('code', 'ASSET_NOT_HELD');
    }

    // ---------- อนุมัติ (A2) ----------

    public function test_a2_hr_approves_borrow_and_holder_is_updated(): void
    {
        $free = $this->asset();
        $id = $this->request('emp', 'borrow', $free)->json('data.id');

        $this->as('hr')->postJson("/api/v1/approvals/asset/{$id}/approve", ['comment' => 'ส่งมอบแล้ว'])->assertOk()
            ->assertJsonPath('data.status', 'approved')
            ->assertJsonPath('data.history.1.action', 'approve')
            ->assertJsonPath('data.history.1.comment', 'ส่งมอบแล้ว');

        $free->refresh();
        $this->assertSame(Asset::IN_USE, $free->status);
        $this->assertSame($this->employeeId('emp'), $free->holder_id);
        $this->assertSame('2027-03-10', $free->assigned_at->toDateString());
        $this->assertTrue(ApprovalLog::for(ApprovalLog::TYPE_ASSET, $id)->where('action', ApprovalLog::APPROVE)->exists());
        $this->as('hr')->postJson("/api/v1/approvals/asset/{$id}/reject", ['comment' => 'x'])->assertStatus(409)->assertJsonPath('code', 'REQUEST_ALREADY_DECIDED');
    }

    public function test_return_records_returned_status_and_condition(): void
    {
        $held = $this->heldBy('emp');
        $id = $this->request('emp', 'return', $held)->json('data.id');

        $this->as('admin')->postJson("/api/v1/approvals/asset/{$id}/approve", [
            'returned_status' => 'repair', 'returned_condition' => 'จอมีรอยขีดข่วน',
        ])->assertOk()->assertJsonPath('data.returned_status', 'repair');

        $held->refresh();
        $this->assertSame([Asset::REPAIR, null, null, 'จอมีรอยขีดข่วน'], [$held->status, $held->holder_id, $held->assigned_at, $held->condition]);
        $this->assertSame('จอมีรอยขีดข่วน', AssetRequest::find($id)->returned_condition);
    }

    public function test_replace_hands_over_new_asset_and_sends_old_to_repair_by_default(): void
    {
        $old = $this->heldBy('emp');
        $new = $this->asset();
        $id = $this->request('emp', 'replace', $old, ['replacement_asset_id' => $new->id])->assertCreated()
            ->assertJsonPath('data.type', 'replace')
            ->assertJsonPath('data.replacement_asset_code', $new->asset_code)
            ->json('data.id');
        // ชิ้นที่ขอเปลี่ยนเป็นถูกกันไว้ ยื่นขอยืมซ้ำไม่ได้
        $this->request('lead', 'borrow', $new)->assertStatus(409)->assertJsonPath('code', 'ASSET_DUPLICATE_PENDING_REQUEST');

        $this->as('sa')->postJson("/api/v1/approvals/asset/{$id}/approve")->assertOk();

        $this->assertSame([Asset::REPAIR, null], [$old->fresh()->status, $old->fresh()->holder_id]);
        $this->assertSame([Asset::IN_USE, $this->employeeId('emp')], [$new->fresh()->status, $new->fresh()->holder_id]);
        $this->assertSame(Asset::REPAIR, AssetRequest::find($id)->returned_status);
    }

    public function test_replace_cannot_name_an_asset_with_a_pending_request(): void
    {
        $held = $this->heldBy('emp');
        $wanted = $this->asset();
        $this->request('lead', 'borrow', $wanted)->assertStatus(201);

        $this->request('emp', 'replace', $held, ['replacement_asset_id' => $wanted->id])
            ->assertStatus(409)->assertJsonPath('code', 'ASSET_DUPLICATE_PENDING_REQUEST');
        $this->request('emp', 'replace', $held, ['replacement_asset_id' => $this->asset()->id])->assertStatus(201);
    }

    public function test_approver_cannot_hand_over_an_asset_reserved_by_another_request(): void
    {
        $spare = $this->asset();
        $reserved = $this->asset();
        $this->request('lead', 'borrow', $reserved)->assertCreated();
        $id = $this->request('emp', 'replace', $this->heldBy('emp'), ['replacement_asset_id' => $spare->id])->assertCreated()->json('data.id');

        $this->as('hr')->postJson("/api/v1/approvals/asset/{$id}/approve", ['replacement_asset_id' => $reserved->id])
            ->assertStatus(409)->assertJsonPath('code', 'ASSET_DUPLICATE_PENDING_REQUEST');
        // ชิ้นที่คำขอนี้ขอไว้เองต้องอนุมัติได้
        $this->as('hr')->postJson("/api/v1/approvals/asset/{$id}/approve", ['replacement_asset_id' => $spare->id])->assertOk();
        $this->assertSame(Asset::AVAILABLE, $reserved->fresh()->status);
        $this->assertSame(Asset::IN_USE, $spare->fresh()->status);
    }

    public function test_replace_without_choice_needs_approver_to_pick_replacement(): void
    {
        $old = $this->heldBy('emp');
        $id = $this->request('emp', 'replace', $old)->json('data.id');

        $this->as('hr')->postJson("/api/v1/approvals/asset/{$id}/approve")->assertStatus(422)->assertJsonValidationErrors(['replacement_asset_id']);

        $picked = $this->asset();
        $this->as('hr')->postJson("/api/v1/approvals/asset/{$id}/approve", ['replacement_asset_id' => $picked->id])->assertOk()
            ->assertJsonPath('data.replacement_asset_id', $picked->id);
        $this->assertSame($this->employeeId('emp'), $picked->fresh()->holder_id);
    }

    public function test_reject_requires_comment_and_keeps_asset(): void
    {
        $free = $this->asset();
        $id = $this->request('emp', 'borrow', $free)->json('data.id');

        $this->as('hr')->postJson("/api/v1/approvals/asset/{$id}/reject", ['comment' => ''])->assertStatus(422);
        $this->as('hr')->postJson("/api/v1/approvals/asset/{$id}/reject", ['comment' => 'ของสำรองสำหรับทีมอื่น'])->assertOk()
            ->assertJsonPath('data.status', 'rejected');
        $this->assertSame(Asset::AVAILABLE, $free->fresh()->status);
        $this->as('emp')->getJson('/api/v1/asset-requests/my')->assertJsonPath('data.0.history.1.comment', 'ของสำรองสำหรับทีมอื่น');
    }

    // ---------- สิทธิ์ ----------

    public function test_r1_employee_and_lead_cannot_manage_or_approve(): void
    {
        $id = $this->request('emp', 'borrow', $this->asset())->json('data.id');
        foreach (['emp', 'lead'] as $key) {
            $this->as($key)->getJson('/api/v1/assets')->assertForbidden();
            $this->as($key)->getJson('/api/v1/asset-requests')->assertForbidden();
            $this->as($key)->postJson("/api/v1/approvals/asset/{$id}/approve")->assertForbidden();
        }
    }

    public function test_r9_hr_of_other_company_cannot_see_or_decide(): void
    {
        $id = $this->request('emp', 'borrow', $this->asset())->json('data.id');

        $this->as('hrB')->getJson('/api/v1/asset-requests')->assertOk()->assertJsonCount(0, 'data');
        $this->as('hrB')->postJson("/api/v1/approvals/asset/{$id}/approve")->assertNotFound()->assertJsonPath('code', 'REQUEST_NOT_FOUND');
        $this->as('hr')->getJson("/api/v1/asset-requests?company_id={$this->companyB->id}")->assertNotFound();
    }

    public function test_cannot_decide_own_request(): void
    {
        $id = $this->request('hr', 'borrow', $this->asset())->json('data.id');
        $this->as('hr')->postJson("/api/v1/approvals/asset/{$id}/approve")->assertForbidden()->assertJsonPath('code', 'CANNOT_DECIDE_SELF');
        $this->as('admin')->postJson("/api/v1/approvals/asset/{$id}/approve")->assertOk();
    }

    // ---------- ทะเบียนทรัพย์สิน ----------

    public function test_index_filters_and_summary(): void
    {
        $this->asset(['type' => 'monitor']);
        $this->heldBy('emp', ['name' => 'MacBook ของพนักงาน']);
        $this->asset(['status' => Asset::RETIRED]);
        $this->asset(['warranty_end' => '2027-03-20']);
        $this->asset([], $this->companyB);

        $res = $this->as('hr')->getJson('/api/v1/assets?status=borrowed')->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('meta.summary.total', 4)
            ->assertJsonPath('meta.summary.borrowed', 1)
            ->assertJsonPath('meta.summary.retired', 1)
            ->assertJsonPath('meta.summary.warranty_expiring_soon', 1);
        $laptop = collect($res->json('meta.summary.by_type'))->firstWhere('type', 'laptop');
        $this->assertSame(2, $laptop['total']); // ชิ้นที่ถูกยืมและชิ้นประกันใกล้หมด ไม่นับชิ้นที่ปลดระวาง

        $this->as('hr')->getJson('/api/v1/assets?search=MacBook')->assertJsonCount(1, 'data');
        $this->as('hr')->getJson('/api/v1/assets?warranty_soon=1')->assertJsonCount(1, 'data');
        $this->as('hr')->getJson("/api/v1/assets?company_id={$this->companyB->id}")->assertNotFound();
        $this->as('sa')->getJson('/api/v1/assets')->assertJsonPath('meta.summary.total', 5);
    }

    public function test_create_asset_generates_code_and_validates_holder(): void
    {
        $body = ['company_id' => $this->companyA->id, 'name' => 'iPad Air', 'type' => 'tablet', 'status' => 'available', 'condition' => 'ใหม่'];

        $created = $this->as('hr')->postJson('/api/v1/assets', $body)->assertCreated()
            ->assertJsonPath('data.status', 'available')->json('data');
        $this->assertMatchesRegularExpression('/^AST-\d{4}$/', $created['asset_code']);
        $this->assertTrue(AuditLog::where('target_table', 'ASSET')->where('target_id', $created['id'])->exists());

        $this->as('hr')->postJson('/api/v1/assets', $body + ['asset_code' => strtolower($created['asset_code'])])
            ->assertStatus(409)->assertJsonPath('code', 'ASSET_CODE_DUPLICATE');

        $borrowed = array_merge($body, ['status' => 'borrowed']);
        $this->as('hr')->postJson('/api/v1/assets', $borrowed)->assertStatus(422)->assertJsonValidationErrors(['holder_employee_code']);
        $empB = $this->users['empB']->employee->employee_code;
        $this->as('hr')->postJson('/api/v1/assets', ['holder_employee_code' => $empB] + $borrowed)->assertStatus(422);

        $code = $this->users['emp']->employee->employee_code;
        $this->as('hr')->postJson('/api/v1/assets', ['holder_employee_code' => $code] + $borrowed)->assertCreated()
            ->assertJsonPath('data.holder_employee_code', $code)
            ->assertJsonPath('data.assigned_at', '2027-03-10');

        $this->as('hr')->postJson('/api/v1/assets', ['company_id' => $this->companyB->id] + $body)->assertNotFound();
    }

    public function test_update_status_away_from_borrowed_clears_holder(): void
    {
        $held = $this->heldBy('emp');

        $this->as('hr')->patchJson("/api/v1/assets/{$held->id}", ['status' => 'retired', 'condition' => 'แบตเสื่อม'])->assertOk()
            ->assertJsonPath('data.status', 'retired')
            ->assertJsonPath('data.holder_employee_code', null)
            ->assertJsonPath('data.assigned_at', null);
        $this->as('hrB')->patchJson("/api/v1/assets/{$held->id}", ['name' => 'x'])->assertNotFound();
    }

    // ---------- ลบทรัพย์สิน (AD1–AD3 · 17 ธ.ค. 2569) ----------

    public function test_ad1_delete_asset_removes_decided_history_and_keeps_audit(): void
    {
        $target = $this->asset();
        // ประวัติที่ตัดสินแล้ว: ยืมแล้วคืน
        $borrowId = $this->request('emp', 'borrow', $target)->json('data.id');
        $this->as('hr')->postJson("/api/v1/approvals/asset/{$borrowId}/approve")->assertOk();
        $returnId = $this->request('emp', 'return', $target)->json('data.id');
        $this->as('hr')->postJson("/api/v1/approvals/asset/{$returnId}/approve", ['returned_status' => 'available'])->assertOk();
        // คำขอเปลี่ยนของชิ้นอื่นที่เลือกชิ้นนี้เป็นของแทน (ถูกปฏิเสธแล้ว) ต้องคงอยู่
        $other = $this->heldBy('lead');
        $replaceId = $this->request('lead', 'replace', $other, ['replacement_asset_id' => $target->id])->json('data.id');
        $this->as('hr')->postJson("/api/v1/approvals/asset/{$replaceId}/reject", ['comment' => 'ยังใช้งานได้'])->assertOk();

        $this->as('hr')->deleteJson("/api/v1/assets/{$target->id}")->assertOk()
            ->assertJsonPath('message', "ลบทรัพย์สิน {$target->asset_code} เรียบร้อยแล้ว");

        $this->assertNull(Asset::find($target->id));
        $this->assertSame(0, AssetRequest::whereIn('id', [$borrowId, $returnId])->count());
        $this->assertSame(0, ApprovalLog::where('request_type', ApprovalLog::TYPE_ASSET)->whereIn('request_id', [$borrowId, $returnId])->count());
        $this->assertNull(AssetRequest::find($replaceId)->replacement_asset_id);
        $this->assertTrue(ApprovalLog::for(ApprovalLog::TYPE_ASSET, $replaceId)->exists());

        $audit = AuditLog::where('target_table', 'ASSET')->where('target_id', $target->id)->where('action', 'delete')->sole();
        $this->assertSame($target->asset_code, $audit->old_values['asset_code']);
        $this->assertSame(2, $audit->old_values['request_history_deleted']);
    }

    public function test_ad2_cannot_delete_borrowed_or_pending_request_assets(): void
    {
        $held = $this->heldBy('emp');
        $this->as('hr')->deleteJson("/api/v1/assets/{$held->id}")->assertStatus(409)->assertJsonPath('code', 'ASSET_IN_USE');

        $pendingBorrow = $this->asset();
        $this->request('lead', 'borrow', $pendingBorrow)->assertCreated();
        $this->as('hr')->deleteJson("/api/v1/assets/{$pendingBorrow->id}")->assertStatus(409)->assertJsonPath('code', 'ASSET_HAS_PENDING_REQUEST');

        // ชิ้นที่ถูกขอเปลี่ยนเป็น ในคำขอที่ยังรออนุมัติ
        $replacement = $this->asset();
        $this->request('emp', 'replace', $held, ['replacement_asset_id' => $replacement->id])->assertCreated();
        $this->as('hr')->deleteJson("/api/v1/assets/{$replacement->id}")->assertStatus(409)->assertJsonPath('code', 'ASSET_HAS_PENDING_REQUEST');

        $this->assertSame(3, Asset::whereKey([$held->id, $pendingBorrow->id, $replacement->id])->count());
    }

    public function test_ad3_delete_permissions_and_company_scope(): void
    {
        $own = $this->asset();
        $otherCompany = $this->asset([], $this->companyB);

        foreach (['emp', 'lead'] as $key) {
            $this->as($key)->deleteJson("/api/v1/assets/{$own->id}")->assertForbidden();
        }
        $this->as('hrB')->deleteJson("/api/v1/assets/{$own->id}")->assertNotFound()->assertJsonPath('code', 'ASSET_NOT_FOUND');
        $this->as('hr')->deleteJson("/api/v1/assets/{$otherCompany->id}")->assertNotFound();
        $this->assertNotNull($own->fresh());

        $this->as('admin')->deleteJson("/api/v1/assets/{$own->id}")->assertOk();
        $this->as('sa')->deleteJson("/api/v1/assets/{$otherCompany->id}")->assertOk();
        $this->assertSame(0, Asset::whereKey([$own->id, $otherCompany->id])->count());
    }
}
