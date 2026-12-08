<?php

use App\Http\Controllers\Api\V1\Accounts\AccountController;
use App\Http\Controllers\Api\V1\Accounts\RoleController;
use App\Http\Controllers\Api\V1\Auth\AccountSetupController;
use App\Http\Controllers\Api\V1\Auth\AuthController;
use App\Http\Controllers\Api\V1\Auth\PasswordController;
use App\Http\Controllers\Api\V1\Auth\PasswordResetController;
use App\Http\Controllers\Api\V1\Employees\EmployeeController;
use App\Http\Controllers\Api\V1\Organization\CompanyController;
use App\Http\Controllers\Api\V1\Organization\LeadCandidateController;
use App\Http\Controllers\Api\V1\Organization\OfficeLocationController;
use App\Http\Controllers\Api\V1\Organization\PositionController;
use App\Http\Controllers\Api\V1\Organization\TeamController;
use App\Http\Controllers\Api\V1\Settings\LeaveTypeController;
use App\Http\Controllers\Api\V1\Settings\SystemSettingController;
use App\Http\Controllers\Api\V1\System\AuditLogController;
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

    // Feature 2 · องค์กร: เพิ่ม แก้ และลบ ได้เฉพาะ Super admin (feature-summary.md, er-diagram.md จ.2 ข้อ B6)
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA'])->group(function () {
        Route::apiResource('companies', CompanyController::class)->only(['store', 'update', 'destroy'])->whereNumber('company');
        Route::apiResource('positions', PositionController::class)->only(['store', 'update', 'destroy'])->whereNumber('position');
        Route::apiResource('teams', TeamController::class)->only(['store', 'update', 'destroy'])->whereNumber('team');
        Route::apiResource('office-locations', OfficeLocationController::class)->only(['store', 'update', 'destroy'])
            ->parameters(['office-locations' => 'office_location'])->whereNumber('office_location');
        Route::get('/organization/lead-candidates', LeadCandidateController::class)->name('organization.lead-candidates');
    });

    // Feature 3 · ข้อมูลพนักงาน: ทุก role ดูข้อมูลของตนเอง
    Route::middleware(['auth:sanctum', 'account.active'])->group(function () {
        Route::get('/employees/me', [EmployeeController::class, 'me'])->name('employees.me');
    });

    // Feature 3 · ข้อมูลพนักงาน: SA, ADMIN, HR จัดการ (Admin และ HR เฉพาะบริษัทตน ตรวจใน Employee::visibleTo)
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA,ADMIN,HR'])->prefix('employees')->name('employees.')->group(function () {
        Route::get('/', [EmployeeController::class, 'index'])->name('index');
        Route::get('/options', [EmployeeController::class, 'options'])->name('options');
        Route::post('/validate-step', [EmployeeController::class, 'validateStep'])->name('validate-step');
        Route::post('/', [EmployeeController::class, 'store'])->name('store');
        Route::get('/{employee}', [EmployeeController::class, 'show'])->whereNumber('employee')->name('show');
        Route::put('/{employee}', [EmployeeController::class, 'update'])->whereNumber('employee')->name('update');
        Route::post('/{employee}/resign', [EmployeeController::class, 'resign'])->whereNumber('employee')->name('resign');
        Route::post('/{employee}/rehire', [EmployeeController::class, 'rehire'])->whereNumber('employee')->name('rehire');
    });

    // Feature 14 · ตั้งค่าระบบและประวัติระบบ: Super admin เท่านั้น
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA'])->group(function () {
        Route::get('/system-settings', [SystemSettingController::class, 'index'])->name('system-settings.index');
        Route::put('/system-settings/{company}', [SystemSettingController::class, 'update'])
            ->whereNumber('company')->name('system-settings.update');
        Route::apiResource('leave-types', LeaveTypeController::class)->only(['index', 'store', 'update'])
            ->parameters(['leave-types' => 'leave_type'])->whereNumber('leave_type');
        Route::get('/audit-logs', [AuditLogController::class, 'index'])->name('audit-logs.index');
    });
});
