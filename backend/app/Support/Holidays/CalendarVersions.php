<?php

namespace App\Support\Holidays;

use App\Exceptions\ApiException;
use App\Models\Employee;
use App\Models\Employment;
use App\Models\Holiday;
use App\Models\HolidayCalendar;
use App\Models\User;
use App\Support\AuditTrail;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/** ปฏิทินหลายฉบับของบริษัท: คัดลอกจากฉบับเดิม และเลือกฉบับที่ทั้งบริษัทใช้ (28 ธ.ค. 2569 · test-plan H18–H21) */
class CalendarVersions
{
    public function __construct(private readonly CalendarRollover $rollover) {}

    /**
     * ปีเดียวกันคัดลอกทุกวัน · ข้ามปีคัดลอกเฉพาะวันหยุดบริษัทที่เพิ่มเอง โดยใช้วันและเดือนเดิม
     * เพราะวันหยุดราชการบางวันเปลี่ยนทุกปี จึงให้นำเข้าของปีนั้นแทน
     */
    public static function copyHolidays(HolidayCalendar $source, HolidayCalendar $target): int
    {
        $isSameYear = $source->year === $target->year;
        $copied = 0;
        $holidays = $source->holidays()
            ->when(! $isSameYear, fn (Builder $q) => $q->where('source', Holiday::SOURCE_MANUAL)->where('type', 'company'))
            ->get();

        foreach ($holidays as $holiday) {
            $date = $holiday->holiday_date;
            // 29 ก.พ. ไม่มีในปีปกติ
            if (! checkdate($date->month, $date->day, $target->year)) {
                continue;
            }
            $target->holidays()->create([
                'holiday_date' => sprintf('%d-%s', $target->year, $date->format('m-d')),
                ...$holiday->only(['name', 'type', 'source', 'thai_holiday_id']),
            ]);
            $copied++;
        }

        return $copied;
    }

    /** พนักงานที่ยังทำงานอยู่ของบริษัทที่ใช้ปฏิทินฉบับอื่นหรือยังไม่มีปฏิทิน */
    public static function employeesOnOther(HolidayCalendar $calendar): Builder
    {
        return Employment::query()
            ->whereHas('employee', fn (Builder $q) => $q->where('status', Employee::STATUS_ACTIVE)
                ->whereHas('org', fn (Builder $org) => $org->where('company_id', $calendar->company_id)))
            ->where(fn (Builder $q) => $q->whereNull('calendar_id')->orWhere('calendar_id', '!=', $calendar->id));
    }

    /** @return int จำนวนพนักงานที่เปลี่ยนมาใช้ฉบับนี้ */
    public function useForCompany(HolidayCalendar $calendar, User $actor): int
    {
        // พนักงานชี้ปฏิทินได้ปีเดียว ฉบับของปีอื่นที่ไม่มีคู่ในปีนี้จะทำให้วันหยุดปีนี้หายไป
        if ($calendar->year !== now()->year) {
            throw new ApiException(422, 'CALENDAR_NOT_CURRENT_YEAR', 'เลือกใช้กับทั้งบริษัทได้เฉพาะปฏิทินของปีปัจจุบัน');
        }
        if ($calendar->holidays()->doesntExist()) {
            throw new ApiException(422, 'CALENDAR_EMPTY', 'ปฏิทินนี้ยังไม่มีวันหยุด กรุณาเพิ่มหรือนำเข้าวันหยุดก่อน');
        }

        $changed = DB::transaction(function () use ($calendar, $actor) {
            $before = $calendar->status;
            $changed = self::employeesOnOther($calendar)->update(['calendar_id' => $calendar->id]);

            $ofCompany = fn () => HolidayCalendar::where('company_id', $calendar->company_id);
            // ฉบับอื่นที่เปิดใช้อยู่ปิดการแก้ไขและเก็บไว้ รวมถึงฉบับปีถัดไปของชุดนั้น เพื่อไม่ให้ขึ้นปีใหม่แล้วเปิดใช้ซ้อนกัน
            $replaced = $ofCompany()->where('year', $calendar->year)->where('status', HolidayCalendar::ACTIVE)
                ->where('id', '!=', $calendar->id)->pluck('name');
            $ofCompany()->where('year', '>=', $calendar->year)->whereIn('name', $replaced)->where('name', '!=', $calendar->name)
                ->update(['status' => HolidayCalendar::ARCHIVED]);
            // กลับมาใช้ฉบับเดิม: ฉบับปีถัดไปที่ถูกปิดไว้กลับเป็นร่าง
            $ofCompany()->where('year', '>', $calendar->year)->where('name', $calendar->name)->where('status', HolidayCalendar::ARCHIVED)
                ->update(['status' => HolidayCalendar::DRAFT]);
            $calendar->update(['status' => HolidayCalendar::ACTIVE]);

            AuditTrail::record($actor, AuditTrail::UPDATE, 'HOLIDAY_CALENDAR', $calendar->id, ['status' => $before],
                ['name' => $calendar->name, 'year' => $calendar->year, 'status' => HolidayCalendar::ACTIVE, 'changed_employees' => $changed],
                $calendar->company_id, 'ใช้ปฏิทินฉบับนี้กับทั้งบริษัท');

            return $changed;
        });

        // เดือนธันวาคม: เตรียมปีหน้าของฉบับใหม่ทันที ไม่ต้องรอรอบ 02:00 เพื่อให้ใบลาของปีหน้าเห็นวันหยุด
        if (now()->month === 12) {
            $this->rollover->prepareNextYear(now());
        }

        return $changed;
    }
}
