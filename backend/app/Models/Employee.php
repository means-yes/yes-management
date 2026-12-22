<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\Relations\HasOneThrough;

class Employee extends Model
{
    use HasFactory;

    public const STATUS_ACTIVE = 'active';

    public const STATUS_RESIGNED = 'resigned';

    protected $fillable = ['employee_code', 'status'];

    public function user(): HasOne
    {
        return $this->hasOne(User::class);
    }

    public function org(): HasOne
    {
        return $this->hasOne(EmployeeOrg::class);
    }

    public function company(): HasOneThrough
    {
        return $this->hasOneThrough(Company::class, EmployeeOrg::class, 'employee_id', 'id', 'id', 'company_id');
    }

    public function profile(): HasOne
    {
        return $this->hasOne(EmployeeProfile::class);
    }

    public function contact(): HasOne
    {
        return $this->hasOne(EmployeeContact::class);
    }

    public function addresses(): HasMany
    {
        return $this->hasMany(EmployeeAddress::class);
    }

    public function emergencyContacts(): HasMany
    {
        return $this->hasMany(EmergencyContact::class)->orderBy('id');
    }

    public function employment(): HasOne
    {
        return $this->hasOne(Employment::class);
    }

    public function periods(): HasMany
    {
        return $this->hasMany(EmploymentPeriod::class)->orderBy('start_date');
    }

    /** Feature 8 · ทดลองงานทุกรอบการจ้าง */
    public function probations(): HasMany
    {
        return $this->hasMany(Probation::class)->orderBy('start_date');
    }

    public function currentPeriod(): HasOne
    {
        return $this->hasOne(EmploymentPeriod::class)->whereNull('end_date');
    }

    /** คำขอลาออกที่รออนุมัติ หรืออนุมัติแล้วแต่ยังไม่ถึงวันที่มีผล (Feature 3 · 18 ธ.ค. 2569) */
    public function openResignation(): HasOne
    {
        return $this->hasOne(ResignationRequest::class)->open()->latest('id');
    }

    /** ADR-0006 ชั้นที่ 2: Super admin เห็นทุกบริษัท คนอื่นเห็นเฉพาะพนักงานของบริษัทตน (ผลที่หาไม่เจอตอบ 404) */
    public function scopeVisibleTo(Builder $query, User $actor): Builder
    {
        if ($actor->isSuperAdmin()) {
            return $query;
        }

        $query->whereHas('org', fn (Builder $org) => $org->where('company_id', $actor->companyId() ?? 0));

        // Lead เห็นเฉพาะทีมของตน: ทีมที่ตนเป็นหัวหน้า และทีมที่ตนสังกัด (feature-summary.md บทบาทและสิทธิ์)
        if ($actor->hasRole(Role::LEAD)) {
            $teamIds = Team::where('lead_employee_id', $actor->employee_id)->pluck('id')
                ->push($actor->employee?->org?->team_id)->filter()->unique()->all();
            $query->whereHas('org', fn (Builder $org) => $org->whereIn('team_id', $teamIds));
        }

        return $query;
    }

    /**
     * เป็นนักศึกษาฝึกงานหรือไม่ (21 ธ.ค. 2569) · ใช้ทุกที่ที่กติกาของ Intern ต่างจากพนักงานอื่น (ประเภทลา ขั้นอนุมัติ ฟอร์มการจ้าง)
     * ยึด role ของบัญชีเป็นหลัก · พนักงานที่ยังไม่มีบัญชีดูจาก employee_type เพราะฟอร์มนักศึกษาฝึกงานตั้งทั้งสองค่าคู่กันเสมอ
     */
    public function isIntern(): bool
    {
        $role = $this->user?->roleCode();
        if ($role !== null) {
            return $role === Role::INTERN;
        }

        return $this->employment?->employee_type === Employment::INTERN;
    }

    /**
     * แสดงคำว่า "นักศึกษาฝึกงาน" กำกับชื่อหรือไม่ (รายชื่อพนักงาน หน้าลงเวลาพนักงาน Dashboard · ผู้ใช้สั่ง 22 ธ.ค. 2569)
     * นับทั้งประเภทพนักงาน intern และบัญชี role Intern เพื่อให้แถวเก่าที่ข้อมูลไม่สอดคล้องยังมีป้ายกำกับ
     * ต้องโหลด employment และ user.role มาก่อนเพื่อไม่ให้ query ทีละแถว
     */
    public function hasInternLabel(): bool
    {
        return $this->employment?->employee_type === Employment::INTERN || $this->isIntern();
    }

    /**
     * กรองกลุ่มพนักงานใน Dashboard (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan EG1, EG2) ใช้เกณฑ์เดียวกับ hasInternLabel
     * intern = ประเภทพนักงาน intern หรือบัญชี role Intern · permanent = ทุกคนที่ไม่ใช่ (รวมทดลองงานและสัญญาจ้าง) · all = ไม่กรอง
     */
    public function scopeInEmployeeGroup(Builder $query, string $group): Builder
    {
        $isIntern = fn (Builder $q) => $q->whereHas('employment', fn (Builder $e) => $e->where('employee_type', Employment::INTERN))
            ->orWhereHas('user.role', fn (Builder $r) => $r->where('code', Role::INTERN));

        return match ($group) {
            'intern' => $query->where($isIntern),
            'permanent' => $query->whereNot($isIntern),
            default => $query,
        };
    }

    /** ชื่อที่แสดงในตารางอื่น (Lead ของทีม ผู้บังคับบัญชา) ใช้อีเมลแทนจนกว่าจะมีข้อมูลหน้า 1 */
    public function displayName(): string
    {
        // ยังไม่มีชื่อ (ค่าว่าง) ใช้อีเมลแทน
        return $this->profile?->fullNameTh() ?: (string) $this->user?->email;
    }
}
