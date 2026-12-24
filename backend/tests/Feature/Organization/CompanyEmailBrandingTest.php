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
use App\Support\Mail\EmailTheme;
use Illuminate\Http\UploadedFile;
use Illuminate\Notifications\Notification;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\Mime\Email;

/** Feature 2 · โลโก้และสีหลักของอีเมลแยกรายบริษัท (test-plan EB1–EB14) */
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

    public function test_eb1_branding_can_be_set_when_adding_a_company(): void
    {
        $this->as('sa')->getJson("/api/v1/companies/{$this->companyA->id}")
            ->assertOk()->assertJsonPath('data.email_primary_color', null)->assertJsonPath('data.logo_url', null);

        $data = $this->as('sa')->post('/api/v1/companies', $this->payload($this->companyA, [
            'branch' => 'สาขาใหม่', 'email_primary_color' => '#0A7D55', 'logo' => $this->png(),
        ]), ['Accept' => 'application/json'])
            ->assertCreated()->assertJsonPath('data.email_primary_color', '#0A7D55')->json('data');

        $this->assertNotNull($data['logo_url']);
        $this->as('sa')->get($data['logo_url'])->assertOk()->assertHeader('Content-Type', 'image/png');
        $listed = $this->as('sa')->getJson('/api/v1/companies')->collect('data')->firstWhere('id', $data['id']);
        $this->assertSame($data['logo_url'], $listed['logo_url']);
    }

    public function test_eb2_logo_can_be_replaced_kept_and_removed(): void
    {
        $first = $this->upload('hr', $this->companyA, ['logo' => $this->png(), 'email_primary_color' => '#112233'])
            ->assertOk()->json('data.logo_url');
        $second = $this->upload('hr', $this->companyA, ['logo' => UploadedFile::fake()->image('logo.jpg', 100, 100)])
            ->assertOk()->json('data.logo_url');
        $this->assertNotSame($first, $second);
        $this->assertSame(1, CompanyLogo::count());
        $this->as('hr')->get($second)->assertHeader('Content-Type', 'image/jpeg');

        // แก้ช่องอื่นโดยไม่ส่งโลโก้และสี = คงค่าเดิม
        $this->as('hr')->putJson("/api/v1/companies/{$this->companyA->id}", $this->payload($this->companyA))
            ->assertOk()->assertJsonPath('data.logo_url', $second)->assertJsonPath('data.email_primary_color', '#112233');

        $this->as('hr')->putJson("/api/v1/companies/{$this->companyA->id}", $this->payload($this->companyA, [
            'remove_logo' => true, 'email_primary_color' => null,
        ]))->assertOk()->assertJsonPath('data.logo_url', null)->assertJsonPath('data.email_primary_color', null);
        $this->assertSame(0, CompanyLogo::count());

        // ล้างสีและอีเมลบริษัทพร้อมตั้งโลโก้ใหม่: หน้าจอส่งค่าว่างแบบ multipart
        $this->companyB->update(['email' => 'contact@b.example', 'email_primary_color' => '#112233']);
        $this->upload('hrB', $this->companyB, ['logo' => $this->png(), 'email' => '', 'email_primary_color' => ''])
            ->assertOk()->assertJsonPath('data.email', null)->assertJsonPath('data.email_primary_color', null);

        $this->as('hr')->getJson($second)->assertNotFound()->assertJsonPath('code', 'COMPANY_LOGO_NOT_FOUND');
    }

    public function test_eb3_invalid_color_and_logo_are_rejected(): void
    {
        foreach (['red', '#FFF', '#12345G', '#112233;background:url(x)'] as $color) {
            $this->upload('sa', $this->companyA, ['email_primary_color' => $color])
                ->assertStatus(422)->assertJsonPath('errors.email_primary_color.0', 'รูปแบบสีไม่ถูกต้อง กรุณาระบุเป็น #RRGGBB เช่น #F11712');
        }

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
            $this->as($key)->getJson($url)->assertForbidden();
        }
    }

    public function test_eb5_logo_is_resized_keeps_transparency_and_changes_are_audited(): void
    {
        $url = $this->upload('sa', $this->companyA, ['logo' => $this->png(960, 480), 'email_primary_color' => '#112233'])
            ->assertOk()->json('data.logo_url');

        $image = imagecreatefromstring($this->as('sa')->get($url)->getContent());
        $this->assertSame([480, 240], [imagesx($image), imagesy($image)]);
        $this->assertSame(127, imagecolorsforindex($image, imagecolorat($image, 5, 5))['alpha']);

        $logs = AuditLog::where('target_table', 'COMPANY')->where('action', 'update')->orderBy('id')->get();
        $this->assertSame('#112233', $logs[0]->new_values['email_primary_color']);
        $this->assertEquals(['name' => $this->companyA->name, 'logo' => null], $logs[1]->old_values);
        $this->assertSame(CompanyLogo::sole()->version, $logs[1]->new_values['logo']);

        // ลบบริษัทแล้วโลโก้ถูกลบตาม
        $company = Company::factory()->create();
        $this->upload('sa', $company, ['logo' => $this->png()])->assertOk();
        $this->as('sa')->deleteJson("/api/v1/companies/{$company->id}")->assertOk();
        $this->assertSame([$this->companyA->id], DB::table('company_logos')->pluck('company_id')->all());
    }

    public function test_eb6_email_uses_company_color_and_embeds_logo_once(): void
    {
        $this->upload('sa', $this->companyA, ['logo' => $this->png(), 'email_primary_color' => '#0A7D55'])->assertOk();

        $email = $this->deliver($this->users['emp']->fresh(), new AccountSetupNotification);
        $html = $email->getHtmlBody();
        $this->assertStringContainsString('background-color:#0A7D55', $html);
        $this->assertStringContainsString('EMAIL VERIFICATION', $html);
        $this->assertStringContainsString('width="72" height="36"', $html);
        $this->assertCount(1, $email->getAttachments());
        $this->assertSame('inline', $email->getAttachments()[0]->getDisposition());
        $this->assertStringContainsString('cid:', $html);
        $this->assertStringNotContainsString('/logo?v=', $html);

        // บริษัทอื่นไม่ได้รับแบรนด์ของบริษัท A
        $other = $this->deliver($this->users['empB']->fresh(), new AccountSetupNotification);
        $this->assertStringNotContainsString('#0A7D55', $other->getHtmlBody());
        $this->assertSame($this->defaultLogo(), $other->getAttachments()[0]->getBody());
    }

    public function test_eb7_email_falls_back_when_branding_or_company_is_missing(): void
    {
        $html = $this->deliver($this->users['emp']->fresh(), new PasswordChangedNotification('23/12/2026 10:00'))->getHtmlBody();
        $this->assertStringContainsString('background-color:#F11712', $html);
        $this->assertStringContainsString($this->companyA->name, $html);
        $this->assertStringNotContainsString('EMAIL VERIFICATION', $html);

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
        $this->companyB->update(['email_primary_color' => '#335577']);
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

        $html = $this->deliver($this->users['sa'], $notification)->getHtmlBody();
        $this->assertStringContainsString('background-color:#335577', $html);
        $this->assertStringContainsString($this->companyB->name, $html);
    }

    private const THEME = [
        'email_button_color' => '#101010', 'email_button_text_color' => '#202020', 'email_header_text_color' => '#303030',
        'email_background_color' => '#404040', 'email_text_color' => '#505050',
        'email_header_align' => 'right', 'email_header_content' => 'both', 'email_logo_size' => 'large',
        'email_button_shape' => 'pill', 'email_button_width' => 'full', 'email_font_size' => 'large', 'email_contact' => 'show',
        'email_sender_name' => 'ฝ่ายบุคคล ตัวอย่าง', 'email_signature' => "ขอบคุณค่ะ\n<b>HR</b>", 'email_footer_text' => 'ท้ายอีเมล <i>x</i>',
    ];

    public function test_eb10_theme_can_be_set_kept_and_cleared(): void
    {
        $url = "/api/v1/companies/{$this->companyA->id}";
        $this->assertSame(array_keys(array_diff_key(array_flip(EmailTheme::fields()), self::THEME)), []);

        $data = $this->upload('hr', $this->companyA, ['logo' => $this->png(), ...self::THEME])->assertOk()->json('data');
        $this->assertEquals(self::THEME, array_intersect_key($data, self::THEME));
        $log = AuditLog::where('target_table', 'COMPANY')->where('action', 'update')->orderBy('id')->first();
        $this->assertSame('pill', $log->new_values['email_button_shape']);

        $kept = $this->as('hr')->putJson($url, $this->payload($this->companyA))->assertOk()->json('data');
        $this->assertEquals(self::THEME, array_intersect_key($kept, self::THEME));

        // หน้าจอส่งค่าว่างแบบ multipart เมื่อกดใช้ค่าเริ่มต้นพร้อมเปลี่ยนโลโก้
        $cleared = $this->upload('hr', $this->companyA, ['logo' => $this->png(), ...array_fill_keys(EmailTheme::fields(), '')])
            ->assertOk()->json('data');
        $this->assertSame([], array_filter(array_intersect_key($cleared, self::THEME)));
    }

    public function test_eb11_invalid_theme_values_are_rejected(): void
    {
        foreach (EmailTheme::COLORS as $field) {
            $this->upload('sa', $this->companyA, [$field => '#112233;background:url(x)'])->assertStatus(422)
                ->assertJsonPath("errors.{$field}.0", 'รูปแบบสีไม่ถูกต้อง กรุณาระบุเป็น #RRGGBB เช่น #F11712');
        }
        foreach (array_keys(EmailTheme::CHOICES) as $field) {
            $this->upload('sa', $this->companyA, [$field => 'x;y'])->assertStatus(422)
                ->assertJsonPath("errors.{$field}.0", 'ตัวเลือกไม่ถูกต้อง กรุณาเลือกจากรายการ');
        }
        foreach (EmailTheme::TEXTS as $field => $max) {
            $this->upload('sa', $this->companyA, [$field => str_repeat('ก', $max + 1)])->assertStatus(422)
                ->assertJsonPath("errors.{$field}.0", 'ข้อความยาวเกินกำหนด');
        }
    }

    public function test_eb12_email_uses_every_theme_option_and_escapes_text(): void
    {
        $this->upload('sa', $this->companyA, ['logo' => $this->png(480, 240), 'email' => 'hr@a.example', ...self::THEME])->assertOk();

        $email = $this->deliver($this->users['emp']->fresh(), new AccountSetupNotification);
        $html = $email->getHtmlBody();
        foreach ([
            'color:#303030', 'background-color:#404040', 'color:#505050;font-size:17px', 'background-color:#101010;border-radius:24px',
            'display:block;padding:12px 24px;color:#202020', 'align="right"', 'width="120" height="60"',
            "<div style=\"padding-top:8px;\">{$this->companyA->name}</div>", '&lt;b&gt;HR&lt;/b&gt;', 'ท้ายอีเมล &lt;i&gt;x&lt;/i&gt;',
            '02-000-0000 · hr@a.example',
        ] as $expected) {
            $this->assertStringContainsString($expected, $html);
        }
        $this->assertStringNotContainsString('All rights reserved', $html);
        $this->assertStringNotContainsString('ขอแสดงความนับถือ', $html);
        $this->assertStringContainsString("ขอบคุณค่ะ\n<b>HR</b>", str_replace("\r", '', $email->getTextBody()));
        $this->assertStringContainsString('ท้ายอีเมล', $email->getTextBody());
        $this->assertSame('ฝ่ายบุคคล ตัวอย่าง', $email->getFrom()[0]->getName());
        $this->assertSame(config('mail.from.address'), $email->getFrom()[0]->getAddress());

        // บริษัทอื่นยังเป็นค่าเริ่มต้น
        $other = $this->deliver($this->users['empB']->fresh(), new AccountSetupNotification);
        $this->assertStringContainsString('ขอแสดงความนับถือ', $other->getHtmlBody());
        $this->assertStringNotContainsString('#404040', $other->getHtmlBody());
        $this->assertSame(config('mail.from.name'), $other->getFrom()[0]->getName());
    }

    public function test_eb13_name_only_header_does_not_embed_the_logo(): void
    {
        $this->upload('sa', $this->companyA, ['logo' => $this->png(), 'email_header_content' => 'name'])->assertOk();
        $email = $this->deliver($this->users['emp']->fresh(), new AccountSetupNotification);

        $this->assertCount(0, $email->getAttachments());
        $this->assertStringContainsString($this->companyA->name, $email->getHtmlBody());
    }

    public function test_eb14_default_header_shows_logo_with_company_name(): void
    {
        $name = "<div style=\"padding-top:8px;\">{$this->companyA->name}</div>";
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

        $this->companyA->update(['email_header_content' => 'logo']);
        $this->assertStringNotContainsString($name, $this->deliver($user->fresh(), new AccountSetupNotification)->getHtmlBody());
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
