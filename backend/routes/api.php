<?php

use App\Http\Controllers\Api\V1\Accounts\AccountController;
use App\Http\Controllers\Api\V1\Accounts\AvatarController;
use App\Http\Controllers\Api\V1\Accounts\RoleController;
use App\Http\Controllers\Api\V1\Approvals\ApprovalController;
use App\Http\Controllers\Api\V1\Approvals\InternLeaveApprovalController;
use App\Http\Controllers\Api\V1\Approvals\LeaveApprovalController;
use App\Http\Controllers\Api\V1\Approvals\TimeCorrectionApprovalController;
use App\Http\Controllers\Api\V1\Assets\AssetController;
use App\Http\Controllers\Api\V1\Assets\AssetRequestController;
use App\Http\Controllers\Api\V1\Attachments\MyAttachmentController;
use App\Http\Controllers\Api\V1\Attendance\AttendanceController;
use App\Http\Controllers\Api\V1\Attendance\AttendancePurgeController;
use App\Http\Controllers\Api\V1\Attendance\DevAttendanceController;
use App\Http\Controllers\Api\V1\Attendance\EarlyLeaveRequestController;
use App\Http\Controllers\Api\V1\Attendance\TimeCorrectionController;
use App\Http\Controllers\Api\V1\Auth\AccountSetupController;
use App\Http\Controllers\Api\V1\Auth\AuthController;
use App\Http\Controllers\Api\V1\Auth\PasswordController;
use App\Http\Controllers\Api\V1\Auth\PasswordResetController;
use App\Http\Controllers\Api\V1\Dashboard\DashboardController;
use App\Http\Controllers\Api\V1\Employees\EmployeeController;
use App\Http\Controllers\Api\V1\Employees\ResignationApprovalController;
use App\Http\Controllers\Api\V1\Feedback\FeedbackController;
use App\Http\Controllers\Api\V1\Holidays\CalendarEventController;
use App\Http\Controllers\Api\V1\Holidays\HolidayCalendarController;
use App\Http\Controllers\Api\V1\Holidays\HolidayController;
use App\Http\Controllers\Api\V1\Holidays\ThaiHolidayController;
use App\Http\Controllers\Api\V1\Leave\LeaveController;
use App\Http\Controllers\Api\V1\LeaveQuota\LeaveQuotaController;
use App\Http\Controllers\Api\V1\Notifications\NotificationController;
use App\Http\Controllers\Api\V1\Notifications\NotificationSettingController;
use App\Http\Controllers\Api\V1\Organization\CompanyController;
use App\Http\Controllers\Api\V1\Organization\LeadCandidateController;
use App\Http\Controllers\Api\V1\Organization\OfficeLocationController;
use App\Http\Controllers\Api\V1\Organization\OrganizationChartController;
use App\Http\Controllers\Api\V1\Organization\OrgChartLayoutController;
use App\Http\Controllers\Api\V1\Organization\PositionController;
use App\Http\Controllers\Api\V1\Organization\TeamController;
use App\Http\Controllers\Api\V1\PatchNotes\PatchNoteController;
use App\Http\Controllers\Api\V1\Probation\InternshipController;
use App\Http\Controllers\Api\V1\Probation\ProbationController;
use App\Http\Controllers\Api\V1\Reports\MonthlyReportController;
use App\Http\Controllers\Api\V1\Settings\ApprovalFlowController;
use App\Http\Controllers\Api\V1\Settings\LeaveTypeController;
use App\Http\Controllers\Api\V1\Settings\SystemSettingController;
use App\Http\Controllers\Api\V1\System\AuditLogController;
use App\Http\Middleware\DevTimeTravel;
use App\Models\NotificationSetting;
use Illuminate\Support\Facades\Route;

// ADR-0003: ทุก endpoint อยู่ใต้ /api/v1 ชื่อ resource เป็นพหูพจน์ kebab-case
Route::prefix('v1')->name('api.v1.')->group(function () {
    // ใช้ตรวจว่า React ต่อกับ API ได้ และเวลาของระบบเป็น Asia/Bangkok
    Route::get('/health', fn () => [
        'status' => 'ok',
        'time' => now()->toIso8601String(),
        'timezone' => config('app.timezone'),
    ])->name('health');

    // Feature 1 · บัญชีผู้ใช้และ role: การเข้าใช้งานบัญชี
    Route::prefix('auth')->name('auth.')->group(function () {
        Route::post('/login', [AuthController::class, 'login'])->name('login');
        Route::post('/forgot-password', [PasswordResetController::class, 'forgot'])
            ->middleware('throttle:10,1')->name('forgot-password');
        Route::post('/reset-password', [PasswordResetController::class, 'reset'])
            ->middleware('throttle:10,1')->name('reset-password');
        Route::post('/setup-password', AccountSetupController::class)
            ->middleware('throttle:10,1')->name('setup-password'); // ชื่อนี้ต้องตรงกับ AccountSetupLink::ROUTE

        Route::middleware(['auth:sanctum', 'account.active'])->group(function () {
            Route::get('/me', [AuthController::class, 'me'])->name('me');
            Route::post('/logout', [AuthController::class, 'logout'])->name('logout');
            Route::put('/password', [PasswordController::class, 'update'])->name('password.update');
        });
    });

    // Feature 1 · บัญชีผู้ใช้และ role: หน้าบัญชีผู้ใช้และ Role (HR, Admin, Super admin)
    // ชั้นที่ 1 ของ ADR-0006 ตรวจ role ที่นี่ ชั้นที่ 2 และ 3 ตรวจใน AccountController
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR'])->group(function () {
        Route::get('/roles', [RoleController::class, 'index'])->name('roles.index');
        Route::get('/accounts', [AccountController::class, 'index'])->name('accounts.index');
        Route::get('/accounts/{account}', [AccountController::class, 'show'])->whereNumber('account')->name('accounts.show');
        Route::put('/accounts/{account}/role', [AccountController::class, 'updateRole'])->whereNumber('account')->name('accounts.role');
        Route::post('/accounts/{account}/deactivate', [AccountController::class, 'deactivate'])->whereNumber('account')->name('accounts.deactivate');
        Route::post('/accounts/{account}/activate', [AccountController::class, 'activate'])->whereNumber('account')->name('accounts.activate');
        Route::post('/accounts/{account}/resend-setup', [AccountController::class, 'resendSetup'])
            ->whereNumber('account')->middleware('throttle:6,1')->name('accounts.resend-setup');
    });

    // Feature 2 · องค์กร: อ่านรายการได้ SA, ADMIN, HR เพราะฟอร์มเพิ่มพนักงาน (Feature 3) ใช้เป็นตัวเลือก
    // Admin และ HR เห็นเฉพาะบริษัทตน (ADR-0006 ชั้นที่ 2 ใน scope visibleTo)
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR'])->group(function () {
        Route::get('/companies', [CompanyController::class, 'index'])->name('companies.index');
        Route::get('/companies/{company}', [CompanyController::class, 'show'])->whereNumber('company')->name('companies.show');
        Route::get('/positions', [PositionController::class, 'index'])->name('positions.index');
        Route::get('/teams', [TeamController::class, 'index'])->name('teams.index');
        Route::get('/office-locations', [OfficeLocationController::class, 'index'])->name('office-locations.index');
    });

    // Feature 2 · องค์กร: เพิ่มและลบบริษัทได้เฉพาะ Super admin
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA'])->group(function () {
        Route::apiResource('companies', CompanyController::class)->only(['store', 'destroy'])->whereNumber('company');
    });

    // Feature 2 · องค์กร: HR, Admin และ Super admin แก้ข้อมูลบริษัท ตำแหน่ง ทีม และจุด check in ได้
    // HR และ Admin แก้ได้เฉพาะบริษัทตน (ADR-0006 ชั้นที่ 2 ตรวจใน OrganizationController)
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR'])->group(function () {
        Route::put('/companies/{company}', [CompanyController::class, 'update'])->whereNumber('company')->name('companies.update');
        Route::apiResource('positions', PositionController::class)->only(['store', 'update', 'destroy'])->whereNumber('position');
        Route::apiResource('teams', TeamController::class)->only(['store', 'update', 'destroy'])->whereNumber('team');
        Route::apiResource('office-locations', OfficeLocationController::class)->only(['store', 'update', 'destroy'])
            ->parameters(['office-locations' => 'office_location'])->whereNumber('office_location');
        Route::get('/organization/lead-candidates', LeadCandidateController::class)->name('organization.lead-candidates');
        // แก้ไขแผนผังองค์กร มีผลกับการแสดงผลเท่านั้น (30 ธ.ค. 2569 · test-plan OC3–OC16)
        Route::get('/organization/chart/layout', [OrgChartLayoutController::class, 'show'])->name('organization.chart.layout.show');
        Route::put('/organization/chart/layout', [OrgChartLayoutController::class, 'update'])->name('organization.chart.layout.update');
        Route::delete('/organization/chart/layout', [OrgChartLayoutController::class, 'destroy'])->name('organization.chart.layout.destroy');
    });

    // Feature 2 · แผนผังองค์กรและโลโก้ที่แสดงในแผนผัง: Lead ขึ้นไป เฉพาะบริษัทตน (ผู้ใช้สั่ง 30 ธ.ค. 2569 · test-plan OC2, EB4)
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR,LEAD'])->group(function () {
        Route::get('/organization/chart', OrganizationChartController::class)->name('organization.chart');
        Route::get('/companies/{company}/logo', [CompanyController::class, 'logo'])->whereNumber('company')->name('companies.logo');
    });

    // Feature 3 · ข้อมูลพนักงาน: ทุก role ดูข้อมูลของตนเอง
    Route::middleware(['auth:sanctum', 'account.active'])->group(function () {
        Route::get('/employees/me', [EmployeeController::class, 'me'])->name('employees.me');
        // รูปโปรไฟล์ ตั้งได้เฉพาะของตน (ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan AV1–AV7)
        Route::get('/avatars', [AvatarController::class, 'index'])->name('avatars.index');
        Route::get('/avatars/{version}', [AvatarController::class, 'show'])->whereAlphaNumeric('version')->name('avatars.show');
        Route::post('/employees/me/avatar', [AvatarController::class, 'store'])->middleware('throttle:20,1')->name('employees.me.avatar.store');
    });

    // Feature 3 · ข้อมูลพนักงาน: Lead ดูรายชื่อและข้อมูลงานของสมาชิกทีมตนแบบอ่านอย่างเดียว (Employee::visibleTo)
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR,LEAD'])->prefix('employees')->name('employees.')->group(function () {
        Route::get('/', [EmployeeController::class, 'index'])->name('index');
        Route::get('/{employee}', [EmployeeController::class, 'show'])->whereNumber('employee')->name('show');
    });

    // Feature 3 · ข้อมูลพนักงาน: SA, ADMIN, HR จัดการ (Admin และ HR เฉพาะบริษัทตน ตรวจใน Employee::visibleTo)
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR'])->prefix('employees')->name('employees.')->group(function () {
        Route::get('/options', [EmployeeController::class, 'options'])->name('options');
        // ฟอร์มนักศึกษาฝึกงาน: วันสิ้นสุด วันแจ้งเตือน และระยะเวลาฝึกงานที่คำนวณจากจำนวนวันในตั้งค่าระบบ (21 ธ.ค. 2569)
        Route::get('/internship-period', [EmployeeController::class, 'internshipPeriod'])->name('internship-period');
        Route::post('/validate-step', [EmployeeController::class, 'validateStep'])->name('validate-step');
        Route::post('/', [EmployeeController::class, 'store'])->name('store');
        Route::put('/{employee}', [EmployeeController::class, 'update'])->whereNumber('employee')->name('update');
        Route::post('/{employee}/resign', [EmployeeController::class, 'resign'])->whereNumber('employee')->name('resign');
        Route::post('/{employee}/rehire', [EmployeeController::class, 'rehire'])->whereNumber('employee')->name('rehire');
        // แปลงพนักงานเดิมเป็นนักศึกษาฝึกงาน และแปลงกลับ (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN11–IN18)
        Route::post('/{employee}/convert-type', [EmployeeController::class, 'convertType'])->whereNumber('employee')->name('convert-type');
        // ย้ายบริษัท นับอายุงานต่อเนื่อง (17 ธ.ค. 2569) · รายชื่อบริษัทปลายทางส่งเฉพาะ id ชื่อ สาขา
        Route::get('/transfer-companies', [EmployeeController::class, 'transferCompanies'])->name('transfer-companies');
        Route::post('/{employee}/transfer', [EmployeeController::class, 'transfer'])->whereNumber('employee')->name('transfer');
    });

    // Feature 3 · ข้อมูลพนักงาน: ลบพนักงานถาวรพร้อมข้อมูลทั้งหมด เฉพาะ Super admin
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA'])->prefix('employees')->name('employees.')->group(function () {
        Route::delete('/{employee}', [EmployeeController::class, 'forceDelete'])->whereNumber('employee')->name('force-delete');
    });

    // Feature 3 · อนุมัติคำขอลาออก: ผู้อนุมัติตาม APPROVAL_FLOW ค่าเริ่มต้นเฉพาะ Super admin (CEO) แม้เป็นผู้ยื่นเอง (ผู้ใช้ยืนยันกติกา 18 ธ.ค. 2569)
    Route::middleware(['auth:sanctum', 'account.active', 'approver:resignation'])->prefix('approvals/resignations')->name('approvals.resignations.')->group(function () {
        Route::get('/', [ResignationApprovalController::class, 'index'])->name('index');
        Route::post('/{id}/approve', [ResignationApprovalController::class, 'approve'])->whereNumber('id')->name('approve');
        Route::post('/{id}/reject', [ResignationApprovalController::class, 'reject'])->whereNumber('id')->name('reject');
    });

    // Feature 6 · โควตาวันลา: ทุก role ดูโควตาของตนเอง
    // Feature 14 · ประเภทลา: ทุก role อ่านได้ เพราะหน้ากติกาวันลาและฟอร์มยื่นใบลาใช้ (เพิ่มและแก้ได้เฉพาะ Super admin)
    // Feature 5 · ใบลา: ทุก role ยื่นและดูใบลาของตนเอง และดูการลาของเพื่อนร่วมทีม
    Route::middleware(['auth:sanctum', 'account.active'])->group(function () {
        Route::get('/me/leave-quotas', [LeaveQuotaController::class, 'mine'])->name('me.leave-quotas');
        Route::get('/leave-types', [LeaveTypeController::class, 'index'])->name('leave-types.index');
        Route::get('/me/leaves', [LeaveController::class, 'mine'])->name('me.leaves');
        Route::get('/team/leaves', [LeaveController::class, 'team'])->name('team.leaves');
        Route::post('/leaves', [LeaveController::class, 'store'])->middleware('throttle:20,1')->name('leaves.store');
        Route::patch('/leaves/{leave}/reason', [LeaveController::class, 'updateReason'])->whereNumber('leave')->name('leaves.reason');
        // แก้เหตุผลและไฟล์แนบก่อนอนุมัติขั้นแรก (25 ธ.ค. 2569)
        Route::post('/leaves/{leave}/edit', [LeaveController::class, 'edit'])->whereNumber('leave')->middleware('throttle:20,1')->name('leaves.edit');
        // แนบไฟล์ภายหลัง (24 ธ.ค. 2569) · เฉพาะใบลาของตนเองที่ยังไม่มีไฟล์
        Route::post('/leaves/{leave}/attachments', [LeaveController::class, 'attach'])->whereNumber('leave')->middleware('throttle:20,1')->name('leaves.attachments');
        // ไฟล์แนบของคำขอตนเองทั้งใบลา คำขอแก้เวลา และคำขอออกก่อนเวลา (25 ธ.ค. 2569)
        Route::get('/me/attachments/{attachment}', MyAttachmentController::class)->whereNumber('attachment')->name('me.attachments');
        Route::post('/leaves/{leave}/cancel', [LeaveController::class, 'cancel'])->whereNumber('leave')->name('leaves.cancel');
    });

    // Feature 6 · โควตาวันลา: SA, ADMIN, HR (บริษัทตน) และ LEAD (ทีมตน) ดูรายคนและภาพรวม ผ่าน Employee::visibleTo
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR,LEAD'])->group(function () {
        Route::get('/employees/{employee}/leave-quotas', [LeaveQuotaController::class, 'show'])->whereNumber('employee')->name('employees.leave-quotas');
        Route::get('/leave-quotas/summary', [LeaveQuotaController::class, 'summary'])->name('leave-quotas.summary');
    });

    // Feature 6 · ปรับยอดโควตา: SA, ADMIN, HR
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR'])->group(function () {
        Route::post('/employees/{employee}/leave-quotas/{quota}/adjust', [LeaveQuotaController::class, 'adjust'])
            ->whereNumber(['employee', 'quota'])->name('employees.leave-quotas.adjust');
    });

    // Feature 4 · เครื่องมือทดสอบเวลา: ล้างการลงเวลาของวันที่ทดสอบของตนเอง (16 ธ.ค. 2569 ลงทะเบียนทุกเซิร์ฟเวอร์
    // แต่ controller ตรวจ TestClock::allowedFor: เฉพาะ Super admin ทุก environment · ผู้ไม่มีสิทธิ์ได้ 404)
    Route::middleware(['auth:sanctum', 'account.active', DevTimeTravel::class, 'throttle:30,1'])->group(function () {
        Route::post('/dev/attendances/reset-today', [DevAttendanceController::class, 'reset'])->name('dev.attendances.reset');
    });

    // Feature 4 · ลงเวลาและแก้เวลา: ทุก role ลงเวลาและยื่นขอแก้เวลาของตนเอง (เวลาใช้ของเซิร์ฟเวอร์เท่านั้น
    // ยกเว้นผู้มีสิทธิ์ตาม TestClock ที่ DevTimeTravel อ่าน header X-Dev-Now ได้)
    Route::middleware(['auth:sanctum', 'account.active', DevTimeTravel::class])->group(function () {
        Route::get('/attendances/today', [AttendanceController::class, 'today'])->name('attendances.today');
        Route::get('/attendances/me', [AttendanceController::class, 'mine'])->name('attendances.me');
        Route::post('/attendances/check-in', [AttendanceController::class, 'checkIn'])->middleware('throttle:20,1')->name('attendances.check-in');
        Route::post('/attendances/check-out', [AttendanceController::class, 'checkOut'])->middleware('throttle:20,1')->name('attendances.check-out');
        Route::get('/time-corrections', [TimeCorrectionController::class, 'index'])->name('time-corrections.index');
        Route::post('/time-corrections', [TimeCorrectionController::class, 'store'])->name('time-corrections.store');
        Route::patch('/time-corrections/{correction}/reason', [TimeCorrectionController::class, 'updateReason'])->whereNumber('correction')->name('time-corrections.reason');
        // แก้คำขอของตนเองก่อนอนุมัติขั้นแรก (25 ธ.ค. 2569)
        Route::post('/time-corrections/{correction}/edit', [TimeCorrectionController::class, 'edit'])->whereNumber('correction')->middleware('throttle:20,1')->name('time-corrections.edit');
        Route::delete('/time-corrections/{correction}', [TimeCorrectionController::class, 'destroy'])->whereNumber('correction')->name('time-corrections.destroy');
        // คำขอออกก่อนเวลาของตนเอง (16 ธ.ค. 2569) · ยื่นล่วงหน้าหรือย้อนหลังได้
        Route::get('/early-leave-requests', [EarlyLeaveRequestController::class, 'index'])->name('early-leave-requests.index');
        Route::post('/early-leave-requests', [EarlyLeaveRequestController::class, 'store'])->middleware('throttle:20,1')->name('early-leave-requests.store');
        Route::post('/early-leave-requests/{earlyLeave}/edit', [EarlyLeaveRequestController::class, 'edit'])->whereNumber('earlyLeave')->middleware('throttle:20,1')->name('early-leave-requests.edit');
        Route::delete('/early-leave-requests/{earlyLeave}', [EarlyLeaveRequestController::class, 'destroy'])->whereNumber('earlyLeave')->name('early-leave-requests.destroy');
    });

    // Feature 4 · อนุมัติคำขอออกก่อนเวลา: ผู้อนุมัติตาม APPROVAL_FLOW ค่าเริ่มต้น HR, Admin (บริษัทตน) และ Super admin (16 ธ.ค. 2569)
    // แยกจากกล่องรออนุมัติของ Feature 7 ซึ่งเป็นของ Super admin เท่านั้น แบบเดียวกับ /approvals/asset
    Route::middleware(['auth:sanctum', 'account.active', 'approver:early_leave'])->group(function () {
        Route::get('/approvals/early-leave', [EarlyLeaveRequestController::class, 'approvals'])->name('approvals.early-leave.index');
        Route::get('/approvals/early-leave/attachments/{attachment}', [EarlyLeaveRequestController::class, 'attachment'])->whereNumber('attachment')->name('approvals.early-leave.attachment');
        Route::post('/approvals/early-leave/{id}/approve', [EarlyLeaveRequestController::class, 'approve'])->whereNumber('id')->name('approvals.early-leave.approve');
        Route::post('/approvals/early-leave/{id}/reject', [EarlyLeaveRequestController::class, 'reject'])->whereNumber('id')->name('approvals.early-leave.reject');
    });

    // Feature 4 · ดูการลงเวลาของทุกคน: SA, ADMIN, HR (บริษัทตน) และ Lead (ทีมตน · test-plan R6, R7) ผ่าน Attendance::visibleTo
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR,LEAD'])->group(function () {
        Route::get('/attendances', [AttendanceController::class, 'index'])->name('attendances.index');
        Route::get('/attendances/{attendance}', [AttendanceController::class, 'show'])->whereNumber('attendance')->name('attendances.show');
    });

    // Feature 4 · ยกเว้นการสาย: HR, Admin และ Super admin
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR'])->group(function () {
        Route::post('/attendances/{attendance}/exempt', [AttendanceController::class, 'exempt'])->whereNumber('attendance')->name('attendances.exempt');
    });

    // Feature 4 · ล้างข้อมูลการลงเวลาของทุกคนในช่วงวันที่เลือก: Super admin เท่านั้น ทุกเซิร์ฟเวอร์ (17 ธ.ค. 2569)
    // ลบจริงพร้อมคำขอแก้เวลาและคำขอออกก่อนเวลาของช่วงนั้น · dry_run นับจำนวนก่อนลบ
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA', 'throttle:10,1'])->group(function () {
        Route::post('/attendances/purge', AttendancePurgeController::class)->name('attendances.purge');
    });

    // Feature 4 · เครื่องมือทดสอบ check in / check out แบบไม่บันทึกข้อมูล: HR, Admin และ Super admin (ใช้บนระบบจริงได้ · 15 ธ.ค. 2569)
    // ใช้ DevTimeTravel เหมือน route ลงเวลา เพื่อให้ผลตรงกับการลงเวลาจริง (นอก local ไม่สนใจ header)
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR', DevTimeTravel::class])->group(function () {
        Route::post('/attendances/test', [AttendanceController::class, 'test'])->middleware('throttle:30,1')->name('attendances.test');
    });

    // Feature 7 · ประเภทคำขอที่ผู้ใช้คนนี้เป็นผู้อนุมัติ และจำนวนที่รอตนตัดสิน (25 ธ.ค. 2569 · test-plan AF10)
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR,LEAD'])
        ->get('/approvals/my-flows', [ApprovalFlowController::class, 'mine'])->name('approvals.my-flows');

    // Feature 7 · กล่องรออนุมัติของ Super admin: ใบลาและคำขอแก้เวลาทุกขั้น ตัดสินได้เฉพาะขั้นของตน (test-plan A1, TF1)
    // คำขอทรัพย์สิน (Feature 10) แยก route ไว้ที่ /approvals/asset ในกลุ่ม Feature 10
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA'])->prefix('approvals')->name('approvals.')->group(function () {
        $type = 'leave|time_correction';
        Route::get('/', [ApprovalController::class, 'index'])->name('index');
        Route::get('/attachments/{attachment}', [ApprovalController::class, 'attachment'])->whereNumber('attachment')->name('attachment');
        Route::get('/{type}/{id}', [ApprovalController::class, 'show'])->where(['type' => $type])->whereNumber('id')->name('show');
        Route::post('/{type}/{id}/approve', [ApprovalController::class, 'approve'])->where(['type' => $type])->whereNumber('id')->name('approve');
        Route::post('/{type}/{id}/reject', [ApprovalController::class, 'reject'])->where(['type' => $type])->whereNumber('id')->name('reject');
        Route::post('/{type}/{id}/ask-reason', [ApprovalController::class, 'askReason'])->where(['type' => $type])->whereNumber('id')->name('ask-reason');
    });

    // Feature 7 · ใบลาทั่วไป และใบลาของนักศึกษาฝึกงาน สำหรับผู้อนุมัติตาม APPROVAL_FLOW (ผู้ใช้สั่ง 21 และ 25 ธ.ค. 2569)
    // ผู้ตัดสินของแต่ละขั้นตรวจใน ApprovalService · คำขอที่เห็นจำกัดด้วย ApprovalSteps::inbox
    foreach (['leaves' => ['leave', LeaveApprovalController::class], 'intern-leaves' => ['intern_leave', InternLeaveApprovalController::class]] as $path => [$flow, $controller]) {
        Route::middleware(['auth:sanctum', 'account.active', "approver:{$flow}"])->prefix("approvals/{$path}")->name("approvals.{$path}.")->group(function () use ($controller) {
            Route::get('/', [$controller, 'index'])->name('index');
            Route::get('/attachments/{attachment}', [$controller, 'attachment'])->whereNumber('attachment')->name('attachment');
            Route::get('/{id}', [$controller, 'showLeave'])->whereNumber('id')->name('show');
            Route::post('/{id}/approve', [$controller, 'approveLeave'])->whereNumber('id')->name('approve');
            Route::post('/{id}/reject', [$controller, 'rejectLeave'])->whereNumber('id')->name('reject');
            Route::post('/{id}/ask-reason', [$controller, 'askReasonLeave'])->whereNumber('id')->name('ask-reason');
        });
    }

    // Feature 7 · คำขอแก้เวลา สำหรับผู้อนุมัติตาม APPROVAL_FLOW ค่าเริ่มต้น Lead ของทีม → HR / Admin → Super admin (ผู้ใช้สั่ง 24 ธ.ค. 2569)
    // Super admin ใช้ /approvals/time_correction ได้ด้วย · ผู้ตัดสินของแต่ละขั้นตรวจใน ApprovalService
    Route::middleware(['auth:sanctum', 'account.active', 'approver:time_correction'])->prefix('approvals/time-corrections')->name('approvals.time-corrections.')->group(function () {
        Route::get('/', [TimeCorrectionApprovalController::class, 'index'])->name('index');
        Route::get('/attachments/{attachment}', [TimeCorrectionApprovalController::class, 'attachment'])->whereNumber('attachment')->name('attachment');
        Route::get('/{id}', [TimeCorrectionApprovalController::class, 'showCorrection'])->whereNumber('id')->name('show');
        Route::post('/{id}/approve', [TimeCorrectionApprovalController::class, 'approveCorrection'])->whereNumber('id')->name('approve');
        Route::post('/{id}/reject', [TimeCorrectionApprovalController::class, 'rejectCorrection'])->whereNumber('id')->name('reject');
        Route::post('/{id}/ask-reason', [TimeCorrectionApprovalController::class, 'askReasonCorrection'])->whereNumber('id')->name('ask-reason');
    });

    // Feature 8 · ทดลองงาน: SA, ADMIN, HR ดูรายการและบันทึกผล (Admin และ HR เฉพาะบริษัทตน ตรวจใน Probation::visibleTo)
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR'])->prefix('probations')->name('probations.')->group(function () {
        Route::get('/', [ProbationController::class, 'index'])->name('index');
        // นักศึกษาฝึกงานในหน้าทดลองงาน แยกจากพนักงานทดลองงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN19)
        Route::get('/internships', [InternshipController::class, 'index'])->name('internships');
        // แก้ช่วงฝึกงานรายคน (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan IN32)
        Route::put('/internships/{employee}', [InternshipController::class, 'update'])->whereNumber('employee')->name('internships.update');
        Route::get('/{probation}', [ProbationController::class, 'show'])->whereNumber('probation')->name('show');
        Route::post('/{probation}/result', [ProbationController::class, 'recordResult'])->whereNumber('probation')->name('result');
    });

    // Feature 9 · ปฏิทินวันหยุด: ทุก role ดูปฏิทินของบริษัทตน (SA ดูได้ทุกบริษัท)
    Route::middleware(['auth:sanctum', 'account.active'])->group(function () {
        Route::get('/holiday-calendars', [HolidayCalendarController::class, 'index'])->name('holiday-calendars.index');
        Route::get('/holiday-calendars/{calendar}', [HolidayCalendarController::class, 'show'])->whereNumber('calendar')->name('holiday-calendars.show');
        // ปฏิทินรวมของหน้าลงเวลา: วันหยุดของตน (หัวหน้าทีมเห็นวันหยุดของสมาชิกทีมเพิ่ม) · DevTimeTravel ให้ใช้เวลาเดียวกับหน้าลงเวลาตอนพัฒนา
        Route::get('/calendar/events', [CalendarEventController::class, 'mine'])->middleware(DevTimeTravel::class)->name('calendar.events');
    });

    // Feature 9 · ปฏิทินรวมของหน้าจัดการวันหยุด: วันเกิดทั้งบริษัท (ข้อมูลส่วนบุคคล) SA, ADMIN, HR · บริษัทอื่นได้ 404
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR', DevTimeTravel::class])->group(function () {
        Route::get('/calendar/company-events', [CalendarEventController::class, 'company'])->name('calendar.company-events');
    });

    // Feature 9 · ปฏิทินวันหยุด: SA, ADMIN, HR จัดการปฏิทินและเลือกวันสำคัญของไทยที่บริษัทหยุด (ADR-0007)
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR'])->group(function () {
        Route::post('/holiday-calendars', [HolidayCalendarController::class, 'store'])->name('holiday-calendars.store');
        Route::put('/holiday-calendars/{calendar}', [HolidayCalendarController::class, 'update'])->whereNumber('calendar')->name('holiday-calendars.update');
        Route::delete('/holiday-calendars/{calendar}', [HolidayCalendarController::class, 'destroy'])->whereNumber('calendar')->name('holiday-calendars.destroy');
        Route::post('/holiday-calendars/{calendar}/use-for-company', [HolidayCalendarController::class, 'useForCompany'])
            ->whereNumber('calendar')->middleware('throttle:10,1')->name('holiday-calendars.use-for-company');
        Route::post('/holiday-calendars/{calendar}/import-thai', [HolidayCalendarController::class, 'importThai'])
            ->whereNumber('calendar')->middleware('throttle:10,1')->name('holiday-calendars.import-thai');
        Route::post('/holiday-calendars/{calendar}/import-thai-file', [HolidayCalendarController::class, 'importThaiFile'])
            ->whereNumber('calendar')->middleware('throttle:10,1')->name('holiday-calendars.import-thai-file');
        Route::post('/holiday-calendars/{calendar}/holidays', [HolidayController::class, 'store'])->whereNumber('calendar')->name('holidays.store');
        Route::put('/holidays/{holiday}', [HolidayController::class, 'update'])->whereNumber('holiday')->name('holidays.update');
        Route::delete('/holidays/{holiday}', [HolidayController::class, 'destroy'])->whereNumber('holiday')->name('holidays.destroy');
        Route::get('/thai-holidays', [ThaiHolidayController::class, 'index'])->name('thai-holidays.index');
        Route::put('/thai-holidays/preferences', [ThaiHolidayController::class, 'updatePreferences'])->name('thai-holidays.preferences');
        Route::post('/thai-holidays/sync', [ThaiHolidayController::class, 'sync'])->middleware('throttle:10,1')->name('thai-holidays.sync');
    });

    // Feature 10 · ทรัพย์สิน: ทุก role ดูทรัพย์สินของตนเอง สแกน QR ดูชิ้นที่ว่าง และยื่นคำขอยืม คืน เปลี่ยน (บริษัทตน)
    Route::middleware(['auth:sanctum', 'account.active'])->group(function () {
        Route::get('/assets/my', [AssetController::class, 'my'])->name('assets.my');
        Route::get('/assets/available', [AssetController::class, 'available'])->name('assets.available');
        Route::get('/assets/scan/{code}', [AssetController::class, 'scan'])->where('code', '[A-Za-z0-9-]+')->name('assets.scan');
        Route::get('/asset-requests/my', [AssetRequestController::class, 'my'])->name('asset-requests.my');
        Route::post('/asset-requests', [AssetRequestController::class, 'store'])->middleware('throttle:20,1')->name('asset-requests.store');
        // ยกเลิกคำขอของตนเองที่ยังรออนุมัติ (บัค 22 ธ.ค. 2569 · test-plan AC1)
        Route::post('/asset-requests/{id}/cancel', [AssetRequestController::class, 'cancel'])->whereNumber('id')->name('asset-requests.cancel');
    });

    // Feature 10 · ทะเบียนทรัพย์สิน: HR, Admin (บริษัทตน) และ Super admin (test-plan R9)
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR'])->group(function () {
        Route::get('/assets', [AssetController::class, 'index'])->name('assets.index');
        Route::post('/assets', [AssetController::class, 'store'])->name('assets.store');
        Route::patch('/assets/{asset}', [AssetController::class, 'update'])->whereNumber('asset')->name('assets.update');
        Route::delete('/assets/{asset}', [AssetController::class, 'destroy'])->whereNumber('asset')->name('assets.destroy');
    });

    // Feature 10 · การอนุมัติคำขอทรัพย์สิน: ผู้อนุมัติตาม APPROVAL_FLOW ค่าเริ่มต้น HR, Admin (บริษัทตน) และ Super admin (test-plan A2)
    Route::middleware(['auth:sanctum', 'account.active', 'approver:asset'])->group(function () {
        Route::get('/asset-requests', [AssetRequestController::class, 'index'])->name('asset-requests.index');
        Route::post('/approvals/asset/{id}/approve', [AssetRequestController::class, 'approve'])->whereNumber('id')->name('approvals.asset.approve');
        Route::post('/approvals/asset/{id}/reject', [AssetRequestController::class, 'reject'])->whereNumber('id')->name('approvals.asset.reject');
    });

    // Feature 11 · การแจ้งเตือน: ประวัติและกติกา HR, Admin (บริษัทตน ตรวจใน controller) และ Super admin (ADR-0008)
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR'])->group(function () {
        Route::get('/notifications', [NotificationController::class, 'index'])->name('notifications.index');
        Route::get('/notifications/{notification}', [NotificationController::class, 'show'])->whereNumber('notification')->name('notifications.show');
        Route::get('/notification-settings/{company}', [NotificationSettingController::class, 'show'])->whereNumber('company')->name('notification-settings.show');
        Route::get('/notification-settings/{company}/recipients', [NotificationSettingController::class, 'recipients'])->whereNumber('company')->name('notification-settings.recipients');
        Route::put('/notification-settings/{company}/{event}', [NotificationSettingController::class, 'update'])
            ->whereNumber('company')->whereIn('event', NotificationSetting::events())->name('notification-settings.update');
    });

    // Feature 11 · การเชื่อมต่อ Slack ของบริษัท: Super admin เท่านั้น เพราะมี Bot token
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA'])->group(function () {
        Route::put('/notification-channels/{company}/slack', [NotificationSettingController::class, 'updateSlack'])->whereNumber('company')->name('notification-channels.slack.update');
        Route::post('/notification-channels/{company}/slack/test', [NotificationSettingController::class, 'testSlack'])
            ->whereNumber('company')->middleware('throttle:10,1')->name('notification-channels.slack.test');
    });

    // Feature 12 · Dashboard: หน้าแรกของทุก role (ภาพรวมบริษัท · Lead ภาพรวมทีม) ส่งเฉพาะตัวเลขรวม ไม่ส่งรายชื่อ
    // DevTimeTravel: ตอนพัฒนาใช้เวลาทดสอบเดียวกับหน้าลงเวลา เพื่อให้เห็นผลการลงเวลาที่ทำด้วยเวลาทดสอบ (ไม่มีผลนอก local)
    Route::middleware(['auth:sanctum', 'account.active', DevTimeTravel::class])->group(function () {
        Route::get('/dashboard/personal', [DashboardController::class, 'personal'])->name('dashboard.personal');
    });

    // Feature 12 · Dashboard มุมมองผู้ดูแล: SA ทั้ง 2 บริษัท · ADMIN, HR บริษัทตน · LEAD ทีมตน (ผ่าน Employee::visibleTo)
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR,LEAD', DevTimeTravel::class])->group(function () {
        Route::get('/dashboard/admin', [DashboardController::class, 'admin'])->name('dashboard.admin');
    });

    // Feature 13 · รายงานรายเดือน: HR, Admin (บริษัทตน ตรวจใน controller) และ Super admin (28 ธ.ค. 2569 · test-plan MR1–MR18)
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR'])->prefix('reports/monthly')->name('reports.monthly.')->group(function () {
        Route::get('/', [MonthlyReportController::class, 'show'])->name('show');
        Route::post('/issues', [MonthlyReportController::class, 'issue'])->middleware('throttle:20,1')->name('issue');
    });

    // Feature 14 · ตั้งค่าระบบและประวัติระบบ: Super admin เท่านั้น
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA'])->group(function () {
        // ลำดับขั้นอนุมัติของคำขอแต่ละประเภท ใช้ชุดเดียวกันทุกบริษัท (25 ธ.ค. 2569 · test-plan AF1, AF2, AF14)
        Route::get('/approval-flows', [ApprovalFlowController::class, 'index'])->name('approval-flows.index');
        Route::put('/approval-flows', [ApprovalFlowController::class, 'update'])->name('approval-flows.update');
        Route::post('/approval-flows/reset', [ApprovalFlowController::class, 'reset'])->name('approval-flows.reset');
        Route::get('/system-settings', [SystemSettingController::class, 'index'])->name('system-settings.index');
        Route::put('/system-settings/{company}', [SystemSettingController::class, 'update'])
            ->whereNumber('company')->name('system-settings.update');
        Route::apiResource('leave-types', LeaveTypeController::class)->only(['store', 'update', 'destroy'])
            ->parameters(['leave-types' => 'leave_type'])->whereNumber('leave_type');
        Route::get('/audit-logs', [AuditLogController::class, 'index'])->name('audit-logs.index');
    });

    // Feature 15 · กระดานข้อเสนอแนะ: กระดานเดียวทั้ง 2 บริษัท ทุก role อ่าน ตั้งกระทู้ ตอบ และลบของตนเอง
    // การเปลี่ยนสถานะ ปักหมุด และลบของผู้อื่น controller ตรวจ FeedbackPost::MODERATOR_ROLES (SA, ADMIN, HR · test-plan FB1–FB8)
    Route::middleware(['auth:sanctum', 'account.active'])->prefix('feedback')->name('feedback.')->group(function () {
        Route::get('/', [FeedbackController::class, 'index'])->name('index');
        Route::post('/', [FeedbackController::class, 'store'])->middleware('throttle:20,1')->name('store');
        Route::post('/read', [FeedbackController::class, 'markRead'])->name('read');
        Route::delete('/replies/{reply}', [FeedbackController::class, 'destroyReply'])->whereNumber('reply')->name('replies.destroy');
        Route::get('/{feedback}', [FeedbackController::class, 'show'])->whereNumber('feedback')->name('show');
        Route::patch('/{feedback}', [FeedbackController::class, 'update'])->whereNumber('feedback')->name('update');
        Route::delete('/{feedback}', [FeedbackController::class, 'destroy'])->whereNumber('feedback')->name('destroy');
        Route::post('/{feedback}/replies', [FeedbackController::class, 'reply'])->whereNumber('feedback')
            ->middleware('throttle:30,1')->name('replies.store');
    });

    // Feature 16 · อัปเดตระบบ: ทุก role ดูอัปเดตส่วนตัวและทำเครื่องหมายอ่านแล้ว
    // scope=all (อัปเดตของผู้ดูแล) controller ตรวจ PatchNote::STAFF_ROLES · เพิ่ม แก้ ลบ ตรวจ PatchNote::MANAGER_ROLES (SA · test-plan PN1–PN7)
    Route::middleware(['auth:sanctum', 'account.active'])->prefix('patch-notes')->name('patch-notes.')->group(function () {
        Route::get('/', [PatchNoteController::class, 'index'])->name('index');
        Route::get('/unread-count', [PatchNoteController::class, 'unreadCount'])->name('unread-count');
        Route::post('/read', [PatchNoteController::class, 'markRead'])->name('read');
        Route::post('/', [PatchNoteController::class, 'store'])->name('store');
        Route::put('/{patchNote}', [PatchNoteController::class, 'update'])->whereNumber('patchNote')->name('update');
        Route::delete('/{patchNote}', [PatchNoteController::class, 'destroy'])->whereNumber('patchNote')->name('destroy');
    });
});
