<?php

namespace Database\Seeders;

use App\Models\PatchNote;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;

/**
 * รายการอัปเดตระบบที่ทีมพัฒนาเพิ่ม (Feature 16 · ผู้ใช้เลือก 18 ธ.ค. 2569)
 * - เพิ่มรายการใหม่ต่อท้าย ENTRIES แล้วรัน `php artisan db:seed --class=PatchNoteSeeder`
 *   (บน server จริงให้รันเฉพาะ class นี้ ห้ามรัน DatabaseSeeder ทั้งชุด เพราะจะสร้างข้อมูลสมมติ)
 * - slug ห้ามซ้ำและห้ามเปลี่ยนหลังเผยแพร่ · รันซ้ำได้ รายการที่มี slug อยู่แล้วจะไม่ถูกเพิ่มหรือเขียนทับ
 *   (Super admin แก้ข้อความของรายการเหล่านี้ในหน้าอัปเดตระบบได้ และค่าที่แก้จะไม่ถูก seed ทับ)
 * - published_at เป็นเวลา Asia/Bangkok · null = เวลาที่รัน seed ครั้งแรก
 * - audience: personal (ทุก role เห็น) / admin (เฉพาะ SA, Admin, HR) · type และ menu ตาม PatchNote::TYPES / MENUS
 * - body 1 บรรทัดต่อ 1 ข้อ
 */
class PatchNoteSeeder extends Seeder
{
    /** @var list<array{slug: string, audience: string, type: string, menu: string, title: string, body: string, published_at: string|null}> */
    private const ENTRIES = [
        [
            'slug' => '2026-12-17-feedback-board',
            'audience' => PatchNote::PERSONAL,
            'type' => 'feature',
            'menu' => 'feedback',
            'title' => 'กระดานข้อเสนอแนะ',
            'body' => "เพิ่มเมนูกระดานข้อเสนอแนะสำหรับแจ้งปัญหา ขอฟีเจอร์ และเสนอการปรับหน้าจอ\nตอบกระทู้และติดตามสถานะการดำเนินการจากทีมผู้ดูแลได้",
            'published_at' => '2026-12-17 13:36',
        ],
        [
            'slug' => '2026-12-18-dashboard-team-status',
            'audience' => PatchNote::ADMIN,
            'type' => 'improvement',
            'menu' => 'dashboard',
            'title' => 'กดดูรายชื่อจากตารางสถานะรายทีมใน Dashboard',
            'body' => "ชิปสถานะของแต่ละทีม (ตรงเวลา สาย ขาดครึ่งเช้า ลา ยังไม่ลง) กดได้\nกดแล้วเปิดรายชื่อพนักงานของทีมในสถานะนั้นของวันที่ดู พร้อมเวลาเข้างาน",
            'published_at' => '2026-12-18 13:32',
        ],
        [
            'slug' => '2026-12-18-employee-popup-fixes',
            'audience' => PatchNote::ADMIN,
            'type' => 'fix',
            'menu' => 'employees',
            'title' => 'แก้ pop up พนักงานปิดเองและเพิ่มตัวเลือกที่อยู่',
            'body' => "ลากเมาส์ออกนอก pop up เพิ่มพนักงานหรือรายละเอียดพนักงานแล้ว pop up ไม่ปิดเองอีก\nฟอร์มแก้ไขข้อมูลพนักงานมีช่อง \"ใช้ที่อยู่เดียวกับที่อยู่ตามทะเบียนบ้าน\" เหมือนฟอร์มเพิ่มพนักงาน",
            'published_at' => '2026-12-18 13:46',
        ],
        [
            'slug' => '2026-12-18-organization-email-popups',
            'audience' => PatchNote::ADMIN,
            'type' => 'feature',
            'menu' => 'organization',
            'title' => 'อีเมลบริษัทและฟอร์มแบบ pop up ในหน้าองค์กร',
            'body' => "เพิ่มช่องอีเมลบริษัท (ไม่บังคับกรอก) และคอลัมน์อีเมลในตารางบริษัท\nฟอร์มเพิ่มและแก้ไขบริษัท ทีม ตำแหน่ง และจุด check in เปิดเป็น pop up\nแท็บจุด check in แสดงรายการจุดด้านบน แผนที่เต็มความกว้าง และเครื่องมือทดสอบใต้แผนที่",
            'published_at' => '2026-12-18 14:50',
        ],
        [
            'slug' => '2026-12-18-patch-notes',
            'audience' => PatchNote::PERSONAL,
            'type' => 'feature',
            'menu' => 'patch_notes',
            'title' => 'หน้าอัปเดตระบบ',
            'body' => "เพิ่มเมนูอัปเดตระบบ แสดงสิ่งที่แก้ไขหรือเพิ่ม พร้อมวันและเวลาที่อัปเดต\nตัวเลขบนเมนูบอกจำนวนอัปเดตที่ยังไม่ได้เปิดดู\nกรองตามประเภทงานและเมนูที่เกี่ยวข้องได้",
            'published_at' => null,
        ],
    ];

    public function run(): void
    {
        foreach (self::ENTRIES as $entry) {
            PatchNote::query()->firstOrCreate(['slug' => $entry['slug']], [
                'audience' => $entry['audience'],
                'type' => $entry['type'],
                'menu' => $entry['menu'],
                'title' => $entry['title'],
                'body' => $entry['body'],
                'published_at' => $entry['published_at'] !== null
                    ? Carbon::parse($entry['published_at'], config('app.timezone'))
                    : now()->startOfMinute(),
            ]);
        }
    }
}
