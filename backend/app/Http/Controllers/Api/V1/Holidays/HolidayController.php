<?php

namespace App\Http\Controllers\Api\V1\Holidays;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Holiday;
use App\Models\HolidayCalendar;
use App\Support\AuditTrail;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * วันหยุดแต่ละวัน (Feature 9) · SA, ADMIN, HR ตรวจที่ route และจำกัดบริษัทผ่านปฏิทิน
 * วันที่ HR เพิ่มหรือแก้มี source = manual การนำเข้าวันหยุดไทยซ้ำจึงไม่ลบหรือทับวันเหล่านี้
 */
class HolidayController extends Controller
{
    public function store(Request $request, int $calendar): JsonResponse
    {
        $target = $this->editableCalendar($request, $calendar);
        $holiday = $target->holidays()->create($this->validated($request, $target) + ['source' => Holiday::SOURCE_MANUAL]);
        $this->audit($request, AuditTrail::CREATE, $holiday, null, $holiday->only(['holiday_date', 'name', 'type']));

        return response()->json(['data' => $this->present($holiday), 'message' => 'เพิ่มวันหยุดเรียบร้อยแล้ว'], 201);
    }

    public function update(Request $request, int $holiday): JsonResponse
    {
        $target = $this->findVisible($request, $holiday);
        $calendar = $this->editableCalendar($request, $target->calendar_id);
        $target->fill($this->validated($request, $calendar, $target->id) + ['source' => Holiday::SOURCE_MANUAL]);

        if ($target->isDirty()) {
            $old = array_intersect_key($target->getOriginal(), $target->getDirty());
            $this->audit($request, AuditTrail::UPDATE, $target, $old, $target->getDirty());
            $target->save();
        }

        return response()->json(['data' => $this->present($target), 'message' => 'แก้ไขวันหยุดเรียบร้อยแล้ว']);
    }

    public function destroy(Request $request, int $holiday): JsonResponse
    {
        $target = $this->findVisible($request, $holiday);
        $this->editableCalendar($request, $target->calendar_id);
        $this->audit($request, AuditTrail::DELETE, $target, $target->only(['holiday_date', 'name', 'type', 'source']), null);
        $target->delete();

        return response()->json(['message' => 'ลบวันหยุดเรียบร้อยแล้ว']);
    }

    private function validated(Request $request, HolidayCalendar $calendar, ?int $ignoreId = null): array
    {
        return $request->validate([
            'holiday_date' => ['required', 'date_format:Y-m-d', "after_or_equal:{$calendar->year}-01-01", "before_or_equal:{$calendar->year}-12-31",
                Rule::unique('holidays', 'holiday_date')->where('calendar_id', $calendar->id)->ignore($ignoreId)],
            'name' => ['required', 'string', 'max:255'],
            'type' => ['required', Rule::in(Holiday::TYPES)],
        ], [
            'holiday_date.required' => 'กรุณาระบุวันที่',
            'holiday_date.date_format' => 'รูปแบบวันที่ไม่ถูกต้อง',
            'holiday_date.after_or_equal' => "วันหยุดต้องอยู่ในปี {$calendar->year} ของปฏิทินนี้",
            'holiday_date.before_or_equal' => "วันหยุดต้องอยู่ในปี {$calendar->year} ของปฏิทินนี้",
            'holiday_date.unique' => 'วันนี้เป็นวันหยุดในปฏิทินนี้อยู่แล้ว',
            'name.required' => 'กรุณาระบุชื่อวันหยุด',
            'name.max' => 'ชื่อวันหยุดยาวได้ไม่เกิน 255 ตัวอักษร',
            'type.*' => 'ประเภทต้องเป็น public, substitute หรือ company',
        ]);
    }

    private function editableCalendar(Request $request, int $id): HolidayCalendar
    {
        $calendar = HolidayCalendar::query()->visibleTo($request->user())->findOrFail($id);
        if ($calendar->status === HolidayCalendar::ARCHIVED) {
            throw new ApiException(409, 'CALENDAR_ARCHIVED', 'ปฏิทินที่เก็บถาวรแล้วแก้ไขไม่ได้');
        }

        return $calendar;
    }

    private function findVisible(Request $request, int $id): Holiday
    {
        return Holiday::query()
            ->whereHas('calendar', fn ($q) => $q->visibleTo($request->user()))
            ->findOrFail($id);
    }

    private function audit(Request $request, string $action, Holiday $holiday, ?array $old, ?array $new): void
    {
        $calendar = $holiday->calendar;
        $label = ['calendar' => "{$calendar->name} {$calendar->year}"];
        AuditTrail::record($request->user(), $action, 'HOLIDAY', $holiday->id,
            $old === null ? null : $label + $old, $new === null ? null : $label + $new, $calendar->company_id);
    }

    private function present(Holiday $holiday): array
    {
        return [
            'id' => $holiday->id,
            'calendar_id' => $holiday->calendar_id,
            'holiday_date' => $holiday->holiday_date->format('Y-m-d'),
            'name' => $holiday->name,
            'type' => $holiday->type,
            'source' => $holiday->source,
        ];
    }
}
