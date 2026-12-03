<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

// ADR-0003: ทุก endpoint อยู่ใต้ /api/v1 ชื่อ resource เป็นพหูพจน์ kebab-case
Route::prefix('v1')->group(function () {
    // ใช้ตรวจว่า React ต่อกับ API ได้ และเวลาของระบบเป็น Asia/Bangkok
    Route::get('/health', fn () => [
        'status' => 'ok',
        'time' => now()->toIso8601String(),
        'timezone' => config('app.timezone'),
    ]);

    Route::middleware('auth:sanctum')->group(function () {
        Route::get('/me', fn (Request $request) => $request->user());
    });
});
