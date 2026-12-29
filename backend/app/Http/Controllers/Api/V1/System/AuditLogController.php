<?php

namespace App\Http\Controllers\Api\V1\System;

use App\Http\Controllers\Controller;
use App\Http\Resources\AuditLogResource;
use App\Models\AuditLog;
use App\Models\EmployeeProfile;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

/** หน้าประวัติระบบ (Audit Log) ของ mockup · Super admin เท่านั้น (Feature 14) */
class AuditLogController extends Controller
{
    public const TABLES = ['USER_ACCOUNT', 'ROLE_PERMISSION', 'COMPANY', 'POSITION', 'TEAM', 'ORG_CHART_LAYOUT', 'EMPLOYEE', 'ATTENDANCE', 'LEAVE_TYPE', 'LEAVE_QUOTA', 'HOLIDAY_CALENDAR', 'HOLIDAY', 'PROBATION', 'ASSET', 'OFFICE_LOCATION', 'SYSTEM_SETTING', 'APPROVAL_FLOW', 'NOTIFICATION_SETTING', 'NOTIFICATION_CHANNEL', 'REPORT_ISSUE', 'FEEDBACK_POST', 'FEEDBACK_REPLY'];

    public function index(Request $request): AnonymousResourceCollection
    {
        $request->validate([
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date', 'after_or_equal:from'],
            'target_table' => ['nullable', 'string', 'max:50'],
            'action' => ['nullable', 'in:create,update,delete'],
            'search' => ['nullable', 'string', 'max:100'],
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
            // ค้นจากอีเมลผู้แก้ไข บริษัท ตาราง รหัสเป้าหมาย เหตุผล และค่าก่อน–หลัง (ประวัติระบบไม่เก็บเลขบัตร จึงค้นใน json ได้)
            ->when($request->filled('search'), function ($q) use ($request) {
                $text = $request->string('search')->trim()->value();
                $term = EmployeeProfile::likeTerm($text);
                // คอลัมน์ json เทียบแบบสนตัวพิมพ์เล็กใหญ่ จึงแปลงเป็นตัวเล็กทั้งสองฝั่ง
                $lower = mb_strtolower($term);
                $q->where(fn ($w) => $w->where('reason', 'like', $term)
                    ->orWhere('target_table', 'like', $term)
                    ->when(ctype_digit($text), fn ($id) => $id->orWhere('target_id', $text))
                    ->orWhereRaw('LOWER(old_values) LIKE ?', [$lower])->orWhereRaw('LOWER(new_values) LIKE ?', [$lower])
                    ->orWhereHas('company', fn ($c) => $c->where('name', 'like', $term))
                    ->orWhereHas('user', fn ($u) => $u->where('email', 'like', $term)));
            })
            ->orderByDesc('acted_at')
            ->orderByDesc('id')
            ->paginate(50)
            ->withQueryString();

        return AuditLogResource::collection($logs)->additional(['filters' => ['target_tables' => self::TABLES]]);
    }
}
