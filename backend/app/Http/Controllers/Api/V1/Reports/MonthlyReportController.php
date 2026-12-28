<?php

namespace App\Http\Controllers\Api\V1\Reports;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Company;
use App\Models\ReportIssue;
use App\Models\Team;
use App\Models\User;
use App\Support\AuditTrail;
use App\Support\Reports\MonthlyReport;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * รายงานรายเดือน (Feature 13) · HR และ Admin เฉพาะบริษัทตน Super admin ทุกบริษัท (role ตรวจที่ route)
 * PDF สร้างที่เบราว์เซอร์จากข้อมูลชุดนี้ · คำขอค้างหรือยังไม่สิ้นเดือนออกได้เป็นฉบับร่าง (ผู้ใช้กำหนด 28 ธ.ค. 2569)
 */
class MonthlyReportController extends Controller
{
    private const RULES = [
        'month' => ['required', 'date_format:Y-m'],
        'company_id' => ['nullable', 'integer'],
        'team_id' => ['nullable', 'integer'],
    ];

    private const MESSAGES = [
        'month.*' => 'กรุณาระบุเดือนในรูปแบบ YYYY-MM',
        'company_id.*' => 'รหัสบริษัทต้องเป็นตัวเลข',
        'team_id.*' => 'รหัสทีมต้องเป็นตัวเลข',
        'sections.required' => 'กรุณาเลือกข้อมูลในรายงานอย่างน้อย 1 รายการ',
        'sections.*' => 'รายการข้อมูลในรายงานไม่ถูกต้อง',
        'employee_ids.*' => 'รายชื่อพนักงานที่เลือกไม่ถูกต้อง',
    ];

    public function show(Request $request): array
    {
        return ['data' => $this->report($request->user(), $request->validate(self::RULES, self::MESSAGES))->toArray()];
    }

    /** บันทึกการออกรายงาน 1 ครั้ง และส่งข้อมูลล่าสุดกลับไปให้หน้าจอสร้าง PDF */
    public function issue(Request $request): JsonResponse
    {
        $data = $request->validate([
            ...self::RULES,
            'sections' => ['required', 'array', 'min:1'],
            'sections.*' => ['required', 'string', 'distinct', Rule::in(ReportIssue::SECTIONS)],
            // พนักงานที่เลือกในชุด Performance รายบุคคล · ไม่ส่ง = ทุกคน (28 ธ.ค. 2569 · test-plan MR19)
            'employee_ids' => ['nullable', 'array', 'min:1'],
            'employee_ids.*' => ['integer', 'distinct'],
        ], self::MESSAGES);
        /** @var User $actor */
        $actor = $request->user();
        $payload = $this->report($actor, $data)->toArray();

        // ตรวจกับรายชื่อในรายงาน ซึ่งจำกัดบริษัท ทีม และเดือนแล้ว
        $employeeIds = array_intersect(ReportIssue::PERSON_SECTIONS, $data['sections']) === [] || ! isset($data['employee_ids'])
            ? null : array_map('intval', $data['employee_ids']);
        if ($employeeIds !== null && array_diff($employeeIds, array_column($payload['people'], 'id')) !== []) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', [
                'employee_ids' => ['มีพนักงานที่ไม่อยู่ในรายงานนี้ กรุณาเลือกใหม่'],
            ]);
        }

        $issue = DB::transaction(function () use ($actor, $data, $payload, $employeeIds) {
            $issue = ReportIssue::create([
                'company_id' => $payload['company']['id'],
                'team_id' => $payload['team']['id'] ?? null,
                'month' => $payload['month'],
                'sections' => array_values(array_intersect(ReportIssue::SECTIONS, $data['sections'])),
                'employee_ids' => $employeeIds,
                'is_draft' => $payload['is_draft'],
                'issued_by' => $actor->id,
                'issued_at' => now(),
            ]);
            AuditTrail::record($actor, AuditTrail::CREATE, 'REPORT_ISSUE', $issue->id, null,
                $issue->only(['month', 'team_id', 'sections', 'employee_ids', 'is_draft']), $issue->company_id);

            return $issue;
        });

        return response()->json(['data' => [
            ...$payload,
            'issue' => ['id' => $issue->id, 'issued_at' => $issue->issued_at->toIso8601String(), 'issued_by' => $payload['generated_by']],
        ]], 201);
    }

    /** @param  array{month: string, company_id?: int|null, team_id?: int|null}  $data */
    private function report(User $actor, array $data): MonthlyReport
    {
        if ($data['month'] > now()->format('Y-m')) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', [
                'month' => ['ออกรายงานได้ถึงเดือนปัจจุบันเท่านั้น'],
            ]);
        }
        $company = Company::query()->visibleTo($actor)->find($data['company_id'] ?? $actor->companyId() ?? 0)
            ?? throw new ApiException(404, 'COMPANY_NOT_FOUND', 'ไม่พบบริษัทที่ต้องการ');
        $team = isset($data['team_id'])
            ? (Team::where('company_id', $company->id)->find($data['team_id']) ?? throw new ApiException(404, 'TEAM_NOT_FOUND', 'ไม่พบทีมที่ต้องการ'))
            : null;

        return new MonthlyReport($company, $team, $data['month'], $actor);
    }
}
