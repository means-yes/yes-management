<?php

namespace App\Http\Requests\Organization;

use Illuminate\Foundation\Http\FormRequest;

/**
 * บันทึกการจัดแผนผังองค์กร (Feature 2 · 30 ธ.ค. 2569) · ตรวจเฉพาะรูปแบบข้อมูล
 * คนซ้ำ คนนอกบริษัท กลุ่มที่ไม่มี และชื่อกลุ่ม ตรวจใน OrgChartLayoutBuilder เพราะต้องเทียบกับข้อมูลปัจจุบัน
 */
class OrgChartLayoutRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'company_id' => ['required', 'integer'],
            'version' => ['required', 'string', 'max:100'],
            'executives' => ['present', 'array', 'list'],
            'executives.*' => ['integer'],
            'groups' => ['present', 'array', 'list', 'max:500'],
            'groups.*' => ['array'],
            'groups.*.key' => ['required', 'string', 'max:100'],
            'groups.*.name' => ['nullable', 'string', 'max:255'],
            'groups.*.hidden' => ['required', 'boolean'],
            'groups.*.lead_id' => ['nullable', 'integer'],
            'groups.*.member_ids' => ['present', 'array', 'list'],
            'groups.*.member_ids.*' => ['integer'],
            'unassigned' => ['present', 'array', 'list'],
            'unassigned.*' => ['integer'],
            'hidden_people' => ['present', 'array', 'list'],
            'hidden_people.*' => ['integer'],
        ];
    }

    public function messages(): array
    {
        return [
            'company_id.*' => 'กรุณาเลือกบริษัท',
            'version.*' => 'ไม่พบรุ่นของแผนผัง กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง',
            'groups.*.name.*' => 'ชื่อกลุ่มยาวได้ไม่เกิน 100 ตัวอักษร',
            '*' => 'ข้อมูลแผนผังไม่ครบถ้วนหรือไม่ถูกต้อง กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง',
        ];
    }

    /** @return array{executives: list<int>, groups: list<array<string, mixed>>, unassigned: list<int>, hidden_people: list<int>} */
    public function layoutInput(): array
    {
        $ids = fn (array $values): array => array_map(intval(...), $values);

        return [
            'executives' => $ids($this->validated('executives')),
            'unassigned' => $ids($this->validated('unassigned')),
            'hidden_people' => $ids($this->validated('hidden_people')),
            'groups' => array_map(fn (array $group) => [
                'key' => $group['key'],
                'name' => $group['name'] ?? null,
                'hidden' => filter_var($group['hidden'], FILTER_VALIDATE_BOOLEAN),
                'lead_id' => isset($group['lead_id']) ? (int) $group['lead_id'] : null,
                'member_ids' => $ids($group['member_ids']),
            ], $this->validated('groups')),
        ];
    }
}
