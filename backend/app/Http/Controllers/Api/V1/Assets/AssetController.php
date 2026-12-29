<?php

namespace App\Http\Controllers\Api\V1\Assets;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\ApprovalLog;
use App\Models\Asset;
use App\Models\AssetRequest;
use App\Models\Company;
use App\Models\Employee;
use App\Models\User;
use App\Support\Assets\AssetPresenter;
use App\Support\AuditTrail;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * ทรัพย์สิน (Feature 10) · รูปแบบ response ตรงกับ frontend/src/api/assets.js
 * ADR-0006 ชั้นที่ 1 ตรวจ role ที่ route · ชั้นที่ 2 Asset::visibleTo (บริษัทอื่นได้ 404)
 */
class AssetController extends Controller
{
    /** ทรัพย์สินที่ตนถือครอง (ทุก role) */
    public function my(Request $request): array
    {
        $employee = $this->employeeOf($request->user());

        return ['data' => Asset::with(AssetPresenter::ASSET_RELATIONS)->where('holder_id', $employee->id)
            ->orderBy('asset_code')->get()->map(fn (Asset $a) => AssetPresenter::asset($a))->all()];
    }

    /** ทรัพย์สินว่างในคลังที่ไม่มีคำขอรออนุมัติ สำหรับยื่นขอยืมหรือเลือกชิ้นที่จ่ายแทน (ทุก role · บริษัทตน · SA ทุกบริษัท) */
    public function available(Request $request): array
    {
        $companyId = $this->companyFilter($request);

        return ['data' => Asset::query()->visibleTo($request->user())->with(AssetPresenter::ASSET_RELATIONS)
            ->where('status', Asset::AVAILABLE)
            ->withoutPendingRequest()
            ->when($companyId !== null, fn (Builder $q) => $q->where('company_id', $companyId))
            ->orderBy('type')->orderBy('asset_code')->get()
            ->map(fn (Asset $a) => AssetPresenter::asset($a))->all()];
    }

    /** สแกน QR หรือกรอกรหัสทรัพย์สิน (ทุก role · บริษัทตน) */
    public function scan(Request $request, string $code): array
    {
        $asset = Asset::query()->visibleTo($request->user())->with(AssetPresenter::ASSET_RELATIONS)
            ->where('asset_code', strtoupper(trim($code)))->first();
        if ($asset === null) {
            throw new ApiException(404, 'ASSET_NOT_FOUND', 'ไม่พบข้อมูลทรัพย์สินตามรหัสที่ระบุ');
        }

        return ['data' => AssetPresenter::asset($asset)];
    }

    /** ทะเบียนทรัพย์สินและภาพรวม (HR, Admin บริษัทตน · SA ทุกบริษัท) */
    public function index(Request $request): array
    {
        $data = $request->validate([
            'company_id' => ['nullable', 'integer'],
            'type' => ['nullable', Rule::in(['ALL', ...array_keys(Asset::TYPES)])],
            'status' => ['nullable', Rule::in(['ALL', ...array_keys(Asset::API_STATUSES)])],
            'search' => ['nullable', 'string', 'max:100'],
            'warranty_soon' => ['nullable', 'boolean'],
        ], [
            'type.in' => 'ประเภทต้องเป็น laptop, monitor, tablet หรือ accessory',
            'status.in' => 'สถานะต้องเป็น available, borrowed, repair หรือ retired',
        ]);
        $companyId = $this->companyFilter($request);
        $scoped = fn () => Asset::query()->visibleTo($request->user())
            ->when($companyId !== null, fn (Builder $q) => $q->where('company_id', $companyId));

        $type = ($data['type'] ?? 'ALL') === 'ALL' ? null : $data['type'];
        $status = ($data['status'] ?? 'ALL') === 'ALL' ? null : Asset::API_STATUSES[$data['status']];
        $search = trim($data['search'] ?? '');

        $assets = $scoped()->with(AssetPresenter::ASSET_RELATIONS)
            ->when($type !== null, fn (Builder $q) => $q->where('type', $type))
            ->when($status !== null, fn (Builder $q) => $q->where('status', $status))
            ->when($search !== '', fn (Builder $q) => $q->where(fn (Builder $w) => $w
                ->where('asset_code', 'like', "%{$search}%")
                ->orWhere('serial_number', 'like', "%{$search}%")
                ->orWhere('name', 'like', "%{$search}%")
                ->orWhereHas('holder', fn (Builder $h) => $h->where('employee_code', 'like', "%{$search}%")
                    // ชื่อผู้ถือครองทั้งไทยและอังกฤษ (test-plan NS1)
                    ->orWhereHas('profile', fn (Builder $p) => $p->matchingName($search)))))
            ->orderBy('asset_code')->get()
            ->when($request->boolean('warranty_soon'), fn ($c) => $c->filter(fn (Asset $a) => $a->warrantyExpiringSoon()))
            ->values();

        return [
            'data' => $assets->map(fn (Asset $a) => AssetPresenter::asset($a))->all(),
            'meta' => ['summary' => self::summary($scoped()->get(), $companyId, $request->user())],
        ];
    }

    public function store(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $data = $this->validateAsset($request, true);
        $company = Company::query()->visibleTo($actor)->find($data['company_id']);
        if ($company === null) {
            throw new ApiException(404, 'COMPANY_NOT_FOUND', 'ไม่พบบริษัทที่ต้องการ');
        }

        $asset = DB::transaction(function () use ($data, $company, $actor) {
            $code = isset($data['asset_code']) && trim($data['asset_code']) !== ''
                ? strtoupper(trim($data['asset_code'])) : self::nextCode();
            if (Asset::where('asset_code', $code)->exists()) {
                throw new ApiException(409, 'ASSET_CODE_DUPLICATE', "รหัสทรัพย์สิน {$code} มีอยู่ในระบบแล้ว กรุณาระบุรหัสใหม่");
            }
            $holderId = $this->holderId($data, $company->id);

            $asset = Asset::create([
                'asset_code' => $code,
                'serial_number' => $data['serial_number'] ?? null,
                'company_id' => $company->id,
                'name' => trim($data['name']),
                'type' => $data['type'],
                'status' => Asset::API_STATUSES[$data['status']],
                'condition' => trim($data['condition']),
                'warranty_end' => $data['warranty_expires_at'] ?? null,
                'holder_id' => $holderId,
                'assigned_at' => $holderId !== null ? now()->toDateString() : null,
            ]);
            AuditTrail::record($actor, AuditTrail::CREATE, 'ASSET', $asset->id, null, $asset->only($asset->getFillable()), $company->id);

            return $asset;
        });

        return response()->json([
            'data' => AssetPresenter::asset($asset->load(AssetPresenter::ASSET_RELATIONS)),
            'message' => "เพิ่มทรัพย์สิน {$asset->asset_code} และสร้าง QR Code เรียบร้อยแล้ว",
        ], 201);
    }

    public function update(Request $request, int $asset): array
    {
        /** @var User $actor */
        $actor = $request->user();
        $record = Asset::query()->visibleTo($actor)->find($asset);
        if ($record === null) {
            throw new ApiException(404, 'ASSET_NOT_FOUND', 'ไม่พบทรัพย์สินที่ต้องการแก้ไข');
        }
        $data = $this->validateAsset($request, false);

        DB::transaction(function () use ($record, $data, $actor) {
            $status = isset($data['status']) ? Asset::API_STATUSES[$data['status']] : $record->status;
            $values = array_filter([
                'name' => isset($data['name']) ? trim($data['name']) : null,
                'type' => $data['type'] ?? null,
                'condition' => isset($data['condition']) ? trim($data['condition']) : null,
            ], fn ($v) => $v !== null);
            $values['status'] = $status;
            if (array_key_exists('warranty_expires_at', $data)) {
                $values['warranty_end'] = $data['warranty_expires_at'];
            }
            // ส่งค่าว่างมา = ล้างหมายเลขเครื่อง · ไม่ส่งมา = คงค่าเดิม
            if (array_key_exists('serial_number', $data)) {
                $values['serial_number'] = $data['serial_number'];
            }

            // ผู้ถือครองมีได้เฉพาะสถานะถูกยืม · เปลี่ยนผู้ถือครองแล้วนับวันรับมอบใหม่
            $holderId = $status === Asset::IN_USE
                ? ($this->holderId($data + ['status' => 'borrowed'], $record->company_id, $record->holder_id))
                : null;
            $values['holder_id'] = $holderId;
            $values['assigned_at'] = $holderId === null ? null
                : ($holderId === $record->holder_id ? ($record->assigned_at?->toDateString() ?? now()->toDateString()) : now()->toDateString());

            $old = $record->only(array_keys($values));
            $record->fill($values);
            $changed = $record->getDirty();
            if ($changed !== []) {
                $record->save();
                AuditTrail::record($actor, AuditTrail::UPDATE, 'ASSET', $record->id, array_intersect_key($old, $changed), $changed, $record->company_id);
            }
        });

        return [
            'data' => AssetPresenter::asset($record->fresh(AssetPresenter::ASSET_RELATIONS)),
            'message' => "อัปเดตข้อมูลทรัพย์สิน {$record->asset_code} เรียบร้อยแล้ว",
        ];
    }

    /**
     * ลบทรัพย์สินรายชิ้น (HR, Admin บริษัทตน · SA ทุกบริษัท · ผู้ดูแลโครงการเลือก 17 ธ.ค. 2569 · test-plan AD1–AD3)
     * ลบไม่ได้เมื่อยังถูกยืมอยู่ หรือมีคำขอรออนุมัติ (ทั้งชิ้นหลักและชิ้นที่ถูกขอเปลี่ยนเป็น)
     * ประวัติคำขอที่ตัดสินแล้วของชิ้นนี้และ APPROVAL_LOG ลบไปพร้อมกัน · AUDIT_LOG เก็บข้อมูลชิ้นที่ถูกลบไว้
     * คำขอเปลี่ยนของชิ้นอื่นที่เคยจ่ายชิ้นนี้แทน คงอยู่ และ replacement_asset_id เป็น NULL ตาม FK
     */
    public function destroy(Request $request, int $asset): array
    {
        /** @var User $actor */
        $actor = $request->user();
        $record = Asset::query()->visibleTo($actor)->find($asset);
        if ($record === null) {
            throw new ApiException(404, 'ASSET_NOT_FOUND', 'ไม่พบทรัพย์สินที่ต้องการลบ');
        }

        DB::transaction(function () use ($record, $actor) {
            // ล็อกแถวกันการอนุมัติคำขอที่เกิดพร้อมกัน แล้วตรวจสถานะจากค่าล่าสุด
            $locked = Asset::whereKey($record->id)->lockForUpdate()->firstOrFail();
            if ($locked->status === Asset::IN_USE) {
                throw new ApiException(409, 'ASSET_IN_USE', "ทรัพย์สิน {$locked->asset_code} ยังถูกยืมอยู่ กรุณารับคืนก่อนลบ");
            }
            $hasPending = AssetRequest::where('status', AssetRequest::PENDING)
                ->where(fn (Builder $q) => $q->where('asset_id', $locked->id)->orWhere('replacement_asset_id', $locked->id))
                ->exists();
            if ($hasPending) {
                throw new ApiException(409, 'ASSET_HAS_PENDING_REQUEST', "ทรัพย์สิน {$locked->asset_code} มีคำขอที่รออนุมัติอยู่ กรุณาอนุมัติหรือปฏิเสธคำขอก่อนลบ");
            }

            $requestIds = AssetRequest::where('asset_id', $locked->id)->pluck('id');
            ApprovalLog::where('request_type', ApprovalLog::TYPE_ASSET)->whereIn('request_id', $requestIds)->delete();
            AssetRequest::whereKey($requestIds)->delete();

            AuditTrail::record($actor, AuditTrail::DELETE, 'ASSET', $locked->id,
                $locked->only(['asset_code', ...$locked->getFillable()]) + ['request_history_deleted' => $requestIds->count()],
                null, $locked->company_id);
            $locked->delete();
        });

        return ['message' => "ลบทรัพย์สิน {$record->asset_code} เรียบร้อยแล้ว"];
    }

    /** @return array<string, mixed> */
    private function validateAsset(Request $request, bool $creating): array
    {
        $required = $creating ? 'required' : 'sometimes';

        return $request->validate([
            'asset_code' => ['nullable', 'string', 'max:30', 'regex:/^[A-Za-z0-9-]+$/'],
            'serial_number' => ['nullable', 'string', 'max:100'],
            'company_id' => [$creating ? 'required' : 'prohibited', 'integer'],
            'name' => [$required, 'string', 'max:150'],
            'type' => [$required, Rule::in(array_keys(Asset::TYPES))],
            'status' => [$required, Rule::in(array_keys(Asset::API_STATUSES))],
            'condition' => [$required, 'string', 'max:255'],
            'warranty_expires_at' => ['nullable', 'date_format:Y-m-d'],
            'holder_employee_code' => ['nullable', 'string', 'max:20'],
            'holder_name' => ['nullable', 'string', 'max:150'],
        ], [
            'asset_code.regex' => 'รหัสทรัพย์สินใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข และขีด (-)',
            'serial_number.max' => 'หมายเลขเครื่อง (S/N) ยาวได้ไม่เกิน 100 ตัวอักษร',
            'company_id.required' => 'กรุณาเลือกบริษัท',
            'company_id.prohibited' => 'ย้ายทรัพย์สินข้ามบริษัทไม่ได้',
            'name.required' => 'กรุณาระบุชื่อทรัพย์สิน',
            'type.*' => 'กรุณาเลือกประเภททรัพย์สิน',
            'status.*' => 'กรุณาเลือกสถานะทรัพย์สิน',
            'condition.required' => 'กรุณาระบุสภาพทรัพย์สิน',
            'warranty_expires_at.date_format' => 'วันหมดประกันต้องเป็นรูปแบบ YYYY-MM-DD',
        ]);
    }

    /**
     * ผู้ถือครองจากรหัสพนักงาน (ชื่อที่หน้าจอส่งมาใช้แสดงเท่านั้น) · ต้องเป็นพนักงานที่ยังทำงานในบริษัทเดียวกับทรัพย์สิน
     *
     * @param  array<string, mixed>  $data
     */
    private function holderId(array $data, int $companyId, ?int $current = null): ?int
    {
        if (($data['status'] ?? null) !== 'borrowed') {
            return null;
        }
        $code = trim((string) ($data['holder_employee_code'] ?? ''));
        if ($code === '') {
            if ($current !== null) {
                return $current;
            }
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', [
                'holder_employee_code' => ['กรุณาระบุรหัสพนักงานผู้ถือครอง'],
            ]);
        }
        $holder = Employee::where('employee_code', $code)->where('status', Employee::STATUS_ACTIVE)
            ->whereHas('org', fn (Builder $o) => $o->where('company_id', $companyId))->first();
        if ($holder === null) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', [
                'holder_employee_code' => ['ไม่พบพนักงานที่ยังทำงานอยู่ตามรหัสนี้ในบริษัทเดียวกับทรัพย์สิน'],
            ]);
        }

        return $holder->id;
    }

    /** รหัสอัตโนมัติรูปแบบ AST-0001 ต่อจากรหัสเดิม */
    private static function nextCode(): string
    {
        $n = (int) Asset::max('id') + 1;
        do {
            $code = sprintf('AST-%04d', $n++);
        } while (Asset::where('asset_code', $code)->exists());

        return $code;
    }

    /** SA เลือกบริษัทได้ (ไม่เลือก = ทุกบริษัท) · คนอื่นใช้บริษัทตน และขอบริษัทอื่นได้ 404 (test-plan R2) */
    private function companyFilter(Request $request): ?int
    {
        $request->validate(['company_id' => ['nullable', 'integer']], ['company_id.integer' => 'รหัสบริษัทต้องเป็นตัวเลข']);
        /** @var User $actor */
        $actor = $request->user();
        $requested = $request->filled('company_id') ? $request->integer('company_id') : null;
        if ($requested !== null && ! Company::query()->visibleTo($actor)->whereKey($requested)->exists()) {
            throw new ApiException(404, 'COMPANY_NOT_FOUND', 'ไม่พบบริษัทที่ต้องการ');
        }

        return $actor->isSuperAdmin() ? $requested : $actor->companyId();
    }

    private function employeeOf(User $user): Employee
    {
        if ($user->employee === null) {
            throw new ApiException(409, 'NO_EMPLOYEE_RECORD', 'บัญชีนี้ยังไม่ผูกกับข้อมูลพนักงาน กรุณาติดต่อฝ่ายบุคคล');
        }

        return $user->employee;
    }

    /**
     * ภาพรวมทรัพย์สินตามประเภทและสถานะ (ภาพรวมไม่ขึ้นกับตัวกรองประเภท สถานะ และคำค้นหา)
     *
     * @param  Collection<int, Asset>  $assets
     */
    public static function summary($assets, ?int $companyId, User $actor): array
    {
        $count = fn (string $status) => $assets->where('status', $status)->count();

        return [
            'total' => $assets->count(),
            'available' => $count(Asset::AVAILABLE),
            'borrowed' => $count(Asset::IN_USE),
            'repair' => $count(Asset::REPAIR),
            'retired' => $count(Asset::RETIRED),
            'warranty_expiring_soon' => $assets->filter(fn (Asset $a) => $a->warrantyExpiringSoon())->count(),
            'warranty_soon_days' => Asset::WARRANTY_SOON_DAYS,
            'pending_requests' => AssetRequest::query()->visibleTo($actor)->where('status', AssetRequest::PENDING)
                ->when($companyId !== null, fn (Builder $q) => $q->whereHas('asset', fn (Builder $a) => $a->where('company_id', $companyId)))
                ->count(),
            // ภาพรวมตามประเภทไม่นับชิ้นที่ปลดระวางแล้ว
            'by_type' => collect(Asset::TYPES)->map(function (string $label, string $type) use ($assets) {
                $active = $assets->where('type', $type)->where('status', '!=', Asset::RETIRED);

                return [
                    'type' => $type,
                    'label' => $label,
                    'total' => $active->count(),
                    'borrowed' => $active->where('status', Asset::IN_USE)->count(),
                    'available' => $active->where('status', Asset::AVAILABLE)->count(),
                    'repair' => $active->where('status', Asset::REPAIR)->count(),
                ];
            })->values()->all(),
        ];
    }
}
