<?php

namespace Tests\Feature\Accounts;

use App\Models\Employment;
use App\Models\Role;
use App\Models\Team;
use App\Models\User;
use App\Models\UserAvatar;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Tests\Feature\Organization\OrganizationTestCase;

/** รูปโปรไฟล์ (ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan AV1–AV7) */
class AvatarTest extends OrganizationTestCase
{
    private const URL = '/api/v1/employees/me/avatar';

    public function test_av1_every_role_can_set_and_view_own_avatar(): void
    {
        $this->users['intern'] = User::factory()->withRole(Role::INTERN)->forCompany($this->companyA)->create(['email' => 'intern@example.com']);

        foreach (['sa', 'admin', 'hr', 'lead', 'emp', 'intern'] as $key) {
            $this->as($key)->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.avatar_url', null);

            $url = $this->as($key)->post(self::URL, ['avatar' => UploadedFile::fake()->image('me.png', 1000, 500)], ['Accept' => 'application/json'])
                ->assertOk()->json('data.avatar_url');
            $this->as($key)->getJson('/api/v1/auth/me')->assertJsonPath('data.avatar_url', $url);

            $image = $this->as($key)->get($url)->assertOk()->assertHeader('Content-Type', 'image/jpeg');
            $this->assertStringContainsString('no-store', $image->headers->get('Cache-Control'));
            $this->assertSame([512, 256], array_slice(getimagesizefromstring($image->getContent()), 0, 2));
        }
        $this->assertSame(6, UserAvatar::count());
    }

    public function test_av2_new_avatar_replaces_old_and_is_encrypted_in_database(): void
    {
        $upload = fn (string $name) => $this->as('emp')->post(self::URL, ['avatar' => UploadedFile::fake()->image($name, 100, 100)], ['Accept' => 'application/json'])
            ->assertOk()->json('data.avatar_url');

        $old = $upload('a.jpg');
        $this->assertNotSame($old, $upload('b.webp'));
        $this->as('emp')->getJson($old)->assertNotFound()->assertJsonPath('code', 'AVATAR_NOT_FOUND');
        $row = DB::table('user_avatars')->sole();
        $this->assertSame($this->users['emp']->id, $row->user_id);
        $this->assertFalse(@getimagesizefromstring($row->content));
        // ตั้งรูปแล้วไม่กระทบบัญชีอื่น
        $this->as('hr')->getJson('/api/v1/auth/me')->assertJsonPath('data.avatar_url', null);

        $this->users['emp']->delete();
        $this->assertSame(0, UserAvatar::count());
    }

    public function test_av3_rejects_non_images_and_large_files(): void
    {
        $post = fn (array $body) => $this->as('emp')->post(self::URL, $body, ['Accept' => 'application/json'])->assertStatus(422);

        $post([])->assertJsonPath('code', 'INVALID_AVATAR_TYPE');
        $post(['avatar' => UploadedFile::fake()->create('cv.pdf', 10, 'application/pdf')])->assertJsonPath('code', 'INVALID_AVATAR_TYPE');
        $post(['avatar' => UploadedFile::fake()->createWithContent('fake.png', '<?php echo 1;')])->assertJsonPath('code', 'INVALID_AVATAR_TYPE');
        $post(['avatar' => UploadedFile::fake()->image('big.jpg', 10, 10)->size(2049)])->assertJsonPath('code', 'AVATAR_TOO_LARGE');
        $this->assertSame(0, UserAvatar::count());
    }

    public function test_av4_requires_login(): void
    {
        $this->getJson('/api/v1/avatars')->assertUnauthorized();
        $this->getJson('/api/v1/avatars/abcdefghijklmnop')->assertUnauthorized();
        $this->postJson(self::URL)->assertUnauthorized();
    }

    public function test_av5_avatar_list_covers_only_people_the_viewer_can_see(): void
    {
        $team = Team::factory()->create(['company_id' => $this->companyA->id, 'lead_employee_id' => $this->employeeId('lead')]);
        $this->assignOrg('emp', ['team_id' => $team->id]);
        Employment::updateOrCreate(['employee_id' => $this->employeeId('emp')], [
            'employee_type' => 'permanent', 'employment_type' => 'monthly', 'manpower_type' => 'new',
            'work_in_time' => '09:30', 'work_out_time' => '18:30', 'supervisor_id' => $this->employeeId('admin'),
        ]);

        $codes = fn (string $key) => $this->as($key)->getJson('/api/v1/avatars')->assertOk()->collect('data')->pluck('employee_id')->sort()->values()->all();
        $ids = fn (string ...$keys) => collect($keys)->map(fn (string $k) => $this->employeeId($k))->sort()->values()->all();

        $this->assertSame($ids('sa', 'admin', 'hr', 'lead', 'emp', 'hrB', 'empB'), $codes('sa'));
        $this->assertSame($ids('sa', 'admin', 'hr', 'lead', 'emp'), $codes('hr'));
        $this->assertSame($ids('hrB', 'empB'), $codes('hrB'));
        $this->assertSame($ids('lead', 'emp'), $codes('lead'));
        // สมาชิกทีม: ตนเอง หัวหน้าทีม และหัวหน้างาน ไม่เห็นทั้งบริษัท
        $this->assertSame($ids('admin', 'lead', 'emp'), $codes('emp'));
        $this->assertSame($ids('empB'), $codes('empB'));
    }

    public function test_av6_teammate_can_view_picture_from_list(): void
    {
        $team = Team::factory()->create(['company_id' => $this->companyA->id, 'lead_employee_id' => $this->employeeId('lead')]);
        $this->assignOrg('emp', ['team_id' => $team->id]);
        $this->setGender('emp', 'male');
        $url = $this->as('emp')->post(self::URL, ['avatar' => UploadedFile::fake()->image('me.png', 50, 50)], ['Accept' => 'application/json'])->json('data.avatar_url');

        $rows = $this->as('lead')->getJson('/api/v1/avatars')->collect('data')->keyBy('employee_id');
        $this->assertSame($url, $rows[$this->employeeId('emp')]['avatar_url']);
        $this->assertSame('สมมติ', $rows[$this->employeeId('emp')]['first_name_th']);
        $this->assertSame('Test', $rows[$this->employeeId('emp')]['first_name_en']);
        $this->assertNull($rows[$this->employeeId('lead')]['avatar_url']);
        $this->as('lead')->get($url)->assertOk()->assertHeader('Content-Type', 'image/jpeg');
    }

    public function test_av7_feedback_shows_author_picture_across_companies(): void
    {
        $url = $this->as('empB')->post(self::URL, ['avatar' => UploadedFile::fake()->image('me.png', 50, 50)], ['Accept' => 'application/json'])->json('data.avatar_url');
        $this->as('empB')->postJson('/api/v1/feedback', ['category' => 'general', 'title' => 'หัวข้อทดสอบ', 'body' => 'เนื้อหาทดสอบ'])->assertCreated();

        $this->as('emp')->getJson('/api/v1/feedback')->assertOk()->assertJsonPath('data.0.author.avatar_url', $url);
        $this->as('emp')->get($url)->assertOk();
    }
}
