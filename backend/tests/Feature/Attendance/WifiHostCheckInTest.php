<?php

namespace Tests\Feature\Attendance;

use App\Models\Attendance;
use App\Models\Employment;
use App\Models\OfficeLocation;
use App\Support\Attendance\WifiAddressMatcher;
use Illuminate\Support\Carbon;
use Tests\Feature\Employees\EmployeeTestCase;

/** wifi_ip เป็นชื่อโดเมน (22 ธ.ค. 2569 · test-plan C15–C17) · ใช้ตัวปลอมแทน DNS จริง */
class WifiHostCheckInTest extends EmployeeTestCase
{
    private const HOST = 'office.example.com';

    private const LAT = 13.7563;

    private const LNG = 100.5018;

    private OfficeLocation $office;

    /** @var object{answers: array<string, list<string>>, calls: int} */
    private object $dns;

    protected function setUp(): void
    {
        parent::setUp();

        $this->dns = (object) ['answers' => [self::HOST => ['203.0.113.50', '2001:db8::1']], 'calls' => 0];
        $dns = $this->dns;
        $this->app->instance(WifiAddressMatcher::class, new class($dns) extends WifiAddressMatcher
        {
            public function __construct(private object $dns) {}

            protected function lookup(string $host): array
            {
                $this->dns->calls++;

                return $this->dns->answers[$host] ?? [];
            }
        });

        $this->office = OfficeLocation::findOrFail($this->org[$this->companyA->id]['location']);
        $this->office->update(['wifi_ip' => self::HOST, 'latitude' => self::LAT, 'longitude' => self::LNG, 'radius_m' => 100]);

        Employment::updateOrCreate(['employee_id' => $this->employeeId('emp')], [
            'employee_type' => 'permanent', 'employment_type' => 'monthly', 'manpower_type' => 'new',
            'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00',
        ]);
        $this->assignOrg('emp', ['location_id' => $this->office->id]);

        $this->travelTo(Carbon::parse('2027-03-01 09:20:00', 'Asia/Bangkok'));
    }

    private function checkIn(string $ip)
    {
        return $this->as('emp')->withServerVariables(['REMOTE_ADDR' => $ip])
            ->postJson('/api/v1/attendances/check-in', ['latitude' => self::LAT, 'longitude' => self::LNG]);
    }

    public function test_c15_host_resolving_to_employee_ip_checks_in(): void
    {
        $this->checkIn('203.0.113.50')->assertCreated()->assertJsonPath('data.location.id', $this->office->id);
    }

    public function test_c15_host_matches_ipv6_written_in_another_form(): void
    {
        $this->checkIn('2001:0db8:0000:0000:0000:0000:0000:0001')->assertCreated();
    }

    public function test_c16_host_resolving_to_other_ip_is_rejected(): void
    {
        $this->checkIn('198.51.100.7')->assertStatus(422)->assertJsonPath('code', 'OUTSIDE_NETWORK');
        $this->assertSame(0, Attendance::count());
    }

    public function test_c16_unresolvable_host_is_rejected_not_server_error(): void
    {
        $this->office->update(['wifi_ip' => 'missing.example.com']);

        $this->checkIn('203.0.113.50')->assertStatus(422)->assertJsonPath('code', 'OUTSIDE_NETWORK');
    }

    public function test_c17_answer_is_reused_within_cache_time_then_asked_again(): void
    {
        $matcher = app(WifiAddressMatcher::class);

        $this->assertTrue($matcher->matches(self::HOST, '203.0.113.50'));
        $this->assertTrue($matcher->matches(self::HOST, '203.0.113.50'));
        $this->assertSame(1, $this->dns->calls);

        // IP ของเน็ตบริษัทเปลี่ยน: ภายในเวลาที่จำยังใช้คำตอบเดิม พ้นเวลาแล้วถามใหม่
        $this->dns->answers[self::HOST] = ['203.0.113.99'];
        $this->travel(WifiAddressMatcher::CACHE_SECONDS - 5)->seconds();
        $this->assertFalse($matcher->matches(self::HOST, '203.0.113.99'));
        $this->travel(10)->seconds();
        $this->assertTrue($matcher->matches(self::HOST, '203.0.113.99'));
        $this->assertSame(2, $this->dns->calls);
    }

    public function test_c17_failed_lookup_is_remembered_only_briefly(): void
    {
        $matcher = app(WifiAddressMatcher::class);
        $this->dns->answers = [];

        $this->assertFalse($matcher->matches(self::HOST, '203.0.113.50'));
        $this->dns->answers[self::HOST] = ['203.0.113.50'];
        $this->travel(WifiAddressMatcher::FAILURE_CACHE_SECONDS + 1)->seconds();
        $this->assertTrue($matcher->matches(self::HOST, '203.0.113.50'));
    }

    public function test_location_accepts_host_and_rejects_invalid_values(): void
    {
        $payload = fn (string $wifiIp) => [
            'company_id' => $this->companyA->id, 'name' => $this->office->name,
            'wifi_ip' => $wifiIp, 'latitude' => self::LAT, 'longitude' => self::LNG, 'radius_m' => 100,
        ];
        $url = "/api/v1/office-locations/{$this->office->id}";

        // เก็บเป็นตัวพิมพ์เล็ก ไม่มีจุดท้าย
        $this->as('sa')->putJson($url, $payload(' Office.Example.COM. '))->assertOk()
            ->assertJsonPath('data.wifi_ip', 'office.example.com');

        foreach (['999.1.1.1', 'office', 'bad_name.example.com', '-a.example.com', str_repeat('a', 40).'.example.com'] as $bad) {
            $this->as('sa')->putJson($url, $payload($bad))->assertStatus(422)->assertJsonValidationErrors(['wifi_ip']);
        }
    }
}
