<?php

namespace App\Http\Controllers\Api\V1\Employees;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Resources\Employees\EmployeeDetailResource;
use App\Http\Resources\Employees\EmployeeListResource;
use App\Http\Resources\Employees\ResignationRequestResource;
use App\Models\Company;
use App\Models\Employee;
use App\Models\EmployeeProfile;
use App\Models\Employment;
use App\Models\Role;
use App\Models\SystemSetting;
use App\Models\User;
use App\Support\Employees\EmployeeOptions;
use App\Support\Employees\EmployeeTypeConverter;
use App\Support\Employees\EmployeeValidator;
use App\Support\Employees\EmployeeWriter;
use App\Support\Employees\InternshipPeriod;
use App\Support\Employees\ResignationService;
use App\Support\RoleCatalog;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Validation\Rule;

/**
 * ข้อมูลพนักงาน (Feature 3)
 * ADR-0006 ชั้นที่ 1 ตรวจ role ที่ route: จัดการได้ SA, ADMIN, HR · ทุก role ดูข้อมูลตนเองที่ /employees/me
 * ชั้นที่ 2 กรองบริษัทด้วย Employee::visibleTo (บริษัทอื่นได้ 404)
 * ชั้นที่ 3 HR และ Admin แก้ บันทึกลาออก และรับกลับได้เฉพาะพนักงานที่บัญชีเป็น Employee หรือ Lead
 */
class EmployeeController extends Controller
{
    private const DETAIL_RELATIONS = [
        'profile', 'contact', 'addresses', 'emergencyContacts', 'user.role', 'employment.supervisor.profile',
        'employment.supervisor.user', 'employment.calendar', 'org.company', 'org.position', 'org.team', 'org.location', 'periods.company',
        'openResignation', 'heldAssets',
    ];

    public function options(): JsonResponse
    {
        return response()->json(['data' => EmployeeOptions::all()]);
    }

    /**
     * ช่วยกรอกฟอร์มนักศึกษาฝึกงานและหน้าต่างแปลงประเภท (21 ธ.ค. 2569): วันสิ้นสุด วันแจ้งเตือน และระยะเวลาฝึกงาน
     * นับเป็นจำนวนวันเหมือนทดลองงาน (วันเริ่มเป็นวันที่ 1) · company_id ว่าง = บริษัทของผู้ใช้ · อ่านจาก SYSTEM_SETTING ทุกครั้ง
     */
    public function internshipPeriod(Request $request): JsonResponse
    {
        $data = $request->validate([
            'company_id' => ['nullable', 'integer'],
            'start_date' => ['required', 'date_format:Y-m-d'],
        ], [
            'start_date.required' => 'กรุณาระบุวันเริ่มฝึกงาน',
            'start_date.date_format' => 'วันเริ่มฝึกงานต้องเป็นรูปแบบ YYYY-MM-DD',
        ]);
        $actor = $request->user();
        // ADR-0006 ชั้นที่ 2: HR และ Admin ดูกติกาได้เฉพาะบริษัทตน
        $companyId = $actor->isSuperAdmin() && isset($data['company_id']) ? (int) $data['company_id'] : $actor->companyId();
        $setting = $companyId !== null ? SystemSetting::forCompany($companyId) : null;
        if ($setting?->internship_days === null) {
            throw new ApiException(409, 'INTERNSHIP_RULES_MISSING', 'บริษัทนี้ยังไม่ได้ตั้งจำนวนวันฝึกงาน กรุณาให้ Super admin ตั้งค่าที่หน้าตั้งค่าระบบก่อน');
        }

        $window = InternshipPeriod::window($data['start_date'], $setting->internship_days, (int) $setting->internship_alert_days);

        return response()->json(['data' => [
            'days' => $setting->internship_days,
            'alert_days' => (int) $setting->internship_alert_days,
            'start_date' => $data['start_date'],
            'end_date' => $window['end_date'],
            'alert_date' => $window['alert_date'],
            'duration' => InternshipPeriod::duration($data['start_date'], $window['end_date']),
        ]]);
    }

    public function index(Request $request): AnonymousResourceCollection
    {
        $request->validate([
            'q' => ['nullable', 'string', 'max:100'],
            // intern / foreign / pending_verification = กดการ์ดสรุปเพื่อกรอง (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan EK1)
            'status' => ['nullable', Rule::in(['active', 'probation', 'intern', 'foreign', 'pending_verification', 'resigned', 'all'])],
            'company_id' => ['nullable', 'integer'],
            'team_id' => ['nullable', 'integer'],
            'position_id' => ['nullable', 'integer'],
            'employee_type' => ['nullable', Rule::in(array_keys(EmployeeOptions::EMPLOYEE_TYPES))],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ], ['status.in' => 'สถานะต้องเป็น active, probation, intern, foreign, pending_verification, resigned หรือ all', 'employee_type.in' => 'ประเภทพนักงานไม่ถูกต้อง']);

        // ค่าตั้งค่าฝึกงานของทุกบริษัทครั้งเดียว ให้แถวนักศึกษาฝึกงานคำนวณวันที่เหลือ (EmployeeListResource)
        $request->attributes->set('internship_settings', SystemSetting::query()->get(['company_id', 'internship_days'])->keyBy('company_id'));

        $search = trim((string) $request->input('q'));
        $scoped = Employee::query()
            ->visibleTo($request->user())
            ->when($request->filled('company_id'), fn (Builder $q) => $q->whereHas('org', fn (Builder $o) => $o->where('company_id', $request->integer('company_id'))))
            ->when($request->filled('team_id'), fn (Builder $q) => $q->whereHas('org', fn (Builder $o) => $o->where('team_id', $request->integer('team_id'))))
            // ตัวกรองตำแหน่งในหน้ารายชื่อพนักงาน (หน้าจอส่งมาแล้วแต่ Backend ไม่เคยกรอง · แก้ 18 ธ.ค. 2569 · test-plan EF1)
            ->when($request->filled('position_id'), fn (Builder $q) => $q->whereHas('org', fn (Builder $o) => $o->where('position_id', $request->integer('position_id'))));
        $summary = $this->summary(clone $scoped);

        $employees = $scoped
            ->with(['profile', 'user.role', 'employment', 'org.company', 'org.position', 'org.team', 'openResignation'])
            ->when($request->filled('employee_type'), fn (Builder $q) => $q->whereHas('employment', fn (Builder $e) => $e->where('employee_type', $request->input('employee_type'))))
            ->tap(fn (Builder $q) => $this->filterStatus($q, (string) $request->input('status', 'active')))
            ->when($search !== '', fn (Builder $q) => $q->where(fn (Builder $w) => $w
                ->where('employee_code', 'like', EmployeeProfile::likeTerm($search))
                ->orWhereHas('user', fn (Builder $u) => $u->where('email', 'like', EmployeeProfile::likeTerm($search)))
                // ชื่อ นามสกุล ชื่อเล่น และชื่อเต็ม ทั้งไทยและอังกฤษ (test-plan NS1)
                ->orWhereHas('profile', fn (Builder $p) => $p->matchingName($search))))
            // นักศึกษาฝึกงานอยู่ท้ายสุดของรายการ (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN22) เรียงที่ฐานข้อมูลเพื่อให้ถูกต้องข้ามหน้า
            ->orderByRaw("(SELECT COUNT(*) FROM employments WHERE employments.employee_id = employees.id AND employments.employee_type = 'intern')")
            // เรียงตาม role ของบัญชีสูงไปต่ำเหมือนหน้าบัญชีผู้ใช้ คนที่ยังไม่มีบัญชีอยู่ท้าย แล้วตามรหัสพนักงาน (ผู้ใช้สั่ง 18 ธ.ค. 2569 · test-plan EO1)
            ->orderByRaw(Role::rankSql('(SELECT users.role_id FROM users WHERE users.employee_id = employees.id LIMIT 1)'))
            ->orderBy('employee_code')
            ->paginate($request->integer('per_page', 20))
            ->withQueryString();

        return EmployeeListResource::collection($employees)->additional(['meta' => ['summary' => $summary]]);
    }

    /** Lead ดูได้เฉพาะสมาชิกทีมตน (Employee::visibleTo) และไม่เห็นข้อมูลส่วนบุคคล เพราะสิทธิ์ของ Lead คือภาพรวมทีม (ADR-0006) */
    public function show(Request $request, int $employee): EmployeeDetailResource
    {
        /** @var User $actor */
        $actor = $request->user();
        $target = $this->findVisible($request, $employee);

        return (new EmployeeDetailResource($target))->limited($actor->hasRole('LEAD') && $target->id !== $actor->employee_id);
    }

    /**
     * ตัวเลขสรุปในขอบเขตที่ผู้ใช้เห็น (ก่อนกรองสถานะและประเภท) สำหรับการ์ดสรุปในหน้ารายชื่อ
     *
     * @return array<string, int>
     */
    private function summary(Builder $scoped): array
    {
        $active = fn () => (clone $scoped)->where('status', Employee::STATUS_ACTIVE);

        return [
            'active_count' => $active()->count(),
            'resigned_count' => (clone $scoped)->where('status', Employee::STATUS_RESIGNED)->count(),
            'probation_count' => $active()->tap(fn (Builder $q) => $this->filterStatus($q, 'probation'))->count(),
            // นักศึกษาฝึกงานปัจจุบัน: เกณฑ์เดียวกับป้ายใต้ชื่อ (Employee::scopeInEmployeeGroup · test-plan EK1)
            'intern_count' => $active()->tap(fn (Builder $q) => $this->filterStatus($q, 'intern'))->count(),
            'foreign_count' => $active()->tap(fn (Builder $q) => $this->filterStatus($q, 'foreign'))->count(),
            'pending_verification_count' => $active()->tap(fn (Builder $q) => $this->filterStatus($q, 'pending_verification'))->count(),
        ];
    }

    /** ทุก role ดูข้อมูลของตนเองได้ (feature-summary.md "ดูข้อมูลของตนเอง") */
    public function me(Request $request): EmployeeDetailResource
    {
        $employeeId = $request->user()->employee_id;
        if ($employeeId === null) {
            throw new ApiException(404, 'NOT_FOUND', 'บัญชีนี้ยังไม่ได้ผูกกับข้อมูลพนักงาน');
        }

        return new EmployeeDetailResource(Employee::with(self::DETAIL_RELATIONS)->findOrFail($employeeId));
    }

    /** ตรวจทีละหน้าของฟอร์มเพิ่มพนักงาน ต้องผ่านหน้าหนึ่งก่อนไปหน้าถัดไป */
    public function validateStep(Request $request): JsonResponse
    {
        $request->validate(['step' => ['required', 'integer', Rule::in(array_keys(EmployeeValidator::STEPS))]],
            ['step.*' => 'step ต้องเป็น 1, 2 หรือ 3']);
        EmployeeValidator::validate($request->all(), $request->user(), [$request->integer('step')], EmployeeValidator::MODE_CREATE);

        return response()->json(['message' => 'ข้อมูลหน้านี้ถูกต้อง']);
    }

    public function store(Request $request): JsonResponse
    {
        $data = EmployeeValidator::validate($request->all(), $request->user(), [1, 2, 3], EmployeeValidator::MODE_CREATE);
        $employee = EmployeeWriter::create($data, $request->user());

        $email = $data['contact']['email'] ?? null;
        $message = $email !== null
            ? "เพิ่มพนักงาน {$employee->employee_code} เรียบร้อยแล้ว และส่งลิงก์ตั้งรหัสผ่านไปที่ {$email}"
            : "เพิ่มพนักงาน {$employee->employee_code} เรียบร้อยแล้ว ยังไม่ได้สร้างบัญชีผู้ใช้ เพราะยังไม่ได้ระบุอีเมลบริษัท";

        return (new EmployeeDetailResource($employee->fresh(self::DETAIL_RELATIONS)))
            ->additional(['message' => $message])
            ->response()->setStatusCode(201);
    }

    /** แก้เฉพาะหน้าที่ส่งมา ไม่บังคับกรอกเหมือนฟอร์มเพิ่ม (test-plan E11) */
    public function update(Request $request, int $employee): EmployeeDetailResource
    {
        $target = $this->findManageable($request, $employee);
        if ($target->status === Employee::STATUS_RESIGNED) {
            throw new ApiException(409, 'EMPLOYEE_RESIGNED', 'แก้ไขข้อมูลพนักงานที่ลาออกแล้วไม่ได้ ให้รับกลับเข้าทำงานก่อน');
        }

        $steps = array_keys(array_filter(EmployeeValidator::STEPS, fn ($keys) => $request->hasAny($keys)));
        if ($steps === []) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ไม่มีข้อมูลที่ต้องแก้ไข', ['profile' => ['กรุณาส่งข้อมูลอย่างน้อย 1 หน้า']]);
        }

        $data = EmployeeValidator::validate($request->all(), $request->user(), $steps, EmployeeValidator::MODE_UPDATE, $target);
        EmployeeWriter::update($target, $data, $request->user());

        return (new EmployeeDetailResource($target->fresh(self::DETAIL_RELATIONS)))
            ->additional(['message' => 'บันทึกการแก้ไขข้อมูลพนักงานเรียบร้อยแล้ว']);
    }

    /**
     * ยื่นคำขอลาออกให้ Super admin (CEO) อนุมัติ (ผู้ใช้ยืนยันกติกา 18 ธ.ค. 2569 · test-plan RS1–RS2)
     * ยังไม่เปลี่ยนสถานะหรือปิดบัญชี จนกว่าจะอนุมัติและพ้นวันที่มีผล (ResignationService) · ตอบ 202 พร้อมข้อมูลพนักงานและคำขอ
     */
    public function resign(Request $request, int $employee): JsonResponse
    {
        $target = $this->findManageable($request, $employee);
        if ($target->id === $request->user()->employee_id) {
            throw new ApiException(403, 'CANNOT_RESIGN_SELF', 'ไม่สามารถบันทึกการลาออกของตนเองได้');
        }

        $data = $request->validate([
            'end_date' => ['required', 'date_format:Y-m-d'],
            'end_reason' => ['required', Rule::in(array_keys(EmployeeOptions::END_REASONS))],
            'note' => ['nullable', 'string', 'max:500'],
        ], [
            'end_date.*' => 'กรุณาระบุวันที่มีผลลาออกในรูปแบบ YYYY-MM-DD',
            'end_reason.*' => 'กรุณาเลือกเหตุผลการสิ้นสุดการจ้าง',
            'note.max' => 'หมายเหตุยาวได้ไม่เกิน 500 ตัวอักษร',
        ]);
        $resignation = ResignationService::request($target, $data, $request->user());

        return (new EmployeeDetailResource($target->fresh(self::DETAIL_RELATIONS)))
            ->additional([
                'meta' => ['resignation_request' => (new ResignationRequestResource($resignation))->resolve($request)],
                'message' => 'ส่งคำขอลาออกให้ CEO พิจารณาอนุมัติแล้ว การลาออกจะมีผลเมื่อได้รับอนุมัติ',
            ])
            ->response()->setStatusCode(202);
    }

    public function rehire(Request $request, int $employee): EmployeeDetailResource
    {
        $target = $this->findManageable($request, $employee);
        $data = EmployeeValidator::validate($request->all(), $request->user(), [3], EmployeeValidator::MODE_REHIRE, $target);
        EmployeeWriter::rehire($target, $data, $request->user());

        return (new EmployeeDetailResource($target->fresh(self::DETAIL_RELATIONS)))
            ->additional(['message' => "รับ {$target->employee_code} กลับเข้าทำงานเรียบร้อยแล้ว (รหัสเดิม รอบการจ้างใหม่)"]);
    }

    /**
     * แปลงพนักงานเดิมเป็นนักศึกษาฝึกงาน หรือแปลงกลับเป็นพนักงานประจำ (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN11–IN18)
     * เปลี่ยนประเภทพนักงานและ role ของบัญชี (Employee ↔ Intern) ในครั้งเดียว · วันสิ้นสุดการฝึกงานคำนวณจากวันเริ่มฝึกงาน ซึ่งเป็นวันเดียวกับวันเริ่มงานเสมอ (IN39)
     */
    public function convertType(Request $request, int $employee): EmployeeDetailResource
    {
        $target = $this->findManageable($request, $employee);
        $data = $request->validate([
            'to' => ['required', Rule::in([EmployeeTypeConverter::TO_INTERN, EmployeeTypeConverter::TO_REGULAR])],
            'internship_start_date' => ['nullable', 'date_format:Y-m-d'],
            // วิธีกำหนดวันสิ้นสุด (22 ธ.ค. 2569) ไม่ส่ง = auto · custom ใช้ internship_end_date ว่าง = ยังไม่ทราบ (ตรวจไม่ก่อนวันเริ่มใน EmployeeTypeConverter)
            'internship_end_mode' => ['nullable', Rule::in([Employment::END_AUTO, Employment::END_CUSTOM])],
            'internship_end_date' => ['nullable', 'date_format:Y-m-d'],
            'employment_type' => ['nullable', Rule::in(array_keys(EmployeeOptions::INTERN_EMPLOYMENT_TYPES))],
            'employee_type' => ['required_if:to,'.EmployeeTypeConverter::TO_REGULAR, 'nullable', Rule::in(EmployeeOptions::regularEmployeeTypes())],
            'reason' => ['nullable', 'string', 'max:500'],
        ], [
            'to.*' => 'กรุณาเลือกประเภทที่ต้องการแปลง (นักศึกษาฝึกงาน หรือพนักงานประจำ)',
            'internship_start_date.date_format' => 'วันเริ่มฝึกงานต้องเป็นรูปแบบ YYYY-MM-DD',
            'internship_end_mode.in' => 'กรุณาเลือกวิธีกำหนดวันสิ้นสุดการฝึกงาน (ตามค่าบริษัท หรือกำหนดเอง)',
            'internship_end_date.date_format' => 'วันสิ้นสุดการฝึกงานต้องเป็นรูปแบบ YYYY-MM-DD',
            'employment_type.in' => 'ประเภทการจ้างงานของนักศึกษาฝึกงานเลือกได้เฉพาะ ได้รับค่าจ้าง หรือ ไม่ได้รับค่าจ้าง',
            'employee_type.required_if' => 'กรุณาเลือกประเภทพนักงานที่ต้องการแปลงกลับ',
            'employee_type.in' => 'ประเภทพนักงานไม่ถูกต้อง',
            'reason.max' => 'เหตุผลยาวได้ไม่เกิน 500 ตัวอักษร',
        ]);
        EmployeeTypeConverter::convert($target, $data, $request->user());

        $message = $data['to'] === EmployeeTypeConverter::TO_INTERN
            ? "แปลง {$target->employee_code} เป็นนักศึกษาฝึกงานเรียบร้อยแล้ว ระบบเปลี่ยน role ของบัญชีเป็น Intern"
            : "แปลง {$target->employee_code} กลับเป็นพนักงานประจำเรียบร้อยแล้ว ระบบเปลี่ยน role ของบัญชีเป็น Employee";

        return (new EmployeeDetailResource($target->fresh(self::DETAIL_RELATIONS)))->additional(['message' => $message]);
    }

    /**
     * รายชื่อบริษัทปลายทางสำหรับย้ายพนักงาน ส่งเฉพาะ id ชื่อ และสาขา (ADR-0006 ข้อยกเว้นการย้ายบริษัท)
     * Admin และ HR เห็นบริษัทอื่นได้เฉพาะรายการนี้ ข้อมูลอื่นของบริษัทอื่นยังเปิดไม่ได้
     */
    public function transferCompanies(): JsonResponse
    {
        return response()->json(['data' => Company::orderBy('id')->get(['id', 'name', 'branch'])]);
    }

    /**
     * ย้ายพนักงานไปบริษัทอื่น นับอายุงานต่อเนื่อง (ตกลง 17 ธ.ค. 2569 · test-plan TR1–TR5)
     * SA, Admin, HR · Admin และ HR ย้ายได้เฉพาะพนักงานบริษัทตนที่เป็น Employee หรือ Lead และหลังย้ายจะไม่เห็นคนนั้นอีก
     */
    public function transfer(Request $request, int $employee): EmployeeDetailResource
    {
        $target = $this->findManageable($request, $employee);
        if ($target->status === Employee::STATUS_RESIGNED) {
            throw new ApiException(409, 'EMPLOYEE_RESIGNED', 'ย้ายบริษัทได้เฉพาะพนักงานที่ยังทำงานอยู่ ผู้ลาออกให้รับกลับเข้าทำงานในบริษัทใหม่แทน');
        }
        if ($target->id === $request->user()->employee_id) {
            throw new ApiException(403, 'CANNOT_TRANSFER_SELF', 'ไม่สามารถย้ายบริษัทของตนเองได้');
        }

        $data = $request->validate([
            'company_id' => ['required', 'integer', Rule::exists('companies', 'id'), Rule::notIn([$target->org?->company_id])],
            'note' => ['nullable', 'string', 'max:500'],
        ], [
            'company_id.exists' => 'ไม่พบบริษัทที่เลือก',
            'company_id.not_in' => 'พนักงานสังกัดบริษัทนี้อยู่แล้ว กรุณาเลือกบริษัทอื่น',
            'company_id.*' => 'กรุณาเลือกบริษัทที่จะย้ายไป',
            'note.max' => 'หมายเหตุยาวได้ไม่เกิน 500 ตัวอักษร',
        ]);

        $company = Company::findOrFail($data['company_id']);
        $setting = SystemSetting::forCompany($company->id);
        if ($setting === null) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
                ['company_id' => ['บริษัทนี้ยังไม่ได้ตั้งค่ากติกาทั้งบริษัท กรุณาให้ Super admin ตั้งค่าที่หน้าตั้งค่าระบบก่อน']]);
        }

        $timesReset = EmployeeWriter::transfer($target, $company, $setting, $request->user(), $data['note'] ?? null);

        $message = "ย้าย {$target->employee_code} ไปบริษัท {$company->name} เรียบร้อยแล้ว อายุงานและทดลองงานนับต่อเนื่อง"
            .' · กรุณากำหนดทีม ตำแหน่ง ปฏิทินวันหยุด และประธานเจ้าหน้าที่บริหารของบริษัทใหม่ที่หน้าแก้ไขพนักงาน';
        if ($timesReset) {
            $message .= ' · เวลาเข้า-ออกงานเดิมอยู่นอกช่วงของบริษัทใหม่ จึงเปลี่ยนเป็นเวลางานของบริษัทใหม่';
        }

        return (new EmployeeDetailResource($target->fresh(self::DETAIL_RELATIONS)))->additional(['message' => $message]);
    }

    /**
     * ลบพนักงานถาวรพร้อมข้อมูลทั้งหมด route เปิดให้เฉพาะ Super admin (ADR-0006 ชั้นที่ 1)
     * ห้ามลบตนเองและห้ามลบบัญชี Super admin และต้องพิมพ์รหัสพนักงานให้ตรงเพื่อยืนยัน (test-plan FD1–FD6)
     */
    public function forceDelete(Request $request, int $employee): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $target = $this->findVisible($request, $employee);

        if ($target->id === $actor->employee_id) {
            throw new ApiException(403, 'CANNOT_DELETE_SELF', 'ไม่สามารถลบข้อมูลพนักงานของตนเองได้');
        }
        if ($target->user?->isSuperAdmin()) {
            throw new ApiException(403, 'CANNOT_DELETE_SUPER_ADMIN', 'ไม่สามารถลบพนักงานที่มีบทบาท Super admin ได้');
        }

        $data = $request->validate([
            'confirm_code' => ['required', 'string', Rule::in([$target->employee_code])],
            'reason' => ['nullable', 'string', 'max:500'],
        ], [
            'confirm_code.required' => 'กรุณาพิมพ์รหัสพนักงานเพื่อยืนยันการลบ',
            'confirm_code.*' => 'รหัสพนักงานที่พิมพ์ไม่ตรงกับพนักงานที่จะลบ',
            'reason.max' => 'เหตุผลยาวได้ไม่เกิน 500 ตัวอักษร',
        ]);

        $code = $target->employee_code;
        EmployeeWriter::forceDelete($target, $actor, $data['reason'] ?? null);

        return response()->json(['message' => "ลบพนักงาน {$code} และข้อมูลทั้งหมดออกจากระบบถาวรเรียบร้อยแล้ว"]);
    }

    /**
     * ผู้ลาออกซ่อนจากรายชื่อเป็นค่าเริ่มต้น (er-diagram.md EMPLOYEE.status)
     * probation / intern / foreign / pending_verification = การ์ดสรุป ใช้เกณฑ์เดียวกับตัวเลขบนการ์ด (summary) เพื่อให้จำนวนแถวตรงกับการ์ด
     */
    private function filterStatus(Builder $query, string $status): void
    {
        match ($status) {
            'active' => $query->where('status', Employee::STATUS_ACTIVE),
            'probation' => $query->where('status', Employee::STATUS_ACTIVE)
                ->whereHas('employment', fn (Builder $e) => $e->where('employee_type', Employment::PROBATIONARY)),
            'intern' => $query->where('status', Employee::STATUS_ACTIVE)->inEmployeeGroup('intern'),
            'foreign' => $query->where('status', Employee::STATUS_ACTIVE)
                ->whereHas('profile', fn (Builder $p) => $p->where('nationality_type', EmployeeProfile::FOREIGN)),
            'pending_verification' => $query->where('status', Employee::STATUS_ACTIVE)
                ->whereHas('user', fn (Builder $u) => $u->whereNull('password')->where('is_active', true)),
            'resigned' => $query->where('status', Employee::STATUS_RESIGNED),
            default => null,
        };
    }

    private function findVisible(Request $request, int $id): Employee
    {
        return Employee::query()->visibleTo($request->user())->with(self::DETAIL_RELATIONS)->findOrFail($id);
    }

    /** ADR-0006 ชั้นที่ 3: HR และ Admin จัดการได้เฉพาะพนักงานที่บัญชีเป็น Employee หรือ Lead (เหมือนหน้าบัญชีผู้ใช้) */
    private function findManageable(Request $request, int $id): Employee
    {
        /** @var User $actor */
        $actor = $request->user();
        $target = $this->findVisible($request, $id);
        $targetRole = $target->user?->roleCode();

        if (! $actor->isSuperAdmin() && $targetRole !== null && ! in_array($targetRole, RoleCatalog::GENERAL_ROLES, true)) {
            throw new ApiException(403, 'FORBIDDEN', 'ท่านจัดการข้อมูลได้เฉพาะพนักงานที่มีบทบาท Employee หรือ Lead');
        }

        return $target;
    }
}
