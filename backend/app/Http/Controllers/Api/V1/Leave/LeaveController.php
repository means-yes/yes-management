<?php

namespace App\Http\Controllers\Api\V1\Leave;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\ApprovalLog;
use App\Models\Attachment;
use App\Models\Employee;
use App\Models\LeaveRequest;
use App\Models\Role;
use App\Models\SystemSetting;
use App\Models\User;
use App\Support\Approvals\ApprovalSteps;
use App\Support\AttachmentInput;
use App\Support\Leave\LeaveService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

/**
 * ใบลา (Feature 5) · ทุก role ยื่นและดูใบลาของตนเอง · รูปแบบ response ตรงกับ frontend/src/api/leaves.js
 * การอนุมัติ ปฏิเสธ และขอเหตุผลเพิ่ม (เฉพาะ Super admin · test-plan A1) อยู่ใน Feature 7
 */
class LeaveController extends Controller
{
    private const RELATIONS = ['leaveType', 'attachments', 'employee.employment', 'employee.org'];

    /** กติกาของไฟล์แนบแต่ละไฟล์ (ตรวจผ่าน AttachmentInput) */
    private const FILE_RULES = ['file', 'mimes:pdf,jpg,jpeg,png', 'max:5120'];

    public function mine(Request $request): array
    {
        $data = $request->validate([
            'year' => ['nullable', 'integer', 'between:2000,2100'],
            'status' => ['nullable', Rule::in(LeaveRequest::STATUSES)],
        ], ['year.*' => 'ปีไม่ถูกต้อง', 'status.in' => 'สถานะไม่ถูกต้อง']);

        $employee = $this->employeeOf($request->user());
        $leaves = LeaveRequest::with(self::RELATIONS)
            ->where('employee_id', $employee->id)
            ->when(isset($data['year']), fn (Builder $q) => $q->whereYear('start_date', $data['year']))
            ->when(isset($data['status']), fn (Builder $q) => $q->where('status', $data['status']))
            ->orderByDesc('start_date')->orderByDesc('id')
            ->get();

        $years = LeaveRequest::where('employee_id', $employee->id)->pluck('start_date')
            ->map(fn ($d) => Carbon::parse($d)->year)->push(now()->year)->unique()->sortDesc()->values()->all();

        $setting = SystemSetting::forCompany($employee->org?->company_id ?? 0);

        return [
            'data' => $leaves->map(fn (LeaveRequest $l) => $this->item($l))->all(),
            'meta' => [
                // กติกาเวลาของบริษัทสำหรับฟอร์มลารายชั่วโมงและครึ่งวัน (อ่านจาก SYSTEM_SETTING ทุกครั้ง)
                'leave_time_rules' => $setting === null ? null : [
                    'work_start' => substr($setting->work_start, 0, 5),
                    'work_end' => substr($setting->work_end, 0, 5),
                    'half_day_split' => substr($setting->half_day_split, 0, 5),
                    'hours_per_day' => $setting->leave_hours_per_day,
                ],
                'reason_edit_limit' => LeaveRequest::REASON_EDIT_LIMIT,
                'server_date' => now()->toDateString(),
                'current_year' => now()->year,
                'available_years' => $years,
            ],
        ];
    }

    public function store(Request $request): JsonResponse
    {
        // total_days และ leave_type_name ที่หน้าจอส่งมาไม่ถูกใช้ เพราะ Backend คำนวณเอง
        $data = AttachmentInput::validate($request, 'medical_cert', self::FILE_RULES, false, [
            'leave_type_id' => ['required', 'integer', 'exists:leave_types,id'],
            'period' => ['required', Rule::in(LeaveRequest::PERIODS)],
            'start_date' => ['required', 'date_format:Y-m-d'],
            'end_date' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:start_date'],
            // ลารายชั่วโมง: เวลาเริ่ม–สิ้นสุดในวันเดียว (ตรวจเวลางานและเต็มชั่วโมงใน LeaveService)
            'start_time' => ['nullable', 'required_if:period,hourly', 'date_format:H:i'],
            'end_time' => ['nullable', 'required_if:period,hourly', 'date_format:H:i'],
            'reason' => ['required', 'string', 'max:1000'],
            // ลาครึ่งวันกลับไม่ทัน: ใบครึ่งวันเดิมที่ใบเต็มวันนี้ยื่นแทน
            'replaces_leave_id' => ['nullable', 'integer'],
            'period_change_reason' => ['nullable', 'required_with:replaces_leave_id', 'string', 'max:1000'],
        ], [
            'period_change_reason.required_with' => 'กรุณาระบุเหตุผลที่เปลี่ยนจากลาครึ่งวันเป็นเต็มวัน',
            'period_change_reason.max' => 'เหตุผลยาวได้ไม่เกิน 1000 ตัวอักษร',
            'leave_type_id.*' => 'กรุณาเลือกประเภทการลา',
            'period.*' => 'กรุณาเลือกช่วงเวลาลา (รายชั่วโมง ครึ่งเช้า ครึ่งบ่าย หรือเต็มวัน)',
            'start_time.*' => 'กรุณาระบุเวลาเริ่มลาในรูปแบบ ชั่วโมง:นาที',
            'end_time.*' => 'กรุณาระบุเวลาสิ้นสุดในรูปแบบ ชั่วโมง:นาที',
            'start_date.*' => 'กรุณาเลือกวันที่เริ่มลา',
            'end_date.*' => 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มลา',
            'reason.required' => 'กรุณาระบุเหตุผลการลา',
            'reason.max' => 'เหตุผลยาวได้ไม่เกิน 1000 ตัวอักษร',
            'medical_cert.mimes' => 'ใบรับรองแพทย์ต้องเป็นไฟล์ PDF, JPG หรือ PNG',
            'medical_cert.max' => 'ไฟล์ใบรับรองแพทย์ต้องมีขนาดไม่เกิน 5 MB',
            'medical_cert.*' => 'ไฟล์ใบรับรองแพทย์ไม่ถูกต้อง',
        ]);
        if (trim($data['reason']) === '') {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', ['reason' => ['กรุณาระบุเหตุผลการลา']]);
        }
        $data['end_date'] ??= $data['start_date'];

        $leave = LeaveService::submit($this->employeeOf($request->user()), $data, $data['medical_cert']);

        return response()->json([
            'data' => $this->item($leave->load(self::RELATIONS)),
            'message' => 'ยื่นคำขอใบลาเรียบร้อยแล้ว รอผู้มีอำนาจพิจารณาอนุมัติ',
        ], 201);
    }

    /** แก้เหตุผลเมื่อผู้อนุมัติขอเหตุผลเพิ่ม (test-plan Q11) */
    public function updateReason(Request $request, int $leave): array
    {
        $target = $this->findOwn($request, $leave);
        $data = $request->validate(['reason' => ['required', 'string', 'max:1000']], [
            'reason.required' => 'กรุณาระบุเหตุผลการลาเพิ่มเติม',
            'reason.max' => 'เหตุผลยาวได้ไม่เกิน 1000 ตัวอักษร',
        ]);

        LeaveService::editReason($target, $data['reason']);

        return ['data' => $this->item($target->fresh(self::RELATIONS)), 'message' => 'ส่งเหตุผลการลาเพิ่มเติมเรียบร้อยแล้ว สถานะเปลี่ยนเป็นรออนุมัติ'];
    }

    /** แก้เหตุผลและไฟล์แนบก่อนอนุมัติขั้นแรก (25 ธ.ค. 2569) · ใช้ POST เพราะ PHP ไม่อ่าน multipart ของ PATCH */
    public function edit(Request $request, int $leave): array
    {
        $target = $this->findOwn($request, $leave);
        $data = AttachmentInput::validate($request, 'medical_cert', self::FILE_RULES, false, [
            'reason' => ['required', 'string', 'max:1000'],
        ], [
            'reason.required' => 'กรุณาระบุเหตุผลการลา',
            'reason.max' => 'เหตุผลยาวได้ไม่เกิน 1000 ตัวอักษร',
        ] + $this->fileMessages($target));

        LeaveService::edit($target, $data['reason'], $data['medical_cert']);

        return ['data' => $this->item($target->fresh(self::RELATIONS)), 'message' => 'แก้ไขใบลาเรียบร้อยแล้ว'];
    }

    /** แนบไฟล์ภายหลังการยื่น (24 ธ.ค. 2569 · test-plan MC1–MC3) · ทุกประเภทลาตั้งแต่ 25 ธ.ค. 2569 ตาม LeaveRequest::canAttachFile */
    public function attach(Request $request, int $leave): array
    {
        $target = $this->findOwn($request, $leave);
        $data = AttachmentInput::validate($request, 'medical_cert', self::FILE_RULES, true, [], $this->fileMessages($target));

        LeaveService::attachCertificate($target, $data['medical_cert']);

        return ['data' => $this->item($target->fresh(self::RELATIONS)),
            'message' => $target->usesMedicalCertificate() ? 'แนบใบรับรองแพทย์เรียบร้อยแล้ว' : 'แนบไฟล์เรียบร้อยแล้ว'];
    }

    /** @return array<string, string> ข้อความเรียกไฟล์ตามประเภทลา */
    private function fileMessages(LeaveRequest $leave): array
    {
        $label = $leave->usesMedicalCertificate() ? 'ไฟล์ใบรับรองแพทย์' : 'ไฟล์แนบ';

        return [
            'medical_cert.required' => "กรุณาเลือก{$label}",
            'medical_cert.mimes' => "{$label}ต้องเป็นไฟล์ PDF, JPG หรือ PNG",
            'medical_cert.max' => "{$label}ต้องมีขนาดไม่เกิน 5 MB",
            'medical_cert.*' => "{$label}ไม่ถูกต้อง",
        ];
    }

    /** ยกเลิกใบลาของตนเองก่อนได้รับการพิจารณา (er-diagram.md A3 · ตกลง 10 ธ.ค. 2569) */
    public function cancel(Request $request, int $leave): array
    {
        $target = LeaveService::cancel($this->findOwn($request, $leave));

        return ['data' => $this->item($target->fresh(self::RELATIONS)), 'message' => 'ยกเลิกคำขอใบลาเรียบร้อยแล้ว'];
    }

    /**
     * ปฏิทินการลาในหน้าใบลา (ใช้ตรวจการลาซ้อนก่อนยื่นด้วย)
     * HR และ Admin เห็นทั้งบริษัทของตน · Super admin เห็นทุกบริษัท · role อื่นเห็นเฉพาะทีมของตน (ผู้ใช้สั่ง 25 ธ.ค. 2569 · Q21, Q22)
     */
    public function team(Request $request): array
    {
        $data = $request->validate([
            'year' => ['nullable', 'integer', 'between:2000,2100'],
            'month' => ['nullable', 'integer', 'between:1,12'],
        ]);
        $actor = $request->user();
        $employee = $this->employeeOf($actor);
        $teamIds = LeaveService::teamIdsOf($employee);
        $companyWide = in_array($actor->roleCode(), [Role::SUPER_ADMIN, Role::ADMIN, Role::HR], true);

        $leaves = ! $companyWide && $teamIds === [] ? collect() : LeaveRequest::with(['leaveType', 'employee.profile', 'employee.user', 'employee.org'])
            ->where('employee_id', '!=', $employee->id)
            ->when(
                $companyWide,
                fn (Builder $q) => $q->whereHas('employee', fn (Builder $e) => $e->visibleTo($actor)),
                fn (Builder $q) => $q->whereHas('employee.org', fn (Builder $o) => $o->whereIn('team_id', $teamIds)),
            )
            ->whereIn('status', LeaveRequest::ACTIVE_STATUSES)
            ->when(isset($data['year']), fn (Builder $q) => $q->where(fn (Builder $w) => $w
                ->whereYear('start_date', $data['year'])->orWhereYear('end_date', $data['year'])))
            ->when(isset($data['year'], $data['month']), function (Builder $q) use ($data) {
                $from = Carbon::create($data['year'], $data['month'], 1);
                $q->whereDate('start_date', '<=', $from->copy()->endOfMonth()->toDateString())
                    ->whereDate('end_date', '>=', $from->toDateString());
            })
            ->orderBy('start_date')
            ->get();

        // Employee และ Intern เห็นแค่รูปโปรไฟล์ จึงไม่ส่งชื่อ ประเภทการลา ช่วงเวลา และสถานะ (ผู้ใช้สั่ง 25 ธ.ค. 2569 · Q21)
        // เกณฑ์ role เดียวกับ canViewTeamDetails ใน TeamLeaveCalendar.jsx
        $withDetails = $companyWide || $actor->hasRole(Role::LEAD);

        return [
            'data' => $leaves->map(fn (LeaveRequest $l) => [
                'id' => $l->id,
                // ให้หน้าจอหารูปโปรไฟล์ของเพื่อนร่วมทีม · ไม่ส่งเหตุผลการลา เพราะทุก role เรียก endpoint นี้ได้
                'employee_id' => $l->employee_id,
                'start_date' => $l->start_date->format('Y-m-d'),
                'end_date' => $l->end_date->format('Y-m-d'),
                ...($withDetails ? [
                    'employee_label' => $l->employee->labelName(),
                    // ชื่อสั้นในช่องปฏิทินวันที่มีคนลาคนเดียว · ไม่มีชื่อเล่นใช้ชื่อจริง (28 ธ.ค. 2569)
                    'nickname' => Employee::nicknameOf($l->employee->profile) ?: ($l->employee->profile?->first_name_th ?: $l->employee->displayName()),
                    'leave_type_name' => $l->leaveType?->name,
                    'period' => $l->period,
                    'status' => $l->status,
                    // ฟอร์มยื่นใบลาเตือนลาซ้อนเฉพาะคนในทีม ไม่ใช่ทั้งบริษัท
                    'is_teammate' => in_array($l->employee->org?->team_id, $teamIds, true),
                ] : []),
            ])->values()->all(),
            'meta' => ['server_date' => now()->toDateString()],
        ];
    }

    private function employeeOf(User $user): Employee
    {
        $employee = $user->employee?->loadMissing(['org', 'employment', 'currentPeriod']);
        if ($employee === null) {
            throw new ApiException(404, 'EMPLOYEE_NOT_FOUND', 'ไม่พบข้อมูลพนักงานในระบบ');
        }

        return $employee;
    }

    private function findOwn(Request $request, int $id): LeaveRequest
    {
        $leave = LeaveRequest::with(self::RELATIONS)->where('employee_id', $request->user()->employee_id ?? 0)->find($id);
        if ($leave === null) {
            throw new ApiException(404, 'LEAVE_NOT_FOUND', 'ไม่พบข้อมูลใบลาที่ต้องการดำเนินการ');
        }

        return $leave;
    }

    private function item(LeaveRequest $leave): array
    {
        return [
            'id' => $leave->id,
            'leave_type_id' => $leave->leave_type_id,
            'leave_type_name' => $leave->leaveType?->name,
            'period' => $leave->period,
            'start_date' => $leave->start_date->format('Y-m-d'),
            'end_date' => $leave->end_date->format('Y-m-d'),
            // ลารายชั่วโมง
            'start_time' => $leave->start_time ? substr($leave->start_time, 0, 5) : null,
            'end_time' => $leave->end_time ? substr($leave->end_time, 0, 5) : null,
            'hours' => $leave->hours,
            'total_days' => LeaveService::daysOf($leave),
            // วันรับค่าจ้าง / ไม่รับค่าจ้าง (ใบก่อน 11 ธ.ค. 2569 นับเป็นรับค่าจ้างทั้งใบ)
            'paid_days' => LeaveService::paidDaysOf($leave),
            'unpaid_days' => $leave->unpaid_days ?? 0.0,
            'original_period' => $leave->original_period,
            'period_change_reason' => $leave->period_change_reason,
            'reason' => $leave->reason,
            'status' => $leave->status,
            // ขั้นที่ใบลา Intern รออยู่ lead / hr / sa · null = ใบลาทั่วไป ซึ่งดูขั้นจาก approval
            'approval_step' => $leave->approval_step !== null && in_array($leave->status, [LeaveRequest::PENDING, LeaveRequest::NEED_REASON], true)
                ? ApprovalSteps::currentKey($leave) : $leave->approval_step,
            'approval' => ApprovalSteps::present($leave, null),
            'lead_approved_at' => $leave->lead_approved_at?->toIso8601String(),
            // ความเห็นล่าสุดของผู้อนุมัติ (ปฏิเสธหรือขอเหตุผลเพิ่ม) จาก APPROVAL_LOG ของ Feature 7
            'ceo_comment' => ApprovalLog::latestComment(ApprovalLog::TYPE_LEAVE, $leave->id),
            'edit_count' => $leave->reason_edit_count,
            // หน้าจอใช้ can_edit และ can_attach ตัดสินปุ่มแก้ไขและแนบไฟล์ (เกณฑ์เดียวกับ LeaveService::edit และ attachCertificate)
            'can_edit' => $leave->canBeEdited(),
            'can_attach' => $leave->canAttachFile(),
            'edited_at' => $leave->edited_at?->toIso8601String(),
            'attachments' => $leave->attachments->map(fn (Attachment $a) => ['id' => $a->id, 'name' => $a->original_name])->all(),
            'has_attachment' => $leave->attachments->isNotEmpty(),
            'medical_cert_name' => $leave->attachments->first()?->original_name,
            'created_at' => $leave->created_at?->toIso8601String(),
        ];
    }
}
