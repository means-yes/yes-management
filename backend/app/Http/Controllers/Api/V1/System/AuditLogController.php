<?php

namespace App\Http\Controllers\Api\V1\System;

use App\Http\Controllers\Controller;
use App\Http\Resources\AuditLogResource;
use App\Models\AuditLog;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

/** หน้าประวัติระบบ (Audit Log) ของ mockup · Super admin เท่านั้น (Feature 14) */
class AuditLogController extends Controller
{
    public const TABLES = ['USER_ACCOUNT', 'ROLE_PERMISSION', 'COMPANY', 'POSITION', 'TEAM', 'EMPLOYEE', 'ATTENDANCE', 'LEAVE_TYPE', 'LEAVE_QUOTA', 'HOLIDAY_CALENDAR', 'HOLIDAY', 'PROBATION', 'ASSET', 'OFFICE_LOCATION', 'SYSTEM_SETTING'];

    public function index(Request $request): AnonymousResourceCollection
    {
        $request->validate([
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date', 'after_or_equal:from'],
            'target_table' => ['nullable', 'string', 'max:50'],
            'action' => ['nullable', 'in:create,update,delete'],
        ], [
            'from.date' => 'วันที่เริ่มต้นไม่ถูกต้อง',
            'to.date' => 'วันที่สิ้นสุดไม่ถูกต้อง',
            'to.after_or_equal' => 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น',
            'action.in' => 'การกระทำต้องเป็น create, update หรือ delete',
        ]);

        $logs = AuditLog::query()
            ->with(['user', 'company'])
            ->when($request->filled('from'), fn ($q) => $q->where('acted_at', '>=', $request->date('from')->startOfDay()))
            ->when($request->filled('to'), fn ($q) => $q->where('acted_at', '<=', $request->date('to')->endOfDay()))
            ->when($request->filled('target_table'), fn ($q) => $q->where('target_table', $request->string('target_table')->value()))
            ->when($request->filled('action'), fn ($q) => $q->where('action', $request->string('action')->value()))
            ->orderByDesc('acted_at')
            ->orderByDesc('id')
            ->paginate(50)
            ->withQueryString();

        return AuditLogResource::collection($logs)->additional(['filters' => ['target_tables' => self::TABLES]]);
    }
}
