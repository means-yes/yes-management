<?php

namespace App\Http\Controllers\Api\V1\Holidays;

use App\Http\Controllers\Controller;
use App\Models\Company;
use App\Models\HolidayCalendar;
use App\Models\User;
use App\Support\Holidays\CalendarEvents;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * ปฏิทินรวม (Feature 9) · ใช้เวลาเซิร์ฟเวอร์เป็น "วันนี้" (ตอนพัฒนาตั้งด้วย X-Dev-Now ได้เหมือนหน้าลงเวลา)
 * - mine: หน้าลงเวลา ทุก role · วันหยุดของตนเอง และวันหยุดเพิ่มเติมของสมาชิกทีมสำหรับหัวหน้าทีม
 * - company: หน้าจัดการวันหยุด SA, ADMIN, HR (ตรวจ role ที่ route) · วันเกิดและวันลาทั้งบริษัท (scope=year ได้ทั้งปี)
 *   ADR-0006 ชั้นที่ 2: Admin และ HR ดูได้เฉพาะบริษัทตน บริษัทหรือปฏิทินของบริษัทอื่นได้ 404
 */
class CalendarEventController extends Controller
{
    private const MESSAGES = ['year.*' => 'ปีไม่ถูกต้อง', 'month.*' => 'เดือนต้องอยู่ระหว่าง 1–12', 'scope.*' => 'ช่วงข้อมูลต้องเป็น month หรือ year'];

    public function mine(Request $request): array
    {
        // scope=year ใช้กับปฏิทินหน้าใบลา ซึ่งเลื่อนดูได้ทุกเดือน (25 ธ.ค. 2569 · CAL13)
        [$year, $month] = $this->period($request, ['scope' => ['nullable', 'in:month,year']]);
        [$from, $to] = $this->range($request, $year, $month);
        /** @var User $user */
        $user = $request->user();
        $result = CalendarEvents::forEmployee($user->employee, $from, $to, now());

        return [
            'data' => $result['events'],
            'meta' => $this->meta($year, $month, $result) + ['is_team_lead' => $result['is_team_lead']],
        ];
    }

    public function company(Request $request): array
    {
        [$year, $month] = $this->period($request, [
            'company_id' => ['nullable', 'integer'],
            'calendar_id' => ['nullable', 'integer'],
            // year = ทั้งปี (ปฏิทินย่อ 12 เดือนและมุมมองเดือนใช้ข้อมูลชุดเดียวกัน) · ค่าเริ่มต้น month
            'scope' => ['nullable', 'in:month,year'],
        ]);
        [$from, $to] = $this->range($request, $year, $month);
        /** @var User $user */
        $user = $request->user();

        $company = Company::query()->visibleTo($user)->findOrFail($request->integer('company_id') ?: ($user->companyId() ?? 0));
        $calendar = $request->filled('calendar_id')
            ? HolidayCalendar::query()->visibleTo($user)->where('company_id', $company->id)->findOrFail($request->integer('calendar_id'))
            : null;

        $result = CalendarEvents::forCompany($company->id, $calendar, $from, $to, now());

        return [
            'data' => $result['events'],
            'meta' => $this->meta($year, $month, $result) + ['company_id' => $company->id, 'scope' => $request->input('scope') === 'year' ? 'year' : 'month'],
        ];
    }

    /** @return array{0: Carbon, 1: Carbon} */
    private function range(Request $request, int $year, int $month): array
    {
        if ($request->input('scope') === 'year') {
            return [Carbon::create($year, 1, 1)->startOfDay(), Carbon::create($year, 12, 31)->startOfDay()];
        }
        $from = Carbon::create($year, $month, 1)->startOfDay();

        return [$from, $from->copy()->endOfMonth()->startOfDay()];
    }

    /** @return array{0: int, 1: int} */
    private function period(Request $request, array $extraRules = []): array
    {
        $data = $request->validate([
            'year' => ['nullable', 'integer', 'between:2000,2100'],
            'month' => ['nullable', 'integer', 'between:1,12'],
            ...$extraRules,
        ], self::MESSAGES);

        return [(int) ($data['year'] ?? now()->year), (int) ($data['month'] ?? now()->month)];
    }

    private function meta(int $year, int $month, array $result): array
    {
        return [
            'year' => $year,
            'month' => $month,
            'server_date' => now()->toDateString(),
            'upcoming' => $result['upcoming'],
            // null = บริษัทยังไม่ได้ตั้งค่า หน้าจอจึงไม่แสดงแถบแจ้งเตือน
            'upcoming_alert_days' => $result['upcoming_alert_days'],
        ];
    }
}
