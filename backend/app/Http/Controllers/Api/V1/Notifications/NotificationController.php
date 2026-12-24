<?php

namespace App\Http\Controllers\Api\V1\Notifications;

use App\Http\Controllers\Controller;
use App\Models\Company;
use App\Models\NotificationLog;
use App\Models\NotificationSetting;
use App\Support\Notifications\NotificationDetails;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** ประวัติการแจ้งเตือน (Feature 11) · HR, Admin เห็นเฉพาะบริษัทตน Super admin เห็นทุกบริษัท */
class NotificationController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'company_id' => ['nullable', 'integer'],
            'event' => ['nullable', Rule::in(NotificationSetting::events())],
            'channel' => ['nullable', Rule::in(NotificationSetting::CHANNELS)],
            'status' => ['nullable', Rule::in(NotificationLog::STATUSES)],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
            'search' => ['nullable', 'string', 'max:100'],
        ], ['to.after_or_equal' => 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น']);

        $companies = Company::query()->visibleTo($request->user())
            ->when($filters['company_id'] ?? null, fn ($q, $id) => $q->whereKey($id))->pluck('id');
        abort_if(isset($filters['company_id']) && $companies->isEmpty(), 404);

        $page = NotificationLog::query()
            ->with(['user.employee.profile', 'company'])
            ->whereIn('company_id', $companies)
            ->when($filters['event'] ?? null, fn ($q, $v) => $q->where('event', $v))
            ->when($filters['channel'] ?? null, fn ($q, $v) => $q->where('channel', $v))
            ->when($filters['status'] ?? null, fn ($q, $v) => $q->where('status', $v))
            ->when($filters['from'] ?? null, fn ($q, $v) => $q->where('created_at', '>=', $v.' 00:00:00'))
            ->when($filters['to'] ?? null, fn ($q, $v) => $q->where('created_at', '<=', $v.' 23:59:59'))
            ->when(trim($filters['search'] ?? ''), function ($q, $term) {
                $like = '%'.addcslashes($term, '%_\\').'%';
                $q->where(fn ($w) => $w->where('subject', 'like', $like)
                    ->orWhereHas('user', fn ($u) => $u->where('email', 'like', $like)));
            })
            ->orderByDesc('id')
            ->paginate(25);

        return response()->json([
            'data' => collect($page->items())->map(fn (NotificationLog $log) => $this->row($log))->all(),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
        ]);
    }

    /** รายละเอียด 1 รายการ: ข้อมูลการส่งและข้อมูลของเรื่องที่แจ้ง (24 ธ.ค. 2569 · test-plan NT15) */
    public function show(Request $request, int $notification): JsonResponse
    {
        $log = NotificationLog::query()->with(['user.employee.profile', 'company'])
            ->whereIn('company_id', Company::query()->visibleTo($request->user())->select('id'))
            ->findOrFail($notification);

        return response()->json(['data' => $this->row($log) + ['details' => NotificationDetails::for($log, $request->user())]]);
    }

    /** @return array<string, mixed> */
    private function row(NotificationLog $log): array
    {
        return [
            'id' => $log->id,
            'event' => $log->event,
            'channel' => $log->channel,
            'subject' => $log->subject,
            'status' => $log->status,
            'error' => $log->error,
            // null = ส่งเข้าช่องของบริษัท
            'recipient' => $log->user === null ? null : [
                'name' => $log->user->employee?->displayName() ?? $log->user->email,
                'email' => $log->user->email,
            ],
            'company' => ['id' => $log->company_id, 'name' => $log->company?->name],
            'created_at' => $log->created_at?->toIso8601String(),
            'sent_at' => $log->sent_at?->toIso8601String(),
        ];
    }
}
