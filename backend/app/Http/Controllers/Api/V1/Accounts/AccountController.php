<?php

namespace App\Http\Controllers\Api\V1\Accounts;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\Accounts\UpdateAccountRoleRequest;
use App\Http\Resources\AccountResource;
use App\Models\Role;
use App\Models\User;
use App\Notifications\AccountSetupNotification;
use App\Support\AccountSessions;
use App\Support\AuditTrail;
use App\Support\Organization\TeamLeadSync;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;

/**
 * หน้าบัญชีผู้ใช้และ Role (Feature 1)
 * ชั้นที่ 1 role ตรวจที่ route · ชั้นที่ 2 บริษัทตรวจด้วย User::visibleTo (ข้ามบริษัทได้ 404) · ชั้นที่ 3 ตรวจด้วย UserPolicy
 * การสร้างบัญชีอยู่ในขั้นตอนเพิ่มพนักงานของ Feature 3
 */
class AccountController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $request->validate([
            'q' => ['nullable', 'string', 'max:100'],
            'role' => ['nullable', 'string'],
            'status' => ['nullable', 'in:active,pending_setup,disabled'],
            'email_verified' => ['nullable', 'in:verified,pending'],
            'active' => ['nullable', 'in:active,inactive'],
            'per_page' => ['nullable', 'integer', 'min:5', 'max:100'],
            'company_id' => ['nullable', 'integer'],
        ]);

        $accounts = User::query()
            ->visibleTo($request->user())
            ->with(['role', 'employee.org.company', 'employee.profile'])
            ->when($request->filled('q'), function ($query) use ($request) {
                $term = '%'.str_replace(['%', '_'], ['\%', '\_'], $request->string('q')->trim()->value()).'%';
                // ค้นจากอีเมล รหัสพนักงาน และชื่อ-นามสกุล / ชื่อเล่น ทั้งไทยและอังกฤษ (18 ธ.ค. 2569 · test-plan UL1)
                $query->where(fn ($q) => $q->where('email', 'like', $term)
                    ->orWhereHas('employee', fn ($e) => $e->where('employee_code', 'like', $term)
                        ->orWhereHas('profile', fn ($p) => $p->where(fn ($n) => $n
                            ->where('first_name_th', 'like', $term)->orWhere('last_name_th', 'like', $term)
                            ->orWhere('first_name_en', 'like', $term)->orWhere('last_name_en', 'like', $term)
                            ->orWhere('nickname_th', 'like', $term)->orWhere('nickname_en', 'like', $term)))));
            })
            // ตัวกรองบริษัท (test-plan UL3) ใช้ได้ทุก role แต่ visibleTo จำกัดบริษัทของผู้ใช้ไว้แล้ว HR/Admin จึงเห็นบริษัทอื่นไม่ได้
            ->when($request->filled('company_id'), fn ($query) => $query->whereHas('employee.org', fn ($org) => $org->where('company_id', $request->integer('company_id'))))
            ->when($request->filled('role'), fn ($query) => $query->whereHas('role', fn ($r) => $r->where('code', $request->string('role')->value())))
            ->when($request->input('status') === 'disabled', fn ($query) => $query->where('is_active', false))
            ->when($request->input('status') === 'pending_setup', fn ($query) => $query->where('is_active', true)->whereNull('password'))
            ->when($request->input('status') === 'active', fn ($query) => $query->where('is_active', true)->whereNotNull('password'))
            // ตัวกรอง "ยืนยันอีเมลแล้ว / รอยืนยันอีเมล" ในหน้าบัญชีผู้ใช้ของ mockup
            ->when($request->input('email_verified') === 'verified', fn ($query) => $query->whereNotNull('email_verified_at'))
            ->when($request->input('email_verified') === 'pending', fn ($query) => $query->whereNull('email_verified_at'))
            // ตัวกรอง "เปิดใช้งาน / ปิดใช้งาน" ของหน้าจอ ดูเฉพาะ is_active (ต่างจาก status=active ที่ไม่รวมบัญชีที่ยังไม่ตั้งรหัสผ่าน)
            ->when($request->filled('active'), fn ($query) => $query->where('is_active', $request->input('active') === 'active'))
            // เรียงตามระดับ role สูงไปต่ำ (SA → Admin → HR → Lead → Employee) แล้วตามอีเมล (18 ธ.ค. 2569 · test-plan UL2)
            ->orderByRaw(Role::rankSql('users.role_id'))
            ->orderBy('email')
            ->paginate($request->integer('per_page', 20))
            ->withQueryString();

        return AccountResource::collection($accounts)->additional(['meta' => ['summary' => $this->summary($request->user())]]);
    }

    /**
     * ยอดรวมของการ์ด KPI หน้าบัญชีผู้ใช้ · นับทุกบัญชีที่ผู้ใช้เห็น (ไม่ขึ้นกับตัวกรองและหน้าที่เปิดอยู่)
     * เดิมหน้าจอนับจากแถวของหน้าปัจจุบัน (สูงสุด 10 แถว) ยอดจึงไม่ครบเท่าจำนวนบัญชีจริง
     *
     * @return array{total: int, active: int, unverified: int, inactive: int, privileged: int}
     */
    private function summary(User $actor): array
    {
        $row = User::query()->visibleTo($actor)
            ->leftJoin('roles', 'roles.id', '=', 'users.role_id')
            ->selectRaw('COUNT(*) AS total')
            ->selectRaw('SUM(users.is_active = 1) AS active')
            ->selectRaw('SUM(users.is_active = 1 AND users.email_verified_at IS NULL) AS unverified')
            ->selectRaw('SUM(users.is_active = 0) AS inactive')
            ->selectRaw('SUM(users.is_active = 1 AND roles.code IN (?, ?)) AS privileged', [Role::SUPER_ADMIN, Role::ADMIN])
            ->toBase()
            ->first();

        return array_map(fn ($v) => (int) $v, (array) $row);
    }

    public function show(Request $request, int $account): AccountResource
    {
        return new AccountResource($this->findVisible($request, $account));
    }

    public function updateRole(UpdateAccountRoleRequest $request, int $account): AccountResource
    {
        $target = $this->findVisible($request, $account);
        $newRole = $request->string('role_code')->value();

        Gate::authorize('assignRole', [$target, $newRole]);

        $oldRole = $target->roleCode();
        $reason = $request->string('reason')->trim()->value();

        // แต่งตั้งหรือถอด Admin / Super admin ต้องมีเหตุผล เพราะเปลี่ยนขอบเขตการเห็นข้อมูลทั้งบริษัท (mockup หน้าบัญชีผู้ใช้)
        if (array_intersect([$oldRole, $newRole], [Role::SUPER_ADMIN, Role::ADMIN]) && $reason === '') {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', [
                'reason' => ['กรุณาระบุเหตุผลการแต่งตั้งหรือปรับเปลี่ยนสิทธิ์ Admin / Super admin'],
            ]);
        }

        // Intern ใช้ฟอร์มการจ้างคนละแบบ (ประเภทการจ้าง ได้รับ / ไม่ได้รับค่าจ้าง และวันสิ้นสุดการฝึกงาน · 21 ธ.ค. 2569)
        // จึงเปลี่ยนเข้าหรือออกจาก Intern ที่หน้านี้ไม่ได้ ให้บันทึกสิ้นสุดการจ้างแล้วรับกลับเข้าทำงานด้วยฟอร์มที่ตรงกับ role ใหม่
        if ($oldRole !== $newRole && in_array(Role::INTERN, [$oldRole, $newRole], true)) {
            throw new ApiException(422, 'ROLE_INTERN_CHANGE_NOT_ALLOWED',
                'เปลี่ยน role เข้าหรือออกจาก Intern ที่หน้านี้ไม่ได้ กรุณาบันทึกสิ้นสุดการจ้างแล้วรับกลับเข้าทำงานด้วยฟอร์มที่ตรงกับ role ใหม่');
        }

        $note = '';
        if ($oldRole !== $newRole) {
            // ซิงก์หัวหน้าทีมใน transaction เดียวกับการเปลี่ยน role (ผู้ใช้ยืนยัน 18 ธ.ค. 2569 · test-plan TL1, TL2)
            $note = DB::transaction(function () use ($request, $target, $oldRole, $newRole, $reason) {
                $target->role()->associate(Role::where('code', $newRole)->firstOrFail());
                $target->save();
                $this->audit($request, $target, ['role' => $oldRole], ['role' => $newRole], $reason);

                return TeamLeadSync::describe(TeamLeadSync::afterRoleChange($target, $oldRole, $newRole, $request->user()));
            });
        }

        return (new AccountResource($target->load(['role', 'employee.org.company', 'employee.profile'])))
            ->additional(['message' => 'อัปเดตบทบาทผู้ใช้งานเรียบร้อยแล้ว'.$note]);
    }

    public function deactivate(Request $request, int $account): AccountResource
    {
        $target = $this->findVisible($request, $account);
        Gate::authorize('toggleActive', $target);

        $request->validate(['reason' => ['nullable', 'string', 'max:500']]);

        if ($target->is_active) {
            $target->forceFill(['is_active' => false])->save();
            $this->audit($request, $target, ['is_active' => true], ['is_active' => false], $request->string('reason')->value());
        }
        // ตัดการเข้าสู่ระบบที่ค้างอยู่ทุกเครื่องทันที (กติกาความปลอดภัยของบัญชี, เทสต์ R11 และ R22)
        AccountSessions::endAll($target);

        return new AccountResource($target);
    }

    public function activate(Request $request, int $account): AccountResource
    {
        $target = $this->findVisible($request, $account);
        Gate::authorize('toggleActive', $target);

        $request->validate(['reason' => ['nullable', 'string', 'max:500']]);

        if (! $target->is_active) {
            $target->forceFill(['is_active' => true])->save();
            $this->audit($request, $target, ['is_active' => false], ['is_active' => true], $request->string('reason')->value());
        }

        return new AccountResource($target);
    }

    public function resendSetup(Request $request, int $account): JsonResponse
    {
        $target = $this->findVisible($request, $account);
        Gate::authorize('resendSetup', $target);

        if (! $target->is_active || ! $target->hasPendingSetup()) {
            throw new ApiException(409, 'ACCOUNT_ALREADY_SET_UP',
                'บัญชีนี้ตั้งรหัสผ่านแล้วหรือถูกปิดอยู่ จึงส่งลิงก์ตั้งรหัสผ่านครั้งแรกไม่ได้');
        }

        $target->notify(new AccountSetupNotification);

        return response()->json(['message' => "ส่งลิงก์ยืนยันอีเมลและตั้งรหัสผ่านไปที่ {$target->email} แล้ว"]);
    }

    /**
     * @param  array<string, mixed>  $old
     * @param  array<string, mixed>  $new
     */
    private function audit(Request $request, User $target, array $old, array $new, ?string $reason): void
    {
        AuditTrail::record(
            $request->user(),
            AuditTrail::UPDATE,
            'USER_ACCOUNT',
            $target->id,
            ['email' => $target->email] + $old,
            ['email' => $target->email] + $new,
            $target->companyId(),
            $reason,
        );
    }

    /** ADR-0006 ชั้นที่ 2: หาเฉพาะบัญชีที่ผู้ใช้มองเห็นได้ บัญชีบริษัทอื่นได้ 404 (เทสต์ R2) */
    private function findVisible(Request $request, int $id): User
    {
        return User::query()
            ->visibleTo($request->user())
            ->with(['role', 'employee.org.company', 'employee.profile'])
            ->findOrFail($id);
    }
}
