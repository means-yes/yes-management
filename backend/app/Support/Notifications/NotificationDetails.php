<?php

namespace App\Support\Notifications;

use App\Models\ApprovalFlow;
use App\Models\AssetRequest;
use App\Models\EarlyLeaveRequest;
use App\Models\Employee;
use App\Models\Employment;
use App\Models\LeaveRequest;
use App\Models\NotificationLog;
use App\Models\NotificationSetting;
use App\Models\Probation;
use App\Models\ResignationRequest;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Support\Approvals\ApprovalSteps;
use Illuminate\Database\Eloquent\Model;

/**
 * รายละเอียดของเรื่องที่แจ้ง สำหรับเปิดอ่านจากประวัติการแจ้งเตือน (24 ธ.ค. 2569 · test-plan NT15)
 * อ่านจากข้อมูลปัจจุบันในระบบผ่าน ref_type / ref_id ไม่ได้เก็บเนื้อหาอีเมล จึงใช้กับประวัติเดิมได้ · เรื่องที่ถูกลบแล้วไม่มีรายละเอียด
 */
class NotificationDetails
{
    private const MODELS = [LeaveRequest::class, TimeCorrection::class, EarlyLeaveRequest::class, AssetRequest::class, ResignationRequest::class];

    /** @return list<array{key: string, value: mixed}> หน้าจอเป็นผู้แปลชื่อช่องและจัดรูปแบบวันที่ */
    public static function for(NotificationLog $log, User $viewer): array
    {
        $record = self::record($log);
        if ($record === null) {
            return [];
        }

        $employee = match (true) {
            $record instanceof Employee => $record,
            $record instanceof TimeCorrection => $record->attendance?->employee,
            default => $record->employee,
        };
        // พนักงานย้ายบริษัทแล้ว ผู้ดูของบริษัทเดิมไม่เห็นข้อมูลปัจจุบัน (ADR-0006)
        if ($employee === null || ! Employee::query()->visibleTo($viewer)->whereKey($employee->id)->exists()) {
            return [];
        }

        $fields = ['employee' => "{$employee->employee_code} {$employee->displayName()}"] + self::fields($log, $record, $viewer);

        return collect($fields)->reject(fn ($value) => $value === null || $value === '')
            ->map(fn ($value, $key) => ['key' => $key, 'value' => $value])->values()->all();
    }

    private static function record(NotificationLog $log): ?Model
    {
        if ($log->ref_id === null) {
            return null;
        }
        $class = match ($log->ref_type) {
            'PROBATION' => Probation::class,
            'EMPLOYMENT' => Employment::class,
            'EMPLOYEE' => Employee::class,
            // คำขอบันทึก ref_type จากชื่อตารางตัวพิมพ์ใหญ่ (RequestAlerts)
            default => collect(self::MODELS)->first(fn (string $class) => strtoupper((new $class)->getTable()) === $log->ref_type),
        };

        return $class === null ? null : $class::query()->find($log->ref_id);
    }

    /** @return array<string, mixed> */
    private static function fields(NotificationLog $log, Model $record, User $viewer): array
    {
        $time = fn (?string $value) => $value === null ? null : substr($value, 0, 5);

        return match (true) {
            $record instanceof LeaveRequest => [
                'leave_type' => $record->leaveType?->name,
                'leave_type_en' => $record->leaveType?->name_en,
                'start_date' => $record->start_date->format('Y-m-d'),
                'end_date' => $record->end_date->format('Y-m-d'),
                'period' => $record->period,
                'start_time' => $time($record->start_time),
                'end_time' => $time($record->end_time),
                // เหตุผลเห็นได้เฉพาะ Super admin และ role ที่อยู่ในลำดับขั้นอนุมัติของใบลาประเภทนั้น เหมือนหน้าอนุมัติ
                'reason' => $viewer->isSuperAdmin() || ApprovalFlow::includes(ApprovalSteps::typeOf($record), (string) $viewer->roleCode()) ? $record->reason : null,
                'request_status' => $record->status,
            ],
            $record instanceof TimeCorrection => [
                'work_date' => $record->attendance->work_date->format('Y-m-d'),
                'new_check_in' => $record->new_check_in?->toIso8601String(),
                'new_check_out' => $record->new_check_out?->toIso8601String(),
                'reason' => $record->reason,
                'request_status' => $record->status,
            ],
            $record instanceof EarlyLeaveRequest => [
                'work_date' => $record->work_date->format('Y-m-d'),
                'leave_time' => $time((string) $record->leave_time),
                'reason' => $record->reason,
                'request_status' => $record->status,
            ],
            $record instanceof AssetRequest => [
                'asset_request_type' => $record->apiType(),
                'asset' => $record->asset?->name,
                'reason' => $record->reason,
                'request_status' => $record->status,
            ],
            $record instanceof ResignationRequest => [
                'resign_date' => $record->end_date->format('Y-m-d'),
                'end_reason' => $record->end_reason,
                'request_status' => $record->status,
            ],
            $record instanceof Probation => [
                'start_date' => $record->start_date->format('Y-m-d'),
                'end_date' => $record->end_date->format('Y-m-d'),
            ],
            $record instanceof Employment => [
                'start_date' => $record->internship_start_date?->format('Y-m-d'),
                'end_date' => $record->internship_end_date?->format('Y-m-d'),
            ],
            // วันเกิดส่งเฉพาะวันและเดือน ไม่ส่งปีเกิด (NT9)
            $log->event === NotificationSetting::BIRTHDAY => ['birthday' => $record->profile?->birth_date?->format('d/m')],
            default => [],
        };
    }
}
