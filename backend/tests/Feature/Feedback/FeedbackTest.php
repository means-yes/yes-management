<?php

namespace Tests\Feature\Feedback;

use App\Models\AuditLog;
use App\Models\FeedbackPost;
use App\Models\FeedbackReply;
use Illuminate\Support\Carbon;
use Tests\Feature\Organization\OrganizationTestCase;

/**
 * Feature 15 · กระดานข้อเสนอแนะ (test-plan FB1–FB9 · ผู้ดูแลโครงการตัดสิน 17 ธ.ค. 2569 · FB9 ตัวเลขยังไม่อ่าน 21 ธ.ค. 2569)
 * กระดานเดียวทั้ง 2 บริษัท · ผู้ดูแล = Super admin, Admin, HR · ลบจริงพร้อมคำตอบและบันทึก AUDIT_LOG
 */
class FeedbackTest extends OrganizationTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2027-03-10 10:00:00', 'Asia/Bangkok'));
    }

    private function makePost(string $key, array $values = []): FeedbackPost
    {
        // forceCreate: กำหนด created_at / updated_at ของข้อมูลทดสอบได้ (ไม่อยู่ใน $fillable)
        return FeedbackPost::forceCreate(array_merge([
            'author_id' => $this->users[$key]->id,
            'category' => 'bug',
            'status' => FeedbackPost::OPEN,
            'is_pinned' => false,
            'title' => 'ปุ่มบันทึกไม่ตอบสนอง',
            'body' => 'กดแล้วไม่มีอะไรเกิดขึ้น',
        ], $values));
    }

    private function reply(string $key, FeedbackPost $post, string $body = 'พบเหมือนกัน'): FeedbackReply
    {
        return $post->replies()->create(['author_id' => $this->users[$key]->id, 'body' => $body]);
    }

    // ---------- FB1 รายการ ----------

    public function test_fb1_board_is_shared_across_companies_with_pinned_first_and_status_counts(): void
    {
        $old = $this->makePost('emp', ['title' => 'กระทู้เก่า', 'created_at' => now()->subDays(3)]);
        $pinned = $this->makePost('admin', ['title' => 'ประกาศ', 'category' => 'general', 'is_pinned' => true, 'created_at' => now()->subDays(5)]);
        $newB = $this->makePost('empB', ['title' => 'จากบริษัทบี', 'status' => FeedbackPost::RESOLVED, 'created_at' => now()->subDay()]);
        $this->reply('hr', $newB);

        // พนักงานบริษัทบีเห็นกระทู้ของบริษัทเอด้วย (กระดานใช้ร่วมกัน) · ปักหมุดก่อน แล้วเรียงจากใหม่ไปเก่า
        $this->as('empB')->getJson('/api/v1/feedback')->assertOk()
            ->assertJsonPath('meta.total', 3)
            ->assertJsonPath('data.0.id', $pinned->id)
            ->assertJsonPath('data.1.id', $newB->id)
            ->assertJsonPath('data.1.replies_count', 1)
            ->assertJsonPath('data.1.is_owner', true)
            ->assertJsonPath('data.1.author.company_name', $this->companyB->name)
            ->assertJsonPath('data.2.id', $old->id)
            ->assertJsonPath('data.2.is_owner', false)
            ->assertJsonPath('meta.counts', ['all' => 3, 'open' => 2, 'in_progress' => 0, 'resolved' => 1, 'closed' => 0, 'unread' => 2]);

        // ตัวนับไม่กรองสถานะ แต่กรองหมวดหมู่ · unread (FB9) ไม่กรองหมวดหมู่
        $this->as('emp')->getJson('/api/v1/feedback?status=resolved')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('meta.counts.all', 3);
        $this->as('emp')->getJson('/api/v1/feedback?category=general')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('meta.counts', ['all' => 1, 'open' => 1, 'in_progress' => 0, 'resolved' => 0, 'closed' => 0, 'unread' => 2]);
        $this->as('emp')->getJson('/api/v1/feedback?status=archived')->assertStatus(422)->assertJsonPath('code', 'VALIDATION_FAILED');
    }

    public function test_fb1_search_matches_title_body_and_author_name_and_paginates(): void
    {
        $this->setGender('empB', 'female');
        $byName = $this->makePost('empB', ['title' => 'หัวข้อทั่วไป', 'body' => 'รายละเอียดทั่วไป']);
        $byBody = $this->makePost('emp', ['title' => 'อื่น ๆ', 'body' => 'หน้าลงเวลาโหลดช้า']);
        $this->makePost('emp', ['title' => '50%_off', 'body' => 'ไม่เกี่ยว']);

        $this->as('emp')->getJson('/api/v1/feedback?q=empB')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $byName->id)
            ->assertJsonPath('data.0.author.full_name', 'นางสาวสมมติ empB');
        $this->as('emp')->getJson('/api/v1/feedback?q='.urlencode('โหลดช้า'))->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $byBody->id);
        // % และ _ ในคำค้นเป็นตัวอักษรธรรมดา ไม่ใช่ wildcard
        $this->as('emp')->getJson('/api/v1/feedback?q='.urlencode('%_'))->assertOk()->assertJsonCount(1, 'data');

        $this->as('emp')->getJson('/api/v1/feedback?per_page=2&page=2')->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('meta.current_page', 2)
            ->assertJsonPath('meta.last_page', 2)
            ->assertJsonPath('meta.per_page', 2);
        $this->as('emp')->getJson('/api/v1/feedback?per_page=51')->assertStatus(422);
    }

    // ---------- FB2 ตั้งกระทู้ ----------

    public function test_fb2_any_role_creates_open_post_and_input_is_validated(): void
    {
        $this->as('lead')->postJson('/api/v1/feedback', ['category' => 'feature', 'title' => '  ขอตัวกรองใหม่  ', 'body' => ' รายละเอียด '])
            ->assertCreated()
            ->assertJsonPath('data.status', 'open')
            ->assertJsonPath('data.is_pinned', false)
            ->assertJsonPath('data.title', 'ขอตัวกรองใหม่')
            ->assertJsonPath('data.body', 'รายละเอียด')
            ->assertJsonPath('data.author.id', $this->users['lead']->id)
            ->assertJsonPath('data.author.role', 'LEAD')
            ->assertJsonPath('data.is_owner', true)
            ->assertJsonPath('data.replies_count', 0)
            ->assertJsonPath('data.created_at', '2027-03-10T10:00:00+07:00');

        $this->as('emp')->postJson('/api/v1/feedback', ['category' => 'other', 'title' => 'ก', 'body' => 'ข'])
            ->assertStatus(422)->assertJsonValidationErrors('category');
        $this->as('emp')->postJson('/api/v1/feedback', ['category' => 'bug', 'title' => str_repeat('ก', 201), 'body' => 'ข'])
            ->assertStatus(422)->assertJsonValidationErrors('title');
        $this->as('emp')->postJson('/api/v1/feedback', ['category' => 'bug', 'title' => 'หัวข้อ', 'body' => '   '])
            ->assertStatus(422)->assertJsonPath('code', 'VALIDATION_FAILED')->assertJsonValidationErrors('body');
        $this->assertSame(1, FeedbackPost::count());

        // หน้าจอไม่ส่งหมวดหมู่แล้ว (24 ธ.ค. 2569): ไม่ส่งหรือส่ง null บันทึกเป็น general
        $this->as('emp')->postJson('/api/v1/feedback', ['title' => 'ไม่มีหมวด', 'body' => 'ข'])
            ->assertCreated()->assertJsonPath('data.category', 'general');
        $this->as('emp')->postJson('/api/v1/feedback', ['category' => null, 'title' => 'หมวดว่าง', 'body' => 'ข'])
            ->assertCreated()->assertJsonPath('data.category', 'general');

        // ยังไม่เข้าสู่ระบบ (ล้างผู้ใช้ที่ actingAs ไว้ก่อนหน้า)
        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $this->getJson('/api/v1/feedback')->assertUnauthorized();
    }

    // ---------- FB3 รายละเอียด ----------

    public function test_fb3_detail_returns_replies_oldest_first_with_pagination(): void
    {
        $post = $this->makePost('emp');
        $first = $this->reply('hrB', $post, 'คำตอบแรก');
        $this->reply('emp', $post, 'คำตอบที่สอง');
        $third = $this->reply('admin', $post, 'คำตอบที่สาม');

        $this->as('empB')->getJson("/api/v1/feedback/{$post->id}?replies_per_page=2")->assertOk()
            ->assertJsonPath('data.id', $post->id)
            ->assertJsonPath('data.replies_count', 3)
            ->assertJsonPath('replies.data.0.id', $first->id)
            ->assertJsonPath('replies.data.0.feedback_id', $post->id)
            ->assertJsonPath('replies.data.0.author.role', 'HR')
            ->assertJsonPath('replies.meta.total', 3)
            ->assertJsonPath('replies.meta.last_page', 2);
        $this->as('hrB')->getJson("/api/v1/feedback/{$post->id}?replies_per_page=2&replies_page=2")->assertOk()
            ->assertJsonCount(1, 'replies.data')
            ->assertJsonPath('replies.data.0.id', $third->id)
            ->assertJsonPath('replies.data.0.is_owner', false);

        $this->as('emp')->getJson('/api/v1/feedback/99999')->assertNotFound()->assertJsonPath('code', 'FEEDBACK_NOT_FOUND');
    }

    // ---------- FB4 ตอบ ----------

    public function test_fb4_reply_updates_activity_and_closed_post_accepts_moderators_only(): void
    {
        $post = $this->makePost('emp', ['created_at' => now()->subDay(), 'updated_at' => now()->subDay()]);

        $this->as('empB')->postJson("/api/v1/feedback/{$post->id}/replies", ['body' => '  ยืนยันว่าพบ  '])->assertCreated()
            ->assertJsonPath('data.body', 'ยืนยันว่าพบ')
            ->assertJsonPath('data.is_owner', true)
            ->assertJsonPath('data.author.company_name', $this->companyB->name);
        $this->assertSame('2027-03-10 10:00:00', $post->fresh()->updated_at->format('Y-m-d H:i:s'));
        $this->as('emp')->postJson("/api/v1/feedback/{$post->id}/replies", ['body' => '  '])->assertStatus(422);

        $post->update(['status' => FeedbackPost::CLOSED]);
        foreach (['emp', 'lead', 'empB'] as $key) {
            $this->as($key)->postJson("/api/v1/feedback/{$post->id}/replies", ['body' => 'ขอเพิ่มเติม'])
                ->assertStatus(409)->assertJsonPath('code', 'FEEDBACK_CLOSED');
        }
        foreach (['hrB', 'admin', 'sa'] as $key) {
            $this->as($key)->postJson("/api/v1/feedback/{$post->id}/replies", ['body' => "สรุปจาก {$key}"])->assertCreated();
        }
        $this->assertSame(4, $post->replies()->count());
        $this->as('emp')->postJson('/api/v1/feedback/99999/replies', ['body' => 'ก'])->assertNotFound();
    }

    // ---------- FB5 เปลี่ยนสถานะและปักหมุด ----------

    public function test_fb5_only_sa_admin_hr_change_status_or_pin_across_companies_with_audit(): void
    {
        $post = $this->makePost('emp');

        foreach (['emp', 'lead', 'empB'] as $key) {
            $this->as($key)->patchJson("/api/v1/feedback/{$post->id}", ['status' => 'resolved'])
                ->assertForbidden()->assertJsonPath('code', 'FORBIDDEN');
        }
        // เจ้าของกระทู้ที่ไม่ใช่ผู้ดูแลก็เปลี่ยนสถานะไม่ได้
        $this->assertSame(FeedbackPost::OPEN, $post->fresh()->status);

        // HR บริษัทบีจัดการกระทู้ของพนักงานบริษัทเอได้ (กระดานใช้ร่วมกัน)
        $this->as('hrB')->patchJson("/api/v1/feedback/{$post->id}", ['status' => 'in_progress'])->assertOk()
            ->assertJsonPath('data.status', 'in_progress');
        $this->as('admin')->patchJson("/api/v1/feedback/{$post->id}", ['is_pinned' => true])->assertOk()
            ->assertJsonPath('data.is_pinned', true)->assertJsonPath('data.status', 'in_progress');
        $this->as('sa')->patchJson("/api/v1/feedback/{$post->id}", ['status' => 'closed', 'is_pinned' => false])->assertOk();

        $logs = AuditLog::where('target_table', 'FEEDBACK_POST')->where('target_id', $post->id)->orderBy('id')->get();
        $this->assertCount(3, $logs);
        $this->assertSame(['status' => 'open'], $logs[0]->old_values);
        $this->assertSame(['status' => 'in_progress'], $logs[0]->new_values);
        $this->assertSame($this->users['hrB']->id, $logs[0]->user_id);
        $this->assertSame($this->companyA->id, $logs[0]->company_id);
        $this->assertSame(['is_pinned' => true], $logs[1]->new_values);

        // ค่าเดิมซ้ำไม่บันทึก AUDIT_LOG เพิ่ม
        $this->as('hr')->patchJson("/api/v1/feedback/{$post->id}", ['status' => 'closed'])->assertOk();
        $this->assertSame(3, AuditLog::where('target_table', 'FEEDBACK_POST')->count());

        $this->as('hr')->patchJson("/api/v1/feedback/{$post->id}", ['status' => 'archived'])->assertStatus(422);
        $this->as('hr')->patchJson("/api/v1/feedback/{$post->id}", [])->assertStatus(422)->assertJsonPath('code', 'VALIDATION_FAILED');
        $this->as('hr')->patchJson('/api/v1/feedback/99999', ['status' => 'closed'])->assertNotFound();
    }

    // ---------- FB6 ลบกระทู้ ----------

    public function test_fb6_owner_or_moderator_hard_deletes_post_with_replies_and_audit(): void
    {
        $post = $this->makePost('emp');
        $this->reply('empB', $post, 'คำตอบจากบริษัทบี');
        $this->reply('hr', $post, 'รับเรื่องแล้ว');

        $this->as('lead')->deleteJson("/api/v1/feedback/{$post->id}")->assertForbidden()->assertJsonPath('code', 'FORBIDDEN');
        $this->as('empB')->deleteJson("/api/v1/feedback/{$post->id}")->assertForbidden();
        $this->assertSame(2, FeedbackReply::count());

        $this->as('emp')->deleteJson("/api/v1/feedback/{$post->id}")->assertOk()->assertJsonPath('message', 'ลบกระทู้เรียบร้อยแล้ว');
        $this->assertSame(0, FeedbackPost::count());
        $this->assertSame(0, FeedbackReply::count());

        $log = AuditLog::where('target_table', 'FEEDBACK_POST')->where('action', 'delete')->sole();
        $this->assertSame($post->id, $log->target_id);
        $this->assertSame('ปุ่มบันทึกไม่ตอบสนอง', $log->old_values['title']);
        $this->assertSame('กดแล้วไม่มีอะไรเกิดขึ้น', $log->old_values['body']);
        $this->assertSame(['คำตอบจากบริษัทบี', 'รับเรื่องแล้ว'], array_column($log->old_values['replies'], 'body'));
        $this->assertSame($this->companyA->id, $log->company_id);

        // ผู้ดูแลบริษัทอื่นลบกระทู้ของผู้อื่นได้
        $other = $this->makePost('emp');
        $this->as('hrB')->deleteJson("/api/v1/feedback/{$other->id}")->assertOk();
        $this->as('hrB')->deleteJson("/api/v1/feedback/{$other->id}")->assertNotFound()->assertJsonPath('code', 'FEEDBACK_NOT_FOUND');
    }

    // ---------- FB7 ลบคำตอบ ----------

    public function test_fb7_owner_or_moderator_deletes_reply_with_audit(): void
    {
        $post = $this->makePost('emp');
        $mine = $this->reply('lead', $post, 'ของหัวหน้าทีม');
        $other = $this->reply('empB', $post, 'ของบริษัทบี');

        // เจ้าของกระทู้ลบคำตอบของคนอื่นไม่ได้ (เฉพาะผู้ดูแล)
        $this->as('emp')->deleteJson("/api/v1/feedback/replies/{$other->id}")->assertForbidden();
        $this->as('lead')->deleteJson("/api/v1/feedback/replies/{$mine->id}")->assertOk()->assertJsonPath('message', 'ลบคำตอบเรียบร้อยแล้ว');
        $this->as('admin')->deleteJson("/api/v1/feedback/replies/{$other->id}")->assertOk();
        $this->assertSame(0, FeedbackReply::count());
        $this->assertSame(1, FeedbackPost::count());

        $logs = AuditLog::where('target_table', 'FEEDBACK_REPLY')->orderBy('id')->get();
        $this->assertCount(2, $logs);
        $this->assertSame('ของบริษัทบี', $logs[1]->old_values['body']);
        $this->assertSame($this->companyB->id, $logs[1]->company_id);

        $this->as('admin')->deleteJson("/api/v1/feedback/replies/{$other->id}")->assertNotFound()->assertJsonPath('code', 'FEEDBACK_REPLY_NOT_FOUND');
    }

    // ---------- FB8 บัญชีผู้เขียนถูกลบ ----------

    public function test_fb8_post_and_reply_remain_when_author_account_is_deleted(): void
    {
        $post = $this->makePost('empB');
        $reply = $this->reply('empB', $post);
        $this->users['empB']->delete();

        $this->as('emp')->getJson("/api/v1/feedback/{$post->id}")->assertOk()
            ->assertJsonPath('data.author', null)
            ->assertJsonPath('data.is_owner', false)
            ->assertJsonPath('replies.data.0.id', $reply->id)
            ->assertJsonPath('replies.data.0.author', null);
        // ไม่มีเจ้าของแล้ว ผู้ดูแลจึงลบได้คนเดียว
        $this->as('emp')->deleteJson("/api/v1/feedback/{$post->id}")->assertForbidden();
        $this->as('hr')->deleteJson("/api/v1/feedback/{$post->id}")->assertOk();
    }

    // ---------- FB9 ตัวเลขบนเมนู: กระทู้ open ที่ยังไม่อ่าน (ผู้ใช้สั่ง 21 ธ.ค. 2569) ----------

    public function test_fb9_unread_counts_open_posts_not_yet_opened_and_stays_read_after_new_replies(): void
    {
        $post = $this->makePost('emp');
        $this->makePost('emp', ['status' => FeedbackPost::RESOLVED]);
        $this->as('hr')->getJson('/api/v1/feedback')->assertOk()
            ->assertJsonPath('meta.counts.unread', 1)
            ->assertJsonPath('data.0.is_read', false);

        // เปิดอ่านแล้วไม่นับอีก แม้มีคำตอบใหม่ · เปิดซ้ำไม่เพิ่มแถว · บัญชีอื่นยังนับของตน
        $this->as('hr')->getJson("/api/v1/feedback/{$post->id}")->assertOk();
        $this->reply('emp', $post, 'ขอติดตามด้วย');
        $this->as('hr')->getJson("/api/v1/feedback/{$post->id}")->assertOk();
        $this->as('hr')->getJson('/api/v1/feedback')->assertJsonPath('meta.counts.unread', 0)
            ->assertJsonPath('data.1.is_read', true);
        $this->assertSame(1, $post->reads()->where('user_id', $this->users['hr']->id)->count());
        $this->as('admin')->getJson('/api/v1/feedback')->assertJsonPath('meta.counts.unread', 1);

        // ผู้ตั้งกระทู้ถือว่าอ่านแล้ว · บัญชีอื่นเห็นเป็นกระทู้ใหม่ที่ยังไม่อ่าน
        $this->as('lead')->postJson('/api/v1/feedback', ['category' => 'ui', 'title' => 'ขอโหมดมืด', 'body' => 'ใช้กลางคืนแล้วแสบตา'])->assertCreated();
        $this->as('lead')->getJson('/api/v1/feedback')->assertJsonPath('meta.counts.unread', 1);
        $this->as('hr')->getJson('/api/v1/feedback')->assertJsonPath('meta.counts.unread', 1);

        // เปิดหน้าข้อเสนอแนะ (POST /feedback/read) = อ่านทุกกระทู้ ไม่ต้องเปิดทีละกระทู้ · เรียกซ้ำได้ · ไม่กระทบบัญชีอื่น
        $this->as('admin')->postJson('/api/v1/feedback/read')->assertOk()->assertJsonPath('data.unread', 0);
        $this->as('admin')->postJson('/api/v1/feedback/read')->assertOk();
        $this->as('admin')->getJson('/api/v1/feedback')->assertJsonPath('meta.counts.unread', 0);
        $this->as('hr')->getJson('/api/v1/feedback')->assertJsonPath('meta.counts.unread', 1);
        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $this->postJson('/api/v1/feedback/read')->assertUnauthorized();
    }
}
