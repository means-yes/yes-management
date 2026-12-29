<?php

namespace App\Support\Organization;

use App\Models\Company;
use App\Models\Employee;
use App\Models\OrgChartLayout;
use App\Models\Role;
use App\Models\Team;
use App\Models\User;
use Illuminate\Support\Collection;

/**
 * แผนผังองค์กรของ 1 บริษัท: ตำแหน่งอัตโนมัติจากทีมจริง ทับด้วยการจัดเอง (OrgChartLayout) · test-plan OC1–OC16
 * ใช้ตัวเดียวกันทั้งหน้าแผนผังและหน้าแก้ไข เพื่อให้สองที่แสดงตรงกันเสมอ · อ่านจากฐานข้อมูลทุกครั้ง ไม่ cache
 *
 * ตำแหน่งอัตโนมัติของแต่ละคนมีได้หลายที่ ที่แรกคือตำแหน่งหลัก
 *   ผู้บริหาร (job_level = ceo หรือ role SA) > หัวหน้าทีม (เรียงตามชื่อทีม) > สมาชิกทีมที่สังกัด > ผู้ที่ไม่มีทีม
 * ที่ถัดไปคือตำแหน่งรอง เช่น ผู้บริหารที่เป็นหัวหน้าทีมด้วย หรือคนที่เป็นหัวหน้าหลายทีม
 * แสดงในแผนผังเฉพาะคนที่ไม่ได้ย้ายเอง ส่วนหน้าแก้ไขแสดงแต่ละคนครั้งเดียวที่ตำแหน่งหลัก (auto_lead บอกหัวหน้าทีมที่อยู่ที่อื่น)
 */
class OrgChart
{
    /** @var Collection<int, Employee> พนักงานที่ยังทำงานอยู่ เรียงตามรหัส key = id */
    public readonly Collection $employees;

    /** @var array<string, Team> ทีมจริง เรียงตามชื่อ key = "team:<id>" */
    public readonly array $teams;

    /** @var array<int, non-empty-list<string>> ตำแหน่งอัตโนมัติของแต่ละคน ที่แรกคือตำแหน่งหลัก */
    public readonly array $places;

    /** @var array<string, mixed> */
    public readonly array $layout;

    public readonly int $version;

    public function __construct(public readonly Company $company, ?OrgChartLayout $saved)
    {
        $this->layout = array_merge(OrgChartLayout::blank(), $saved?->layout ?? []);
        $this->version = $saved?->version ?? 0;
        $this->employees = Employee::query()
            ->where('status', Employee::STATUS_ACTIVE)
            ->whereHas('org', fn ($q) => $q->where('company_id', $company->id))
            ->with(['org.position', 'profile', 'employment', 'user.role'])
            ->orderBy('employee_code')
            ->get()
            ->keyBy('id');
        $this->teams = Team::query()
            ->where('company_id', $company->id)
            ->orderBy('name')->orderBy('id')
            ->get(['id', 'company_id', 'lead_employee_id', 'name'])
            ->keyBy(fn (Team $team) => "team:{$team->id}")
            ->all();
        $this->places = $this->automaticPlaces();
    }

    public static function forCompany(Company $company): self
    {
        return new self($company, OrgChartLayout::firstWhere('company_id', $company->id));
    }

    /** ผู้แก้ไขแผนผังได้: Super admin ทุกบริษัท · Admin และ HR เฉพาะบริษัทตน */
    public static function canEdit(User $user, Company $company): bool
    {
        return $user->isSuperAdmin() || ($user->hasRole(Role::ADMIN, Role::HR) && $user->companyId() === $company->id);
    }

    /**
     * รหัสรุ่นที่หน้าแก้ไขส่งกลับมาตอนบันทึก: รุ่นที่บันทึก + ลายนิ้วมือของแผนผังอัตโนมัติ
     * ทีมหรือหัวหน้าทีมจริงเปลี่ยนระหว่างเปิดหน้าแก้ไข รหัสจะไม่ตรง จึงไม่บันทึกทับด้วยตำแหน่งเก่า
     */
    public function token(): string
    {
        $places = $this->places;
        ksort($places);
        $teams = array_map(fn (Team $team) => $team->name, $this->teams);
        ksort($teams);

        return $this->version.'-'.substr(sha1(json_encode([$places, $teams], JSON_THROW_ON_ERROR)), 0, 16);
    }

    /**
     * จัดคนลงแผนผังตาม layout: executives, unassigned, hidden เป็นรายการ id และ groups ตาม self::group()
     * extra_members คือตำแหน่งรองที่รวมอยู่ใน members แล้ว หน้าแก้ไขต้องตัดออก
     *
     * @param  array<string, mixed>  $layout
     * @return array<string, mixed>
     */
    public function resolve(array $layout): array
    {
        $groups = [];
        foreach ($this->teams as $key => $team) {
            $groups[$key] = self::group($layout['names'][$key] ?? $team->name, $team->name, $key, $layout);
        }
        foreach ($layout['custom'] as $key => $name) {
            $groups[$key] = self::group($name, null, $key, $layout);
        }
        $groups = array_replace(array_flip(self::sorted(array_keys($groups), $layout['orders']['groups'] ?? [])), $groups);

        $pins = $this->validPins($layout, $groups);
        foreach ($pins as $id => $pin) {
            [$slot, $key] = self::split($pin);
            if ($slot === 'lead') {
                $groups[$key]['lead'] = $id;
            }
        }

        $lists = ['executives' => [], 'unassigned' => [], 'hidden' => []];
        foreach ($this->places as $id => $places) {
            $pinned = isset($pins[$id]);
            [, $primaryKey] = self::split($places[0]);
            foreach ($pinned ? [$pins[$id]] : $places as $index => $place) {
                [$slot, $key] = self::split($place);
                $extra = $index > 0;
                // ตำแหน่งหลักอยู่ในกลุ่มที่ซ่อน = ไม่แสดงซ้ำที่ทีมที่สังกัด (ยังเป็นหัวหน้าของทีมอื่นที่ไม่ซ่อนได้)
                if ($extra && $slot !== 'lead' && $primaryKey !== null && $groups[$primaryKey]['hidden']) {
                    continue;
                }
                if ($key === null) {
                    $lists[$slot][] = $id;
                } elseif ($slot === 'member') {
                    $groups[$key]['members'][] = $id;
                    if ($extra) {
                        $groups[$key]['extra_members'][] = $id;
                    }
                } elseif ($pinned) {
                    continue;
                } elseif ($groups[$key]['lead'] === null) {
                    $groups[$key][$extra ? 'auto_lead' : 'lead'] = $id;
                } elseif (! $extra) {
                    // หัวหน้าทีมจริงที่มีคนอื่นถูกตั้งเป็นหัวหน้าในแผนผัง แสดงเป็นสมาชิกของทีมนั้น
                    $groups[$key]['members'][] = $id;
                }
            }
        }

        $orders = $layout['orders'];
        foreach ($lists as $slot => $ids) {
            $lists[$slot] = self::sorted($ids, $orders[$slot] ?? []);
        }
        foreach ($groups as $key => $group) {
            $groups[$key]['members'] = self::sorted($group['members'], $orders[$key] ?? []);
        }

        return [...$lists, 'groups' => $groups];
    }

    /**
     * แผนผังที่ทุกคนที่มีสิทธิ์ดูเห็น · ไม่ส่งคนและกลุ่มที่ซ่อน
     *
     * @return array{summary: array<string, int>, executives: list<array<string, mixed>>, teams: list<array<string, mixed>>, unassigned: list<array<string, mixed>>}
     */
    public function chart(): array
    {
        $resolved = $this->resolve($this->layout);
        $shown = [...$resolved['executives'], ...$resolved['unassigned']];
        $teams = [];
        foreach ($resolved['groups'] as $key => $group) {
            if ($group['hidden']) {
                continue;
            }
            $lead = $group['lead'] ?? $group['auto_lead'];
            $shown = [...$shown, ...$group['members'], ...($lead !== null ? [$lead] : [])];
            $teams[] = [
                'id' => $group['is_custom'] ? $key : $this->teams[$key]->id,
                'name' => $group['name'],
                'lead_employee_id' => $lead,
                'lead' => $lead !== null ? $this->person($lead) : null,
                'members_count' => count($group['members']) + ($lead !== null && ! in_array($lead, $resolved['executives'], true) ? 1 : 0),
                'members' => $this->people($group['members']),
            ];
        }

        return [
            'summary' => [
                'total_active' => count(array_unique($shown)),
                'teams_count' => count($teams),
                'unassigned_count' => count($resolved['unassigned']),
            ],
            'executives' => $this->people($resolved['executives']),
            'teams' => $teams,
            'unassigned' => $this->people($resolved['unassigned']),
        ];
    }

    /** ข้อมูลของหน้าแก้ไข: ทุกคนปรากฏครั้งเดียว รวมคนและกลุ่มที่ซ่อน @return array<string, mixed> */
    public function editor(): array
    {
        $resolved = $this->resolve($this->layout);
        // auto_place = ตำแหน่งอัตโนมัติ ให้หน้าแก้ไขใช้พาคนกลับเมื่อเลิกซ่อนหรือลบกลุ่มที่สร้างเอง
        $person = fn (int $id): array => [...$this->person($id), 'auto_place' => $this->places[$id][0]];
        $people = fn (array $ids): array => array_map($person, array_values($ids));
        $groups = [];
        foreach ($resolved['groups'] as $key => $group) {
            $groups[] = [
                'key' => $key,
                'name' => $group['name'],
                'default_name' => $group['default_name'],
                'is_custom' => $group['is_custom'],
                'hidden' => $group['hidden'],
                'lead' => $group['lead'] !== null ? $person($group['lead']) : null,
                'auto_lead' => $group['auto_lead'] !== null ? $person($group['auto_lead']) : null,
                'members' => $people(array_diff($group['members'], $group['extra_members'])),
            ];
        }

        return [
            'version' => $this->token(),
            'is_customized' => $this->isCustomized(),
            'executives' => $people($resolved['executives']),
            'groups' => $groups,
            'unassigned' => $people($resolved['unassigned']),
            'hidden_people' => $people($resolved['hidden']),
        ];
    }

    public function isCustomized(): bool
    {
        return OrgChartLayout::isCustomized($this->layout);
    }

    /** ช่องที่ส่งได้เท่านั้น: เพิ่มช่องใหม่ต้องพิจารณาข้อมูลส่วนบุคคลก่อน (test-plan OC1) @return array<string, mixed> */
    private function person(int $id): array
    {
        $emp = $this->employees[$id];

        return [
            'id' => $emp->id,
            'employee_code' => $emp->employee_code,
            'full_name' => $emp->labelName() ?: $emp->employee_code,
            'full_name_en' => trim((string) (($emp->profile?->first_name_en ?? '').' '.($emp->profile?->last_name_en ?? ''))) ?: null,
            'position_name' => $emp->org?->position?->name,
            'job_level' => $emp->org?->job_level,
            'role' => $emp->user?->roleCode(),
            'is_intern' => $emp->hasInternLabel(),
            'email' => $emp->user?->email,
            'team_id' => $emp->org?->team_id,
        ];
    }

    /** @param array<int> $ids @return list<array<string, mixed>> */
    private function people(array $ids): array
    {
        return array_map($this->person(...), array_values($ids));
    }

    /** @return array<int, non-empty-list<string>> */
    private function automaticPlaces(): array
    {
        $leads = [];
        foreach ($this->teams as $key => $team) {
            if ($team->lead_employee_id !== null) {
                $leads[$team->lead_employee_id][] = "lead:{$key}";
            }
        }

        $places = [];
        foreach ($this->employees as $id => $emp) {
            $own = $leads[$id] ?? [];
            if ($emp->org?->job_level === 'ceo' || $emp->user?->roleCode() === Role::SUPER_ADMIN) {
                $places[$id] = ['executives', ...$own];

                continue;
            }
            $teamKey = $emp->org?->team_id !== null ? "team:{$emp->org->team_id}" : null;
            if ($teamKey !== null && isset($this->teams[$teamKey]) && ! in_array("lead:{$teamKey}", $own, true)) {
                $own[] = "member:{$teamKey}";
            }
            // หัวหน้าทีมที่ไม่ได้สังกัดทีมใด อยู่ในแผนผังแล้วในฐานะหัวหน้า จึงไม่นับเป็นผู้ที่ไม่มีทีม
            $places[$id] = $own ?: ['unassigned'];
        }

        return $places;
    }

    /**
     * ข้ามคนที่ไม่ได้ทำงานแล้วและกลุ่มที่ไม่มีแล้ว (กลับไปตำแหน่งอัตโนมัติ)
     *
     * @param  array<string, mixed>  $layout
     * @param  array<string, mixed>  $groups
     * @return array<int, string>
     */
    private function validPins(array $layout, array $groups): array
    {
        return array_filter($layout['pins'], function (string $pin, int $id) use ($groups) {
            [, $key] = self::split($pin);

            return isset($this->places[$id]) && ($key === null || isset($groups[$key]));
        }, ARRAY_FILTER_USE_BOTH);
    }

    /** "lead:team:3" → ["lead", "team:3"] · "executives" → ["executives", null] @return array{string, string|null} */
    public static function split(string $place): array
    {
        return array_pad(explode(':', $place, 2), 2, null);
    }

    /**
     * เรียงตามลำดับที่บันทึกไว้ รายการที่ไม่อยู่ในลำดับ (เข้ามาใหม่) ต่อท้ายตามลำดับเดิม
     *
     * @template T of int|string
     *
     * @param  list<T>  $items
     * @param  list<T>  $order
     * @return list<T>
     */
    private static function sorted(array $items, array $order): array
    {
        return array_values(array_unique([...array_intersect($order, $items), ...$items]));
    }

    /** @param array<string, mixed> $layout @return array<string, mixed> */
    private static function group(string $name, ?string $defaultName, string $key, array $layout): array
    {
        return [
            'name' => $name, 'default_name' => $defaultName, 'is_custom' => $defaultName === null,
            'hidden' => in_array($key, $layout['hidden'], true),
            'lead' => null, 'auto_lead' => null, 'members' => [], 'extra_members' => [],
        ];
    }
}
