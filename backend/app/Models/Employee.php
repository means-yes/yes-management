<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\Relations\HasOneThrough;
use Illuminate\Support\Str;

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

    /** Feature 10 · ทรัพย์สินที่ถือครองอยู่ */
    public function heldAssets(): HasMany
    {
        return $this->hasMany(Asset::class, 'holder_id')->orderBy('asset_code');
    }

    /**
     * ทรัพย์สินที่ถือครองแบบย่อ สำหรับหน้ารายละเอียดพนักงาน ลาออก และผลทดลองงาน (test-plan HA1)
     *
     * @return list<array{id: int, asset_code: string, name: string, type_label: string}>
     */
    public function heldAssetList(): array
    {
        return $this->heldAssets->map(fn (Asset $asset) => [
            'id' => $asset->id,
            'asset_code' => $asset->asset_code,
            'name' => $asset->name,
            'type_label' => Asset::TYPES[$asset->type] ?? $asset->type,
        ])->values()->all();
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

    /** ชื่อที่แสดงในตารางอื่น (Lead ของทีม ประธานเจ้าหน้าที่บริหาร) ใช้อีเมลแทนจนกว่าจะมีข้อมูลหน้า 1 */
    public function displayName(): string
    {
        // ยังไม่มีชื่อ (ค่าว่าง) ใช้อีเมลแทน
        return $this->profile?->fullNameTh() ?: (string) $this->user?->email;
    }

    /**
     * ชื่อที่แสดงบนหน้าจอพร้อมชื่อเล่นในวงเล็บ เช่น "นายมุมิน มุมิน (มีน)" (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan NK1)
     * คนไทยใช้ชื่อเล่นไทยก่อน · ชาวต่างชาติใช้ชื่อเล่นอังกฤษก่อน (ผู้ใช้สั่ง 22 ธ.ค. 2569) · ไม่มีภาษาหลักใช้อีกภาษา
     * ไม่มีชื่อเล่น ชื่อเล่นซ้ำกับชื่อจริง หรือยังไม่มีชื่อ (แสดงอีเมล) ไม่ต่อวงเล็บ
     * ใช้กับข้อมูลที่ API ส่งไปแสดงและหัวข้ออีเมล (subjectName) · เนื้อหาอีเมลและ Audit Log ใช้ displayName() ตามเดิม
     */
    public function labelName(): string
    {
        return self::withNickname($this->displayName(), $this->profile);
    }

    /**
     * ชื่อในหัวข้ออีเมลแจ้งเตือน เช่น "นายมุมิน มุมิน (มีน) ตำแหน่ง Developer" (ผู้ใช้สั่ง 24 ธ.ค. 2569 · test-plan NT14)
     * ไม่มีชื่อเล่นหรือตำแหน่งจะข้ามส่วนนั้น · จำกัดความยาวเพราะ notifications.subject เก็บได้ 255 ตัวอักษร
     */
    public function subjectName(): string
    {
        $position = trim((string) $this->org?->position?->name);

        return Str::limit(Str::squish($this->labelName().($position === '' ? '' : " ตำแหน่ง {$position}")), 180);
    }

    /** ต่อชื่อเล่นท้ายชื่อที่ส่งมา (ใช้ร่วมกับชื่อแบบอื่น เช่น ชื่อจริงไม่มีคำนำหน้าในปฏิทิน) */
    public static function withNickname(string $name, ?EmployeeProfile $profile): string
    {
        $hasName = $profile !== null && trim("{$profile->first_name_th}{$profile->last_name_th}{$profile->first_name_en}{$profile->last_name_en}") !== '';
        $nick = self::nicknameOf($profile);
        if (! $hasName || $nick === '' || $name === '' || in_array($nick, [trim((string) $profile->first_name_th), trim((string) $profile->first_name_en)], true)) {
            return $name;
        }

        return "{$name} ({$nick})";
    }

    /** ชื่อเล่นที่ใช้แสดง: คนไทยใช้ชื่อเล่นไทยก่อน ชาวต่างชาติใช้ชื่อเล่นอังกฤษก่อน · ไม่มีได้ข้อความว่าง */
    public static function nicknameOf(?EmployeeProfile $profile): string
    {
        return trim((string) ($profile?->nationality_type === EmployeeProfile::FOREIGN
            ? ($profile->nickname_en ?: $profile->nickname_th)
            : ($profile?->nickname_th ?: $profile?->nickname_en)));
    }

    /**
     * ชื่อทุกแบบสำหรับช่องค้นหาที่หน้าจอกรองเอง (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan NS2)
     * ชื่อเต็มไทย ชื่อเต็มอังกฤษ ชื่อเล่นไทย ชื่อเล่นอังกฤษ ชุดเดียวกับ EmployeeProfile::scopeMatchingName
     *
     * @return list<string>
     */
    public function searchNames(): array
    {
        $p = $this->profile;
        if ($p === null) {
            return [];
        }

        return array_values(array_unique(array_filter(array_map('trim', [
            "{$p->first_name_th} {$p->last_name_th}",
            "{$p->first_name_en} {$p->last_name_en}",
            (string) $p->nickname_th,
            (string) $p->nickname_en,
        ]), fn (string $v) => $v !== '')));
    }
}
