<?php

use App\Http\Controllers\Api\V1\Accounts\AccountController;
use App\Http\Controllers\Api\V1\Accounts\RoleController;
use App\Http\Controllers\Api\V1\Auth\AccountSetupController;
use App\Http\Controllers\Api\V1\Auth\AuthController;
use App\Http\Controllers\Api\V1\Auth\PasswordController;
use App\Http\Controllers\Api\V1\Auth\PasswordResetController;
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

    // Feature 14 · ประวัติระบบ (Audit Log): Super admin เท่านั้น
    Route::middleware(['auth:sanctum', 'account.active', 'role:SA'])->group(function () {
        Route::get('/audit-logs', [AuditLogController::class, 'index'])->name('audit-logs.index');
    });
});
