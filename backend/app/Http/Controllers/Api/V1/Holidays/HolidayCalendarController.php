<?php

namespace App\Http\Controllers\Api\V1\Holidays;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Resources\Holidays\HolidayCalendarResource;
use App\Models\HolidayCalendar;
use App\Models\User;
use App\Support\AuditTrail;
use App\Support\Holidays\CalendarVersions;
use App\Support\Holidays\HolidaySheetReader;
use App\Support\Holidays\ThaiHolidayImporter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * ปฏิทินวันหยุด (Feature 9) · ทุก role ดูปฏิทินของบริษัทตน (SA ดูได้ทุกบริษัท)
 * เพิ่ม แก้ ลบ และนำเข้าวันหยุดไทย: SA, ADMIN, HR ตรวจที่ route และจำกัดบริษัทด้วย visibleTo (บริษัทอื่นได้ 404)
 */
class HolidayCalendarController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $request->validate(['year' => ['nullable', 'integer'], 'company_id' => ['nullable', 'integer']]);

        $calendars = HolidayCalendar::query()
            ->visibleTo($request->user())
            ->when($request->filled('year'), fn ($q) => $q->where('year', $request->integer('year')))
            ->when($request->filled('company_id'), fn ($q) => $q->where('company_id', $request->integer('company_id')))
            ->with('company')->withCount(['holidays', 'employments'])
            ->orderByDesc('year')->orderBy('company_id')->orderBy('name')
            ->get();

        return HolidayCalendarResource::collection($calendars);
    }

    public function show(Request $request, int $calendar): HolidayCalendarResource
    {
        // feed_url ให้หน้าจอทำลิงก์ดาวน์โหลดไฟล์ .ics สำหรับนำเข้าด้วยการอัปโหลด (ADR-0007) โดยไม่ต้องเขียน URL ไว้ใน Frontend
        // other_employees = จำนวนพนักงานที่จะเปลี่ยนเมื่อใช้ฉบับนี้กับทั้งบริษัท (null = ไม่ใช่ปีปัจจุบัน จึงเลือกใช้ไม่ได้)
        $target = $this->findVisible($request, $calendar)->load('holidays');

        return (new HolidayCalendarResource($target))->additional(['meta' => [
            'feed_url' => config('holidays.feed_url'),
            'other_employees' => $target->year === now()->year ? CalendarVersions::employeesOnOther($target)->count() : null,
        ]]);
    }

    /** copy_from_id = คัดลอกจากฉบับเดิม · ข้ามปีจะนำเข้าวันหยุดราชการไทยของปีใหม่ให้ด้วย */
    public function store(Request $request, ThaiHolidayImporter $importer): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $data = $request->validate([
            'company_id' => ['required', 'integer', $actor->isSuperAdmin() ? Rule::exists('companies', 'id') : Rule::in([$actor->companyId()])],
            'name' => ['required', 'string', 'max:100',
                Rule::unique('holiday_calendars', 'name')->where('company_id', $request->integer('company_id'))->where('year', $request->integer('year'))],
            'year' => ['required', 'integer', 'between:2000,2100'],
            'copy_from_id' => ['nullable', 'integer', Rule::exists('holiday_calendars', 'id')->where('company_id', $request->integer('company_id'))],
        ], $this->messages());
        $source = isset($data['copy_from_id']) ? HolidayCalendar::findOrFail($data['copy_from_id']) : null;
        unset($data['copy_from_id']);

        [$calendar, $copied] = DB::transaction(function () use ($data, $source, $actor) {
            $calendar = HolidayCalendar::create($data + ['status' => HolidayCalendar::DRAFT]);
            $copied = $source === null ? 0 : CalendarVersions::copyHolidays($source, $calendar);
            AuditTrail::record($actor, AuditTrail::CREATE, 'HOLIDAY_CALENDAR', $calendar->id, null,
                $calendar->only(['name', 'year', 'status']) + ($source === null ? [] : ['copied_from' => "{$source->name} {$source->year}", 'copied_holidays' => $copied]),
                $calendar->company_id);

            return [$calendar, $copied];
        });

        $message = "สร้างปฏิทิน {$calendar->name} ปี {$calendar->year} เป็นฉบับร่างแล้ว";
        if ($source !== null) {
            $message .= " คัดลอก {$copied} วัน";
        }
        if ($source !== null && $source->year !== $calendar->year) {
            try {
                $message .= " และนำเข้าวันหยุดราชการไทย {$importer->import($calendar, $actor)['imported']} วัน";
            } catch (ApiException $e) {
                // ปฏิทินสร้างแล้ว ให้ผู้ใช้กดนำเข้าเองภายหลัง
                $message .= " แต่นำเข้าวันหยุดราชการไทยไม่สำเร็จ: {$e->getMessage()}";
            }
        }

        return (new HolidayCalendarResource($calendar->load('company', 'holidays')))
            ->additional(['message' => $message])
            ->response()->setStatusCode(201);
    }

    /** ใช้ฉบับนี้กับพนักงานทุกคนของบริษัท · ฉบับอื่นที่เปิดใช้อยู่ปิดการแก้ไขและเก็บไว้ */
    public function useForCompany(Request $request, int $calendar, CalendarVersions $versions): HolidayCalendarResource
    {
        /** @var User $actor */
        $actor = $request->user();
        $target = $this->findVisible($request, $calendar);
        $changed = $versions->useForCompany($target, $actor);

        return (new HolidayCalendarResource($target->load('company', 'holidays')))->additional([
            'message' => "ใช้ {$target->name} ปี {$target->year} กับทั้งบริษัทแล้ว เปลี่ยนปฏิทินให้พนักงาน {$changed} คน",
            'meta' => ['changed_employees' => $changed],
        ]);
    }

    /** แก้ชื่อหรือสถานะ (draft = ร่างปีหน้า, active = ใช้งาน, archived = ปิดการแก้ไข) */
    public function update(Request $request, int $calendar): HolidayCalendarResource
    {
        $target = $this->findVisible($request, $calendar);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:100',
                Rule::unique('holiday_calendars', 'name')->where('company_id', $target->company_id)->where('year', $target->year)->ignore($target->id)],
            'status' => ['required', Rule::in(HolidayCalendar::STATUSES)],
        ], $this->messages());

        $target->fill($data);
        if ($target->isDirty()) {
            AuditTrail::record($request->user(), AuditTrail::UPDATE, 'HOLIDAY_CALENDAR', $target->id,
                array_intersect_key($target->getOriginal(), $target->getDirty()), $target->getDirty(), $target->company_id);
            $target->save();
        }

        return (new HolidayCalendarResource($target->load('company', 'holidays')))->additional(['message' => 'บันทึกปฏิทินเรียบร้อยแล้ว']);
    }

    public function destroy(Request $request, int $calendar): JsonResponse
    {
        $target = $this->findVisible($request, $calendar);
        if ($target->status === HolidayCalendar::ACTIVE) {
            throw new ApiException(409, 'CALENDAR_ACTIVE', 'ลบปฏิทินที่กำลังใช้งานไม่ได้ ให้ปิดการแก้ไขแทน');
        }
        if ($target->employments()->exists()) {
            throw new ApiException(409, 'CALENDAR_IN_USE', 'ลบปฏิทินนี้ไม่ได้ เนื่องจากยังมีพนักงานใช้อยู่');
        }

        AuditTrail::record($request->user(), AuditTrail::DELETE, 'HOLIDAY_CALENDAR', $target->id,
            $target->only(['name', 'year', 'status']), null, $target->company_id);
        $target->delete();

        return response()->json(['message' => 'ลบปฏิทินเรียบร้อยแล้ว']);
    }

    /** นำเข้าวันหยุดราชการไทยของปีปฏิทินนี้ตามวันที่บริษัทเลือกหยุด (ADR-0007) */
    public function importThai(Request $request, int $calendar, ThaiHolidayImporter $importer): JsonResponse
    {
        $target = $this->findVisible($request, $calendar);
        $result = $importer->import($target, $request->user());
        $message = "นำเข้าวันหยุดราชการไทย {$result['imported']} วันแล้ว"
            .($result['skipped'] > 0 ? " (ข้าม {$result['skipped']} วันที่ตรงกับวันหยุดที่เพิ่มเอง)" : '');

        return (new HolidayCalendarResource($target->load('company', 'holidays')))
            ->additional(['message' => $message, 'meta' => $result])->response();
    }

    /**
     * นำเข้าจากไฟล์ที่ HR อัปโหลด จำกัด 1 MB
     * .ics (ดาวน์โหลดจากปฏิทินสาธารณะ) ใช้กติกาเดียวกับการนำเข้าอัตโนมัติ · Excel และ CSV เพิ่มทุกวันในไฟล์
     */
    public function importThaiFile(Request $request, int $calendar, ThaiHolidayImporter $importer): JsonResponse
    {
        $target = $this->findVisible($request, $calendar);
        $request->validate(['file' => ['required', 'file', 'max:1024', 'extensions:ics,'.implode(',', HolidaySheetReader::EXTENSIONS)]], [
            'file.required' => 'กรุณาเลือกไฟล์วันหยุด',
            'file.max' => 'ไฟล์ใหญ่เกิน 1 MB',
            'file.*' => 'รองรับเฉพาะไฟล์ .xlsx, .xls, .csv และ .ics',
        ]);
        $file = $request->file('file');
        $extension = strtolower($file->getClientOriginalExtension());
        $result = $extension === 'ics'
            ? $importer->importFile($target, (string) $file->get(), $file->getClientOriginalName(), $request->user())
            : $importer->importSheet($target, $file->getRealPath(), $extension, $file->getClientOriginalName(), $request->user());
        $message = "นำเข้าวันหยุดจากไฟล์ {$file->getClientOriginalName()} {$result['imported']} วันแล้ว"
            .($result['skipped'] > 0 ? " (ข้าม {$result['skipped']} วันที่ตรงกับวันหยุดที่เพิ่มเอง)" : '');

        return (new HolidayCalendarResource($target->load('company', 'holidays')))
            ->additional(['message' => $message, 'meta' => $result])->response();
    }

    private function findVisible(Request $request, int $id): HolidayCalendar
    {
        return HolidayCalendar::query()->visibleTo($request->user())->with('company')->findOrFail($id);
    }

    private function messages(): array
    {
        return [
            'company_id.required' => 'กรุณาเลือกบริษัท',
            'company_id.*' => 'จัดการปฏิทินได้เฉพาะบริษัทของท่าน',
            'name.required' => 'กรุณาระบุชื่อปฏิทิน',
            'name.unique' => 'บริษัทนี้มีปฏิทินชื่อนี้ในปีเดียวกันแล้ว',
            'name.max' => 'ชื่อปฏิทินยาวได้ไม่เกิน 100 ตัวอักษร',
            'year.*' => 'กรุณาระบุปี ค.ศ. ระหว่าง 2000 ถึง 2100',
            'copy_from_id.*' => 'ไม่พบปฏิทินต้นแบบของบริษัทนี้',
            'status.*' => 'สถานะต้องเป็น draft, active หรือ archived',
        ];
    }
}
