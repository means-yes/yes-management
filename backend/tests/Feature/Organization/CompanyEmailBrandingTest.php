<?php

namespace Tests\Feature\Organization;

use App\Models\AuditLog;
use App\Models\Company;
use App\Models\CompanyLogo;
use App\Models\Employment;
use App\Models\Probation;
use App\Models\ResignationRequest;
use App\Models\User;
use App\Notifications\AccountSetupNotification;
use App\Notifications\InternshipDueNotification;
use App\Notifications\PasswordChangedNotification;
use App\Notifications\ProbationDueNotification;
use App\Notifications\ResetPasswordNotification;
use App\Notifications\ResignationRequestedNotification;
use App\Notifications\SystemNotification;
use App\Support\Notifications\NotificationMessage;
use Illuminate\Http\UploadedFile;
use Illuminate\Notifications\Notification;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\Mime\Email;

/** Feature 2 · โลโก้ในอีเมลแยกรายบริษัท (test-plan EB1–EB9, EB14–EB16 · EB10–EB13 ยกเลิก 28 ธ.ค. 2569) */
class CompanyEmailBrandingTest extends OrganizationTestCase
{
    private function payload(Company $company, array $override = []): array
    {
        return array_merge([
            'name' => $company->name, 'branch' => $company->branch,
            'address' => '1 ถนนตัวอย่าง กรุงเทพฯ', 'phone' => '02-000-0000',
        ], $override);
    }

    /** รูปแบบเดียวกับหน้าจอเมื่อมีไฟล์: POST multipart พร้อม _method=PUT */
    private function upload(string $key, Company $company, array $override = []): TestResponse
    {
        return $this->as($key)->post("/api/v1/companies/{$company->id}",
            $this->payload($company, ['_method' => 'PUT', ...$override]), ['Accept' => 'application/json']);
    }

    private function png(int $width = 200, int $height = 100): UploadedFile
    {
        $image = imagecreatetruecolor($width, $height);
        imagealphablending($image, false);
        imagesavealpha($image, true);
        imagefill($image, 0, 0, imagecolorallocatealpha($image, 0, 0, 0, 127));
        ob_start();
        imagepng($image);

        return UploadedFile::fake()->createWithContent('logo.png', ob_get_clean());
    }

    /** UploadedFile::fake() เดาชนิดไฟล์จากนามสกุล จึงใช้ไฟล์จริงเพื่อให้ระบบตรวจจากเนื้อไฟล์เหมือนใช้งานจริง */
    private function realUpload(string $name, string $content): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'logo');
        file_put_contents($path, $content);
        $this->beforeApplicationDestroyed(fn () => @unlink($path));

        return new UploadedFile($path, $name, null, null, true);
    }

    /** ส่งอีเมลจริงผ่าน mailer แบบ array แล้วคืนอีเมลฉบับที่ส่ง */
    private function deliver(User $to, Notification $notification): Email
    {
        $transport = app('mailer')->getSymfonyTransport();
        $transport->flush();
        // notifyNow ไม่ผ่าน queue จึงใช้กับแถวจำลองที่ไม่ได้บันทึกลงฐานข้อมูลได้ (EB9)
        $to->notifyNow($notification);

        return $transport->messages()->sole()->getOriginalMessage();
    }

    public function test_eb1_logo_can_be_set_when_adding_a_company(): void
    {
        $this->as('sa')->getJson("/api/v1/companies/{$this->companyA->id}")
            ->assertOk()->assertJsonPath('data.logo_url', null);

        $data = $this->as('sa')->post('/api/v1/companies', $this->payload($this->companyA, [
            'branch' => 'สาขาใหม่', 'logo' => $this->png(),
        ]), ['Accept' => 'application/json'])->assertCreated()->json('data');

        $this->assertNotNull($data['logo_url']);
        $this->as('sa')->get($data['logo_url'])->assertOk()->assertHeader('Content-Type', 'image/png');
        $listed = $this->as('sa')->getJson('/api/v1/companies')->collect('data')->firstWhere('id', $data['id']);
        $this->assertSame($data['logo_url'], $listed['logo_url']);
    }

    public function test_eb2_logo_can_be_replaced_kept_and_removed(): void
    {
        $first = $this->upload('hr', $this->companyA, ['logo' => $this->png()])->assertOk()->json('data.logo_url');
        $second = $this->upload('hr', $this->companyA, ['logo' => UploadedFile::fake()->image('logo.jpg', 100, 100)])
            ->assertOk()->json('data.logo_url');
        $this->assertNotSame($first, $second);
        $this->assertSame(1, CompanyLogo::count());
        $this->as('hr')->get($second)->assertHeader('Content-Type', 'image/jpeg');

        // แก้ช่องอื่นโดยไม่ส่งโลโก้ = คงโลโก้เดิม
        $this->as('hr')->putJson("/api/v1/companies/{$this->companyA->id}", $this->payload($this->companyA))
            ->assertOk()->assertJsonPath('data.logo_url', $second);

        $this->as('hr')->putJson("/api/v1/companies/{$this->companyA->id}", $this->payload($this->companyA, ['remove_logo' => true]))
            ->assertOk()->assertJsonPath('data.logo_url', null);
        $this->assertSame(0, CompanyLogo::count());

        // ล้างอีเมลบริษัทพร้อมตั้งโลโก้ใหม่: หน้าจอส่งค่าว่างแบบ multipart
        $this->companyB->update(['email' => 'contact@b.example']);
        $this->upload('hrB', $this->companyB, ['logo' => $this->png(), 'email' => ''])
            ->assertOk()->assertJsonPath('data.email', null);

        $this->as('hr')->getJson($second)->assertNotFound()->assertJsonPath('code', 'COMPANY_LOGO_NOT_FOUND');
    }

    public function test_eb3_invalid_logo_is_rejected(): void
    {
        $type = 'รองรับเฉพาะไฟล์ PNG หรือ JPG เท่านั้น';
        foreach ([
            [UploadedFile::fake()->createWithContent('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>'), $type],
            [$this->realUpload('logo.png', '<?php echo 1;'), $type],
            // หัวไฟล์เป็น PNG แต่เนื้อไฟล์เสีย
            [UploadedFile::fake()->createWithContent('logo.png', substr($this->png()->get(), 0, 40)), $type],
            [UploadedFile::fake()->image('logo.png', 10, 10)->size(2049), 'ขนาดไฟล์โลโก้ต้องไม่เกิน 2 MB'],
            [UploadedFile::fake()->image('logo.png', 3001, 1), 'โลโก้ต้องเป็นรูปที่เปิดอ่านได้ และกว้างและสูงไม่เกิน 3,000 พิกเซล'],
        ] as [$file, $message]) {
            $this->upload('sa', $this->companyA, ['logo' => $file])
                ->assertStatus(422)->assertJsonPath('code', 'VALIDATION_FAILED')->assertJsonPath('errors.logo.0', $message);
        }
        $this->assertSame(0, CompanyLogo::count());
    }

    public function test_eb4_branding_is_limited_to_own_company_and_allowed_roles(): void
    {
        $url = $this->upload('sa', $this->companyA, ['logo' => $this->png()])->assertOk()->json('data.logo_url');

        $this->upload('hrB', $this->companyA, ['logo' => $this->png()])->assertNotFound();
        $this->as('hrB')->getJson($url)->assertNotFound();
        $this->as('admin')->get($url)->assertOk();
        foreach (['lead', 'emp'] as $key) {
            $this->upload($key, $this->companyA, ['logo' => $this->png()])->assertForbidden();
        }
        // แผนผังองค์กรแสดงโลโก้ให้ Lead ขึ้นไป จึงเปิดของบริษัทตนได้ (30 ธ.ค. 2569)
        $this->as('lead')->get($url)->assertOk();
        $this->as('emp')->getJson($url)->assertForbidden();
        $this->as('empB')->getJson($url)->assertForbidden();
    }

    public function test_eb5_logo_is_resized_keeps_transparency_and_changes_are_audited(): void
    {
        $url = $this->upload('sa', $this->companyA, ['logo' => $this->png(960, 480)])->assertOk()->json('data.logo_url');

        $image = imagecreatefromstring($this->as('sa')->get($url)->getContent());
        $this->assertSame([480, 240], [imagesx($image), imagesy($image)]);
        $this->assertSame(127, imagecolorsforindex($image, imagecolorat($image, 5, 5))['alpha']);

        $log = AuditLog::where('target_table', 'COMPANY')->where('action', 'update')->get()
            ->sole(fn (AuditLog $log) => array_key_exists('logo', $log->new_values));
        $this->assertEquals(['name' => $this->companyA->name, 'logo' => null], $log->old_values);
        $this->assertSame(CompanyLogo::sole()->version, $log->new_values['logo']);

        // ลบบริษัทแล้วโลโก้ถูกลบตาม
        $company = Company::factory()->create();
        $this->upload('sa', $company, ['logo' => $this->png()])->assertOk();
        $this->as('sa')->deleteJson("/api/v1/companies/{$company->id}")->assertOk();
        $this->assertSame([$this->companyA->id], DB::table('company_logos')->pluck('company_id')->all());
    }

    public function test_eb6_email_uses_company_name_and_embeds_logo_once(): void
    {
        $this->upload('sa', $this->companyA, ['logo' => $this->png()])->assertOk();

        $email = $this->deliver($this->users['emp']->fresh(), new AccountSetupNotification);
        $html = $email->getHtmlBody();
        $this->assertStringContainsString($this->companyA->name, $html);
        $this->assertStringContainsString('ยืนยันตัวตน', $html);
        $this->assertStringContainsString('width="72" height="36"', $html);
        $this->assertCount(1, $email->getAttachments());
        $this->assertSame('inline', $email->getAttachments()[0]->getDisposition());
        $this->assertStringContainsString('cid:', $html);
        $this->assertStringNotContainsString('/logo?v=', $html);
        $this->assertNotSame($this->defaultLogo(), $email->getAttachments()[0]->getBody());

        // บริษัทอื่นไม่ได้รับแบรนด์ของบริษัท A
        $other = $this->deliver($this->users['empB']->fresh(), new AccountSetupNotification);
        $this->assertStringContainsString($this->companyB->name, $other->getHtmlBody());
        $this->assertStringNotContainsString($this->companyA->name, $other->getHtmlBody());
        $this->assertSame($this->defaultLogo(), $other->getAttachments()[0]->getBody());
    }

    public function test_eb7_email_falls_back_when_branding_or_company_is_missing(): void
    {
        $html = $this->deliver($this->users['emp']->fresh(), new PasswordChangedNotification('23/12/2026 10:00'))->getHtmlBody();
        $this->assertStringContainsString('background:#F11712', $html);
        $this->assertStringContainsString($this->companyA->name, $html);
        $this->assertStringNotContainsString('ยืนยันตัวตน', $html);

        $user = $this->users['emp']->fresh();
        $user->setRelation('employee', null);
        $mail = (new PasswordChangedNotification('23/12/2026 10:00'))->toMail($user);
        $this->assertSame('Yes Attendance', $mail->viewData['brandName']);
    }

    public function test_eb8_reset_link_is_intact_and_company_name_is_escaped(): void
    {
        $this->companyA->update(['name' => 'A & <b>B</b>']);
        $email = $this->deliver($this->users['emp']->fresh(), new ResetPasswordNotification('tok123'));

        $this->assertStringContainsString('?token=tok123&email=emp%40example.com', $email->getTextBody());
        $this->assertStringContainsString('?token=tok123&amp;email=emp%40example.com', $email->getHtmlBody());
        $this->assertStringContainsString('A &amp; &lt;b&gt;B&lt;/b&gt;', $email->getHtmlBody());
        $this->assertStringNotContainsString('<b>B</b>', $email->getHtmlBody());
    }

    /** อีเมลแจ้งเรื่องพนักงานใช้แบรนด์บริษัทของพนักงานคนนั้น แม้ผู้รับ (Super admin) อยู่อีกบริษัท */
    #[DataProvider('employeeNotices')]
    public function test_eb9_employee_notices_use_the_company_of_the_employee(string $type): void
    {
        $this->upload('sa', $this->companyB, ['logo' => $this->png()])->assertOk();
        $employee = $this->users['empB']->employee;

        $notification = match ($type) {
            'probation' => new ProbationDueNotification((new Probation)->forceFill([
                'stage' => Probation::STAGE_PRE, 'end_date' => '2026-12-31', 'days' => 15,
            ])->setRelation('employee', $employee)),
            'internship' => new InternshipDueNotification((new Employment)->forceFill([
                'internship_end_date' => '2026-12-31',
            ])->setRelation('employee', $employee)),
            'resignation' => new ResignationRequestedNotification((new ResignationRequest)->forceFill([
                'end_date' => '2026-12-31', 'end_reason' => 'other',
            ])->setRelation('employee', $employee)),
        };

        $email = $this->deliver($this->users['sa'], $notification);
        $this->assertStringContainsString($this->companyB->name, $email->getHtmlBody());
        $this->assertStringNotContainsString($this->companyA->name, $email->getHtmlBody());
        // บริษัท A ของผู้รับไม่มีโลโก้ จึงต้องไม่ใช่โลโก้เริ่มต้น
        $this->assertNotSame($this->defaultLogo(), $email->getAttachments()[0]->getBody());
    }

    public function test_eb14_default_header_shows_logo_with_company_name(): void
    {
        $name = "<b>Yes Attendance</b> <span style=\"color:#667085;\">&nbsp;/&nbsp; {$this->companyA->name}</span>";
        $user = $this->users['emp']->fresh();

        // ยังไม่มีโลโก้: ใช้โลโก้ Yes Attendance คู่กับชื่อบริษัท
        $email = $this->deliver($user, new AccountSetupNotification);
        $this->assertStringContainsString($name, $email->getHtmlBody());
        $this->assertStringContainsString('width="36" height="36"', $email->getHtmlBody());
        $this->assertSame($this->defaultLogo(), $email->getAttachments()[0]->getBody());

        // มีโลโก้: ใช้โลโก้บริษัท
        $this->upload('sa', $this->companyA, ['logo' => $this->png()])->assertOk();
        $email = $this->deliver($user->fresh(), new AccountSetupNotification);
        $this->assertStringContainsString($name, $email->getHtmlBody());
        $this->assertNotSame($this->defaultLogo(), $email->getAttachments()[0]->getBody());
    }

    /** ช่องธีมอีเมลที่ยกเลิกแล้ว (28 ธ.ค. 2569) · email_primary_color ใช้ค่าที่เคยถูกปฏิเสธ เพื่อพิสูจน์ว่าไม่มีกฎตรวจช่องนี้แล้ว */
    private const RETIRED = [
        'email_primary_color' => 'red', 'email_button_color' => '#101010', 'email_button_text_color' => '#202020',
        'email_header_text_color' => '#303030', 'email_background_color' => '#404040', 'email_text_color' => '#505050',
        'email_header_align' => 'right', 'email_header_content' => 'name', 'email_logo_size' => 'large',
        'email_button_shape' => 'pill', 'email_button_width' => 'full', 'email_font_size' => 'large', 'email_contact' => 'show',
        'email_sender_name' => 'ฝ่ายบุคคล ตัวอย่าง', 'email_signature' => 'ลงท้ายเอง', 'email_footer_text' => 'ท้ายอีเมลเอง',
    ];

    public function test_eb15_retired_theme_fields_are_ignored_and_email_uses_central_design(): void
    {
        $data = $this->upload('sa', $this->companyA, ['logo' => $this->png(), ...self::RETIRED])->assertOk()->json('data');
        $this->assertSame([], array_intersect_key($data, self::RETIRED));
        foreach (array_keys(self::RETIRED) as $column) {
            $this->assertFalse(Schema::hasColumn('companies', $column), $column);
        }

        $email = $this->deliver($this->users['emp']->fresh(), new AccountSetupNotification);
        $html = $email->getHtmlBody();
        foreach ([
            'border-left:8px solid #F11712', 'background:#f4f5f7', 'font-size:15px;color:#1f2937',
            'background:#F11712;border-radius:6px', 'display:block;padding:15px 24px;color:#ffffff',
            'width="72" height="36"', "&nbsp;/&nbsp; {$this->companyA->name}</span>",
            'ขอแสดงความนับถือ', "{$this->companyA->name}. All rights reserved.",
        ] as $expected) {
            $this->assertStringContainsString($expected, $html);
        }
        foreach (['#101010', '#404040', 'align="right"', 'ลงท้ายเอง', 'ท้ายอีเมลเอง', '02-000-0000'] as $retired) {
            $this->assertStringNotContainsString($retired, $html);
        }
        $this->assertNotSame($this->defaultLogo(), $email->getAttachments()[0]->getBody());
        $this->assertSame(config('mail.from.name'), $email->getFrom()[0]->getName());
        $this->assertSame(config('mail.from.address'), $email->getFrom()[0]->getAddress());
    }

    /** หัวอีเมลแจ้งเตือนกลางอ่านประเภทและสถานะจากหัวข้อ (RequestAlerts, ScheduledAlerts) */
    public function test_eb16_system_notice_header_follows_the_subject(): void
    {
        $header = function (string $subject): array {
            $message = new NotificationMessage($subject, 'สรุป', [], 'ดูรายละเอียด', '/leaves');
            $html = $this->deliver($this->users['emp'], new SystemNotification($this->companyA->id, $message))->getHtmlBody();
            $this->assertStringContainsString('ดูรายละเอียด', $html);
            preg_match('/line-height:1\.4;">([^<]+)<\/td>/u', $html, $badge);
            preg_match('/font-size:34px[^>]+>([^<]+) &#9679;/u', $html, $status);

            return [$badge[1] ?? null, $status[1] ?? null];
        };

        $this->assertSame(['ใบลา', 'อนุมัติแล้ว'], $header('ใบลาได้รับการอนุมัติแล้ว YES001 เอ'));
        $this->assertSame(['ใบลา', 'ไม่อนุมัติ'], $header('ใบลาไม่ได้รับการอนุมัติ YES001 เอ'));
        $this->assertSame(['ใบลา', 'ต้องชี้แจงเพิ่ม'], $header('ใบลาต้องชี้แจงเหตุผลเพิ่ม YES001 เอ'));
        $this->assertSame(['แก้เวลา', 'รออนุมัติ'], $header('คำขอแก้เวลารออนุมัติ YES001 เอ'));
        $this->assertSame(['ลาออก', 'ไม่อนุมัติ'], $header('คำขอลาออกไม่ได้รับการอนุมัติ YES001 เอ'));
        $this->assertSame(['แจ้งเตือน', null], $header('เตือนลงเวลาเข้างาน 09:30 น.'));
    }

    /** ประโยคสรุปเป็นหัวเรื่องแล้ว จึงไม่ซ้ำในกรอบรายละเอียด · ไม่มีรายละเอียด = ไม่มีกรอบ */
    public function test_eb17_summary_is_shown_once(): void
    {
        $send = fn (array $details) => $this->deliver($this->users['emp'], new SystemNotification(
            $this->companyA->id, new NotificationMessage('ใบลารออนุมัติ', 'ประโยคสรุป', $details, 'ดูรายละเอียด', '/leaves'),
        ));
        $visible = fn (string $html) => preg_replace('/<div style="display:none.*?<\/div>/s', '', $html);

        $email = $send(['ลากิจ 1 วัน']);
        $html = $visible($email->getHtmlBody());
        $this->assertSame(1, substr_count($html, 'ประโยคสรุป'));
        $this->assertSame(1, substr_count($html, 'ลากิจ 1 วัน'));
        $this->assertStringContainsString('dashed', $html);
        $this->assertStringContainsString('ประโยคสรุป', $email->getTextBody());

        $html = $visible($send([])->getHtmlBody());
        $this->assertSame(1, substr_count($html, 'ประโยคสรุป'));
        $this->assertStringNotContainsString('dashed', $html);
    }

    private function defaultLogo(): string
    {
        return file_get_contents(resource_path('images/yes-attendance.png'));
    }

    public static function employeeNotices(): array
    {
        return [['probation'], ['internship'], ['resignation']];
    }
}
