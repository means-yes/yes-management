<?php

namespace App\Support\Organization;

use App\Exceptions\ApiException;
use App\Models\OrgChartLayout;
use Illuminate\Validation\ValidationException;

/**
 * แปลงสิ่งที่หน้าแก้ไขแผนผังส่งมาเป็น layout ที่เก็บ (Feature 2 · 30 ธ.ค. 2569 · test-plan OC3–OC16)
 * เก็บเฉพาะส่วนที่ต่างจากแผนผังอัตโนมัติ · คนที่อยู่ตำแหน่งอัตโนมัติไม่ถูกตรึง จึงยังย้ายตามทีมจริงต่อไป
 */
class OrgChartLayoutBuilder
{
    public const MAX_NAME = 100;

    /** @var array<string, string> key ที่หน้าจอส่งมา (รวม new:) => key ที่เก็บ */
    private array $keys = [];

    public function __construct(private readonly OrgChart $chart) {}

    /**
     * @param  array{executives: list<int>, groups: list<array<string, mixed>>, unassigned: list<int>, hidden_people: list<int>}  $input
     * @return array<string, mixed>
     */
    public function build(array $input): array
    {
        $layout = OrgChartLayout::blank($this->chart->layout['next_custom']);
        $this->checkPeople($input);
        $this->readGroups($input['groups'], $layout);
        $this->checkNames($input['groups'], $layout);

        $leads = [];
        $target = array_fill_keys($input['executives'], 'executives')
            + array_fill_keys($input['unassigned'], 'unassigned')
            + array_fill_keys($input['hidden_people'], 'hidden');
        $orders = [
            'executives' => $input['executives'],
            'unassigned' => $input['unassigned'],
            'hidden' => $input['hidden_people'],
        ];
        foreach ($input['groups'] as $group) {
            $key = $this->keys[$group['key']];
            if ($group['lead_id'] !== null) {
                $leads[$key] = $group['lead_id'];
                $target[$group['lead_id']] = "lead:{$key}";
            }
            $target += array_fill_keys($group['member_ids'], "member:{$key}");
            $orders[$key] = $group['member_ids'];
        }

        foreach ($target as $id => $place) {
            if (! $this->isAutomatic($id, $place, $leads)) {
                $layout['pins'][$id] = $place;
            }
        }

        // จัดเองแล้วเก็บลำดับทั้งหมด เพื่อให้คนและทีมใหม่ต่อท้าย · ไม่ได้เปลี่ยนอะไรเลยไม่เก็บ แผนผังจึงยังเป็นแบบอัตโนมัติ
        $groupOrder = array_values($this->keys);
        if (OrgChartLayout::isCustomized($layout) || ! $this->isAutomaticOrder($layout, $orders, $groupOrder)) {
            $layout['orders'] = array_filter([...$orders, 'groups' => $groupOrder]);
        }

        return $layout;
    }

    /** ตำแหน่งที่ส่งมาตรงกับที่แผนผังอัตโนมัติจะแสดงหรือไม่ @param array<string, int> $leads */
    private function isAutomatic(int $id, string $place, array $leads): bool
    {
        $automatic = $this->chart->places[$id];
        [$slot, $key] = OrgChart::split($place);
        // หัวหน้าทีมจริงที่มีคนอื่นถูกตั้งแทน เป็นสมาชิกของทีมนั้นโดยอัตโนมัติ
        $displacedLead = $slot === 'member' && $automatic[0] === "lead:{$key}" && isset($leads[$key]);
        if ($place !== $automatic[0] && ! $displacedLead) {
            return false;
        }

        // เคยย้ายมาที่นี่เองและมีตำแหน่งรองด้วย: คงไว้ มิฉะนั้นการบันทึกโดยไม่แก้อะไรจะทำให้ปรากฏเพิ่มที่ทีมอื่น
        return count($automatic) === 1 || ($this->chart->layout['pins'][$id] ?? null) !== $place;
    }

    /**
     * @param  array<string, mixed>  $layout
     * @param  array<string, list<int>>  $orders
     * @param  list<string>  $groupOrder
     */
    private function isAutomaticOrder(array $layout, array $orders, array $groupOrder): bool
    {
        $automatic = $this->chart->resolve($layout);
        $same = fn (array $default, array $sent) => array_values(array_intersect($default, $sent)) === $sent;
        if (! $same(array_keys($automatic['groups']), $groupOrder)) {
            return false;
        }
        foreach ($orders as $slot => $ids) {
            if (! $same($automatic[$slot] ?? $automatic['groups'][$slot]['members'], $ids)) {
                return false;
            }
        }

        return true;
    }

    /** @param array<string, mixed> $input */
    private function checkPeople(array $input): void
    {
        $seen = [];
        $fields = [];
        foreach (['executives', 'unassigned', 'hidden_people'] as $field) {
            $fields[$field] = $input[$field];
        }
        foreach ($input['groups'] as $index => $group) {
            $fields["groups.{$index}.lead_id"] = $group['lead_id'] !== null ? [$group['lead_id']] : [];
            $fields["groups.{$index}.member_ids"] = $group['member_ids'];
        }

        foreach ($fields as $field => $ids) {
            foreach ($ids as $id) {
                $employee = $this->chart->employees->get($id);
                if ($employee === null) {
                    $message = 'มีรายชื่อที่ไม่ใช่พนักงานที่ยังทำงานอยู่ของบริษัทนี้ กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง';
                    throw new ApiException(422, 'ORG_CHART_INVALID_PERSON', $message, [$field => [$message]]);
                }
                if (isset($seen[$id])) {
                    $message = $employee->displayName().' อยู่ในแผนผังมากกว่า 1 ตำแหน่ง กรุณาเลือกเพียงตำแหน่งเดียว';
                    throw new ApiException(422, 'ORG_CHART_DUPLICATE_PERSON', $message, [$field => [$message]]);
                }
                $seen[$id] = true;
            }
        }
    }

    /**
     * @param  list<array<string, mixed>>  $groups
     * @param  array<string, mixed>  $layout
     */
    private function readGroups(array $groups, array &$layout): void
    {
        foreach ($groups as $index => $group) {
            $key = $group['key'];
            $isNew = str_starts_with($key, 'new:') && $key !== 'new:';
            if (isset($this->keys[$key]) || ! ($isNew || isset($this->chart->teams[$key]) || isset($this->chart->layout['custom'][$key]))) {
                $message = 'มีกลุ่มที่ซ้ำกันหรือไม่มีอยู่ในแผนผังของบริษัทนี้ กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง';
                throw new ApiException(422, 'ORG_CHART_INVALID_GROUP', $message, ["groups.{$index}.key" => [$message]]);
            }
            $this->keys[$key] = $isNew ? 'custom:'.$layout['next_custom']++ : $key;
            $key = $this->keys[$key];

            $name = trim((string) $group['name']);
            $team = $this->chart->teams[$key] ?? null;
            if ($team === null) {
                $layout['custom'][$key] = $name;
            } elseif ($name !== '' && $name !== trim($team->name)) {
                $layout['names'][$key] = $name;
            }
            if ($group['hidden']) {
                $layout['hidden'][] = $key;
            }
        }
        sort($layout['hidden']);
    }

    /**
     * ชื่อที่ตั้งเองห้ามว่าง (กลุ่มที่สร้างเอง) ห้ามยาวเกินกำหนด และห้ามซ้ำกับกลุ่มอื่นที่แสดงอยู่
     * ทีมจริงที่ชื่อซ้ำกันเองไม่ถือว่าผิด เพราะแก้จากหน้านี้ไม่ได้
     *
     * @param  list<array<string, mixed>>  $groups
     * @param  array<string, mixed>  $layout
     */
    private function checkNames(array $groups, array $layout): void
    {
        $own = $layout['custom'] + $layout['names'];
        $shown = [];
        foreach ($own + array_map(fn ($team) => $team->name, $this->chart->teams) as $key => $name) {
            if (! in_array($key, $layout['hidden'], true)) {
                $shown[mb_strtolower(trim($name))][] = $key;
            }
        }

        $errors = [];
        foreach ($groups as $index => $group) {
            $key = $this->keys[$group['key']];
            if (! isset($own[$key])) {
                continue;
            }
            $error = match (true) {
                $own[$key] === '' => 'กรุณาระบุชื่อกลุ่ม',
                mb_strlen($own[$key]) > self::MAX_NAME => 'ชื่อกลุ่มยาวได้ไม่เกิน '.self::MAX_NAME.' ตัวอักษร',
                ! $group['hidden'] && count($shown[mb_strtolower($own[$key])]) > 1 => 'ชื่อกลุ่มนี้ซ้ำกับกลุ่มอื่นในแผนผัง',
                default => null,
            };
            if ($error !== null) {
                $errors["groups.{$index}.name"] = [$error];
            }
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }
    }

    /**
     * สรุปย่อของ layout สำหรับประวัติระบบ เช่น moved_people: "YES501 → สมาชิก ทีม Dev"
     *
     * @param  array<string, mixed>  $layout
     * @return array<string, string|int|null>
     */
    public static function auditValues(OrgChart $chart, array $layout, int $version): array
    {
        $names = $layout['custom'] + $layout['names'] + array_map(fn ($team) => $team->name, $chart->teams);
        $code = fn (int $id): string => $chart->employees->get($id)?->employee_code ?? "#{$id}";
        $label = fn (string $key): string => $names[$key] ?? $key;
        $list = fn (array $items): ?string => $items === [] ? null : implode(', ', $items);

        $moved = [];
        $hidden = [];
        ksort($layout['pins']);
        foreach ($layout['pins'] as $id => $place) {
            [$slot, $key] = OrgChart::split($place);
            if ($slot === 'hidden') {
                $hidden[] = $code($id);

                continue;
            }
            $moved[] = $code($id).' → '.match ($slot) {
                'executives' => 'ผู้บริหาร',
                'unassigned' => 'ไม่มีทีม',
                'lead' => 'หัวหน้า '.$label($key),
                default => 'สมาชิก '.$label($key),
            };
        }
        $renamed = [];
        ksort($layout['names']);
        foreach ($layout['names'] as $key => $name) {
            $renamed[] = ($chart->teams[$key]->name ?? $key).' → '.$name;
        }
        ksort($layout['custom']);

        return [
            'version' => $version,
            'moved_people' => $list($moved),
            'hidden_people' => $list($hidden),
            'renamed_groups' => $list($renamed),
            'custom_groups' => $list(array_values($layout['custom'])),
            'hidden_groups' => $list(array_map($label, $layout['hidden'])),
            'group_order' => $list(array_map($label, $layout['orders']['groups'] ?? [])),
        ];
    }
}
