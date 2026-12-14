<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** หนึ่งแถวในหน้าประวัติระบบ (Audit Log) พร้อมข้อมูลก่อน–หลังสำหรับปุ่ม "ดู Diff" */
class AuditLogResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $old = $this->old_values ?? [];
        $new = $this->new_values ?? [];
        $changed = array_values(array_filter(
            array_unique([...array_keys($old), ...array_keys($new)]),
            fn ($key) => ($old[$key] ?? null) !== ($new[$key] ?? null),
        ));

        return [
            'id' => $this->id,
            'acted_at' => $this->acted_at?->toIso8601String(),
            'actor' => $this->user ? ['id' => $this->user->id, 'email' => $this->user->email] : null,
            'company' => $this->company ? ['id' => $this->company->id, 'name' => $this->company->name] : null,
            'action' => $this->action,
            'target_table' => $this->target_table,
            'target_id' => $this->target_id,
            // สรุปการเปลี่ยนแปลง เช่น "role: EMP → LEAD"
            'summary' => implode(', ', array_map(
                fn ($key) => $key.': '.$this->display($old[$key] ?? null).' → '.$this->display($new[$key] ?? null),
                $changed,
            )),
            'reason' => $this->reason,
            'old_values' => $this->old_values,
            'new_values' => $this->new_values,
        ];
    }

    private function display(mixed $value): string
    {
        return match (true) {
            $value === null => '-',
            is_bool($value) => $value ? 'true' : 'false',
            is_array($value) => json_encode($value, JSON_UNESCAPED_UNICODE),
            default => (string) $value,
        };
    }
}
