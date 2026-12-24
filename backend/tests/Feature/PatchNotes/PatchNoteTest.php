<?php

namespace Tests\Feature\PatchNotes;

use App\Models\AuditLog;
use App\Models\PatchNote;
use App\Models\PatchNoteRead;
use Database\Seeders\PatchNoteSeeder;
use Illuminate\Support\Carbon;
use Tests\Feature\Organization\OrganizationTestCase;

/**
 * Feature 16 · อัปเดตระบบ (test-plan PN1–PN7 · ผู้ใช้เลือก 18 ธ.ค. 2569)
 * อัปเดตส่วนตัวทุก role เห็น · อัปเดตของผู้ดูแลเฉพาะ SA, Admin, HR · SA เพิ่ม แก้ ลบ · การอ่านเก็บรายบัญชี
 */
class PatchNoteTest extends OrganizationTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2027-03-10 10:00:00', 'Asia/Bangkok'));
    }

    private function makeNote(array $values = []): PatchNote
    {
        return PatchNote::create(array_merge([
            'audience' => PatchNote::PERSONAL,
            'type' => 'feature',
            'menu' => 'attendance',
            'title' => 'ปรับหน้าลงเวลา',
            'body' => 'รายการที่ 1',
            'published_at' => now()->subHour(),
        ], $values));
    }

    private function validPayload(array $values = []): array
    {
        return array_merge([
            'audience' => 'admin',
            'type' => 'fix',
            'menu' => 'organization',
            'title' => '  แก้หน้าองค์กร  ',
            'body' => "- แก้ข้อ 1\n\n* แก้ข้อ 2\n3) แก้ข้อ 3",
        ], $values);
    }

    // ---------- PN1 มุมมองส่วนตัว ----------

    public function test_pn1_personal_scope_shows_only_published_personal_notes_for_every_role(): void
    {
        $older = $this->makeNote(['title' => 'เก่า', 'published_at' => now()->subDays(2)]);
        $newer = $this->makeNote(['title' => 'ใหม่', 'type' => 'fix', 'menu' => 'leave', 'body' => "- ข้อแรก\n\n• ข้อสอง"]);
        $this->makeNote(['title' => 'ของผู้ดูแล', 'audience' => PatchNote::ADMIN]);
        $this->makeNote(['title' => 'ตั้งเวลาไว้', 'published_at' => now()->addDay()]);

        // Employee บริษัท B เห็นรายการเดียวกัน (ใช้ร่วมกัน 2 บริษัท) เรียงใหม่ไปเก่า และไม่เห็นของผู้ดูแลหรือที่ยังไม่ถึงเวลา
        $this->as('empB')->getJson('/api/v1/patch-notes')->assertOk()
            ->assertJsonPath('meta.total', 2)
            ->assertJsonPath('data.0.id', $newer->id)
            ->assertJsonPath('data.0.items', ['ข้อแรก', 'ข้อสอง'])
            ->assertJsonPath('data.0.is_read', false)
            ->assertJsonPath('data.0.is_scheduled', false)
            ->assertJsonPath('data.0.published_at', now()->subHour()->toIso8601String())
            ->assertJsonPath('data.1.id', $older->id)
            ->assertJsonPath('meta.unread', 2)
            ->assertJsonPath('meta.can_manage', false)
            ->assertJsonPath('meta.counts', ['all' => 2, 'feature' => 1, 'improvement' => 0, 'fix' => 1]);

        // HR ในมุมมองส่วนตัวก็เห็นเฉพาะอัปเดตส่วนตัว
        $this->as('hr')->getJson('/api/v1/patch-notes?scope=personal')->assertOk()->assertJsonPath('meta.total', 2);

        // Employee และ Lead ขอดูอัปเดตของผู้ดูแลไม่ได้
        $this->as('emp')->getJson('/api/v1/patch-notes?scope=all')->assertStatus(403)->assertJsonPath('code', 'FORBIDDEN');
        $this->as('lead')->getJson('/api/v1/patch-notes?scope=all')->assertStatus(403);
        // ล้างสถานะ login ของคำขอก่อนหน้าในเทสต์เดียวกัน
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/v1/patch-notes')->assertUnauthorized()->assertJsonPath('code', 'UNAUTHENTICATED');
    }

    // ---------- PN2 มุมมองผู้ดูแลและตัวกรอง ----------

    public function test_pn2_staff_scope_shows_all_audiences_with_filters_and_only_sa_sees_scheduled(): void
    {
        $this->makeNote(['type' => 'feature', 'menu' => 'leave']);
        $adminFix = $this->makeNote(['audience' => PatchNote::ADMIN, 'type' => 'fix', 'menu' => 'organization']);
        $this->makeNote(['audience' => PatchNote::ADMIN, 'type' => 'improvement', 'menu' => 'organization']);
        $scheduled = $this->makeNote(['audience' => PatchNote::ADMIN, 'published_at' => now()->addDays(3)]);

        foreach (['hr', 'hrB', 'admin'] as $key) {
            $this->as($key)->getJson('/api/v1/patch-notes?scope=all')->assertOk()
                ->assertJsonPath('meta.total', 3)
                ->assertJsonPath('meta.unread', 3);
        }

        // กรองกลุ่มผู้ใช้และเมนู · ตัวนับไม่กรองประเภท
        $this->as('hr')->getJson('/api/v1/patch-notes?scope=all&audience=admin&type=fix')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $adminFix->id)
            ->assertJsonPath('meta.counts', ['all' => 2, 'feature' => 0, 'improvement' => 1, 'fix' => 1]);
        $this->as('hr')->getJson('/api/v1/patch-notes?scope=all&menu=leave')->assertOk()->assertJsonCount(1, 'data');
        $this->as('hr')->getJson('/api/v1/patch-notes?scope=all&type=hotfix')->assertStatus(422)->assertJsonPath('code', 'VALIDATION_FAILED');
        $this->as('hr')->getJson('/api/v1/patch-notes?menu=unknown')->assertStatus(422);

        // SA เห็นรายการที่ตั้งเวลาไว้พร้อมป้าย แต่ไม่นับเป็นรายการใหม่
        $this->as('sa')->getJson('/api/v1/patch-notes?scope=all')->assertOk()
            ->assertJsonPath('meta.total', 4)
            ->assertJsonPath('meta.unread', 3)
            ->assertJsonPath('meta.can_manage', true)
            ->assertJsonPath('data.0.id', $scheduled->id)
            ->assertJsonPath('data.0.is_scheduled', true);
    }

    // ---------- PN3 ตัวเลขรายการใหม่และการอ่าน ----------

    public function test_pn3_unread_counts_are_per_account_and_marking_read_follows_scope(): void
    {
        $this->makeNote();
        $this->makeNote(['audience' => PatchNote::ADMIN]);
        $this->makeNote(['audience' => PatchNote::ADMIN, 'published_at' => now()->addHour()]);

        $this->as('emp')->getJson('/api/v1/patch-notes/unread-count')->assertOk()
            ->assertExactJson(['data' => ['personal' => 1, 'all' => null]]);
        $this->as('hr')->getJson('/api/v1/patch-notes/unread-count')->assertOk()
            ->assertExactJson(['data' => ['personal' => 1, 'all' => 2]]);

        // HR เปิดหน้าในมุมมองส่วนตัว: อ่านเฉพาะอัปเดตส่วนตัว อัปเดตของผู้ดูแลยังนับเป็นรายการใหม่
        $this->as('hr')->postJson('/api/v1/patch-notes/read', ['scope' => 'personal'])->assertOk()
            ->assertExactJson(['data' => ['personal' => 0, 'all' => 1]]);
        $this->as('hr')->getJson('/api/v1/patch-notes?scope=all')->assertOk()
            ->assertJsonPath('data.0.is_read', false)
            ->assertJsonPath('data.1.is_read', true);
        // เปิดซ้ำไม่เพิ่มแถวการอ่านซ้ำ
        $this->as('hr')->postJson('/api/v1/patch-notes/read', ['scope' => 'all'])->assertOk()
            ->assertExactJson(['data' => ['personal' => 0, 'all' => 0]]);
        $this->as('hr')->postJson('/api/v1/patch-notes/read', ['scope' => 'all'])->assertOk();
        $this->assertSame(2, PatchNoteRead::query()->where('user_id', $this->users['hr']->id)->count());

        // บัญชีอื่นยังไม่ได้อ่าน · รายการที่ตั้งเวลาไว้นับเมื่อถึงเวลา
        $this->as('admin')->getJson('/api/v1/patch-notes/unread-count')->assertExactJson(['data' => ['personal' => 1, 'all' => 2]]);
        $this->travel(2)->hours();
        $this->as('hr')->getJson('/api/v1/patch-notes/unread-count')->assertExactJson(['data' => ['personal' => 0, 'all' => 1]]);

        // Employee ทำเครื่องหมายอ่านอัปเดตของผู้ดูแลไม่ได้ แต่อ่านของตนได้
        $this->as('emp')->postJson('/api/v1/patch-notes/read', ['scope' => 'all'])->assertStatus(403);
        $this->as('emp')->postJson('/api/v1/patch-notes/read')->assertOk()
            ->assertExactJson(['data' => ['personal' => 0, 'all' => null]]);
    }

    // ---------- PN4 Super admin เพิ่ม ----------

    public function test_pn4_super_admin_creates_note_with_trimmed_text_default_time_and_audit(): void
    {
        $res = $this->as('sa')->postJson('/api/v1/patch-notes', $this->validPayload())->assertCreated()
            ->assertJsonPath('data.title', 'แก้หน้าองค์กร')
            ->assertJsonPath('data.items', ['แก้ข้อ 1', 'แก้ข้อ 2', 'แก้ข้อ 3'])
            ->assertJsonPath('data.published_at', now()->startOfMinute()->toIso8601String())
            ->assertJsonPath('data.is_seeded', false);
        $id = $res->json('data.id');
        $this->assertSame($this->users['sa']->id, PatchNote::find($id)->author_id);
        $this->assertTrue(AuditLog::query()->where(['target_table' => 'PATCH_NOTE', 'target_id' => $id, 'action' => 'create'])->exists());

        // ตั้งเวลาเผยแพร่ล่วงหน้า (ตีความเป็นเวลา Asia/Bangkok)
        $this->as('sa')->postJson('/api/v1/patch-notes', $this->validPayload(['published_at' => '2027-03-11T08:30']))->assertCreated()
            ->assertJsonPath('data.published_at', '2027-03-11T08:30:00+07:00')
            ->assertJsonPath('data.is_scheduled', true);

        foreach ([
            ['audience' => 'everyone'],
            ['type' => 'hotfix'],
            ['menu' => 'unknown'],
            ['title' => '   '],
            ['body' => ''],
            ['title' => str_repeat('ก', 201)],
            ['published_at' => 'not-a-date'],
        ] as $bad) {
            $this->as('sa')->postJson('/api/v1/patch-notes', $this->validPayload($bad))
                ->assertStatus(422)->assertJsonPath('code', 'VALIDATION_FAILED');
        }
        $this->assertSame(2, PatchNote::count());

        // หน้าจอไม่ส่งกลุ่มผู้ใช้ ประเภท และเมนูแล้ว (24 ธ.ค. 2569): บันทึกค่าเริ่มต้น ทุกคนเห็น
        $this->as('sa')->postJson('/api/v1/patch-notes', ['title' => 'ไม่จำแนก', 'body' => 'ข้อ 1'])->assertCreated()
            ->assertJsonPath('data.audience', PatchNote::PERSONAL)
            ->assertJsonPath('data.type', PatchNote::DEFAULT_TYPE)
            ->assertJsonPath('data.menu', PatchNote::DEFAULT_MENU);
    }

    // ---------- PN5 role อื่นจัดการไม่ได้ ----------

    public function test_pn5_only_super_admin_can_create_update_or_delete(): void
    {
        $note = $this->makeNote();
        foreach (['admin', 'hr', 'lead', 'emp'] as $key) {
            $this->as($key)->postJson('/api/v1/patch-notes', $this->validPayload())->assertStatus(403)->assertJsonPath('code', 'FORBIDDEN');
            $this->as($key)->putJson("/api/v1/patch-notes/{$note->id}", $this->validPayload())->assertStatus(403);
            $this->as($key)->deleteJson("/api/v1/patch-notes/{$note->id}")->assertStatus(403);
        }
        $this->assertSame(1, PatchNote::count());
        $this->assertSame('ปรับหน้าลงเวลา', $note->fresh()->title);
    }

    // ---------- PN6 Super admin แก้และลบ ----------

    public function test_pn6_super_admin_updates_logging_changed_fields_and_deletes_with_reads(): void
    {
        $note = $this->makeNote(['published_at' => Carbon::parse('2027-03-09 09:00:00', 'Asia/Bangkok')]);
        PatchNoteRead::create(['patch_note_id' => $note->id, 'user_id' => $this->users['emp']->id, 'read_at' => now()]);

        $this->as('sa')->putJson("/api/v1/patch-notes/{$note->id}", [
            // ไม่ส่งกลุ่มผู้ใช้ ประเภท และเมนู (หน้าจอไม่จำแนกแล้ว): คงค่าเดิมและไม่ถูกบันทึกใน AUDIT_LOG
            'title' => 'ปรับหน้าลงเวลา (แก้ไข)',
            'body' => 'รายการที่ 1',
            'published_at' => '2027-03-09 09:00',
        ])->assertOk()->assertJsonPath('data.title', 'ปรับหน้าลงเวลา (แก้ไข)')
            ->assertJsonPath('data.type', 'feature')->assertJsonPath('data.menu', 'attendance');

        $log = AuditLog::query()->where(['target_table' => 'PATCH_NOTE', 'target_id' => $note->id, 'action' => 'update'])->sole();
        $this->assertSame(['title' => 'ปรับหน้าลงเวลา'], $log->old_values);
        $this->assertSame(['title' => 'ปรับหน้าลงเวลา (แก้ไข)'], $log->new_values);
        // การแก้ไขไม่ทำให้กลับเป็นรายการใหม่ของผู้ที่อ่านแล้ว
        $this->as('emp')->getJson('/api/v1/patch-notes/unread-count')->assertJsonPath('data.personal', 0);

        // แก้โดยไม่ส่งวันเวลา: คงวันเวลาเดิม ไม่เลื่อนเป็นเวลาปัจจุบัน
        $this->as('sa')->putJson("/api/v1/patch-notes/{$note->id}", $this->validPayload(['audience' => 'personal']))->assertOk()
            ->assertJsonPath('data.published_at', '2027-03-09T09:00:00+07:00');

        // แก้อัปเดตเดิมของผู้ดูแลโดยไม่ส่งกลุ่มผู้ใช้: พนักงานยังไม่เห็น
        $adminNote = $this->makeNote(['audience' => PatchNote::ADMIN, 'title' => 'ของผู้ดูแล']);
        $this->as('sa')->putJson("/api/v1/patch-notes/{$adminNote->id}", ['title' => 'ของผู้ดูแล (แก้ไข)', 'body' => 'ข้อ 1'])->assertOk()
            ->assertJsonPath('data.audience', PatchNote::ADMIN);
        $this->as('emp')->getJson('/api/v1/patch-notes')->assertOk()->assertJsonPath('meta.total', 1);

        $this->as('sa')->putJson('/api/v1/patch-notes/99999', $this->validPayload())->assertStatus(404)->assertJsonPath('code', 'PATCH_NOTE_NOT_FOUND');

        $this->as('sa')->deleteJson("/api/v1/patch-notes/{$note->id}")->assertOk();
        $this->assertNull(PatchNote::find($note->id));
        $this->assertSame(0, PatchNoteRead::count());
        $deleted = AuditLog::query()->where(['target_table' => 'PATCH_NOTE', 'target_id' => $note->id, 'action' => 'delete'])->sole();
        $this->assertSame('แก้หน้าองค์กร', $deleted->old_values['title']);
        $this->as('sa')->deleteJson("/api/v1/patch-notes/{$note->id}")->assertStatus(404);
    }

    // ---------- PN7 รายการจากทีมพัฒนา (seeder) ----------

    public function test_pn7_seeder_is_idempotent_and_keeps_super_admin_edits(): void
    {
        $this->seed(PatchNoteSeeder::class);
        $total = PatchNote::count();
        $this->assertGreaterThan(0, $total);
        $this->assertSame($total, PatchNote::query()->whereNotNull('slug')->count());

        $seeded = PatchNote::query()->whereNotNull('slug')->orderBy('id')->first();
        $this->as('sa')->putJson("/api/v1/patch-notes/{$seeded->id}", [
            'audience' => $seeded->audience,
            'type' => $seeded->type,
            'menu' => $seeded->menu,
            'title' => 'หัวข้อที่ SA แก้',
            'body' => $seeded->body,
            'published_at' => $seeded->published_at->format('Y-m-d H:i'),
        ])->assertOk()->assertJsonPath('data.is_seeded', true);

        $this->seed(PatchNoteSeeder::class);
        $this->assertSame($total, PatchNote::count());
        $this->assertSame('หัวข้อที่ SA แก้', $seeded->fresh()->title);

        // ทุกรายการใน seeder ใช้ค่าที่ระบบรับได้
        foreach (PatchNote::all() as $note) {
            $this->assertContains($note->audience, PatchNote::AUDIENCES);
            $this->assertContains($note->type, PatchNote::TYPES);
            $this->assertContains($note->menu, PatchNote::MENUS);
        }
    }
}
