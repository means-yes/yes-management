<?php

namespace App\Http\Controllers\Api\V1\Accounts;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Models\Role;
use App\Models\Team;
use App\Models\UserAvatar;
use App\Support\Leave\LeaveService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/** รูปโปรไฟล์: ทุก role ตั้งได้เฉพาะของตน และเห็นรูปของพนักงานที่ตนมีสิทธิ์เห็น (Feature 1 · ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan AV1–AV7) */
class AvatarController extends Controller
{
    private const MAX_KILOBYTES = 2048;

    /** ด้านที่ยาวที่สุดของรูปที่เก็บ (พิกเซล) */
    private const MAX_SIDE = 512;

    /** ด้านที่ยาวที่สุดของรูปที่รับ กันไฟล์เล็กที่คลายออกแล้วกินหน่วยความจำมาก */
    private const MAX_SOURCE_SIDE = 5000;

    /**
     * รูปและชื่อต้น (ใช้ทำอักษรย่อ) ของพนักงานที่ผู้ใช้มองเห็นได้ หน้าจอโหลดครั้งเดียวแล้วใช้ทุกที่ที่มีชื่อพนักงาน (test-plan AV5)
     * SA ทุกบริษัท · Admin และ HR บริษัทตน · Lead, Employee และ Intern เฉพาะทีมตน หัวหน้าทีม และหัวหน้างานของตน
     */
    public function index(Request $request): array
    {
        $user = $request->user();
        $self = $user->employee;
        $query = Employee::query();
        if ($user->hasRole(Role::SUPER_ADMIN, Role::ADMIN, Role::HR)) {
            $query->visibleTo($user);
        } else {
            $teamIds = $self !== null ? LeaveService::teamIdsOf($self) : [];
            $people = Team::whereIn('id', $teamIds)->pluck('lead_employee_id')
                ->push($self?->id, $self?->employment?->supervisor_id)->filter()->unique()->all();
            $query->where(fn (Builder $q) => $q->whereKey($people)
                ->orWhereHas('org', fn (Builder $org) => $org->whereIn('team_id', $teamIds)));
        }

        return ['data' => $query->with(['profile', 'user.avatar', 'user.role', 'employment'])->orderBy('id')->get()->map(fn (Employee $e) => [
            'employee_id' => $e->id,
            'employee_code' => $e->employee_code,
            'first_name_th' => $e->profile?->first_name_th,
            'first_name_en' => $e->profile?->first_name_en,
            'avatar_url' => $e->user?->avatar?->url(),
            // ป้ายนักศึกษาฝึกงานใต้ชื่อในทุกหน้า (test-plan IN38)
            'is_intern' => $e->hasInternLabel(),
        ])->all()];
    }

    /** เปิดรูปด้วย version ซึ่งสุ่มและเดาไม่ได้ ได้มาจาก avatar_url ที่ API ส่งให้ผู้มีสิทธิ์เห็นเท่านั้น (test-plan AV6) */
    public function show(string $version): Response
    {
        $avatar = UserAvatar::where('version', $version)->first();
        if ($avatar === null) {
            throw new ApiException(404, 'AVATAR_NOT_FOUND', 'ไม่พบรูปโปรไฟล์');
        }

        return response($avatar->content, 200, [
            'Content-Type' => 'image/jpeg',
            'Cache-Control' => 'no-store',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $file = $request->file('avatar');
        if ($file instanceof UploadedFile && ($file->getError() === UPLOAD_ERR_INI_SIZE || $file->getSize() > self::MAX_KILOBYTES * 1024)) {
            throw new ApiException(422, 'AVATAR_TOO_LARGE', 'ขนาดไฟล์รูปภาพต้องไม่เกิน 2 MB');
        }
        $side = self::MAX_SOURCE_SIDE;
        $valid = Validator::make($request->all(), [
            'avatar' => ['required', 'file', 'mimes:jpg,jpeg,png,webp', "dimensions:max_width={$side},max_height={$side}"],
        ])->passes();
        $content = $valid ? self::toJpeg($file->get()) : null;
        if ($content === null) {
            throw new ApiException(422, 'INVALID_AVATAR_TYPE', 'รองรับเฉพาะไฟล์รูปภาพ .jpg, .jpeg, .png หรือ .webp เท่านั้น');
        }

        $userId = $request->user()->id;
        UserAvatar::updateOrCreate(['user_id' => $userId], ['version' => Str::random(16), 'content' => $content]);

        return response()->json([
            'data' => ['avatar_url' => UserAvatar::urlFor($userId)],
            'message' => 'อัปเดตรูปโปรไฟล์เรียบร้อยแล้ว',
        ]);
    }

    /** สร้างรูปใหม่เป็น JPEG: ย่อขนาด และตัดข้อมูลแฝงในไฟล์ เช่น พิกัดที่ถ่าย · อ่านเป็นรูปไม่ได้ = null */
    private static function toJpeg(string $bytes): ?string
    {
        $source = @imagecreatefromstring($bytes);
        if ($source === false) {
            return null;
        }
        $width = imagesx($source);
        $height = imagesy($source);
        $scale = min(1, self::MAX_SIDE / max($width, $height));
        $newWidth = max(1, (int) round($width * $scale));
        $newHeight = max(1, (int) round($height * $scale));

        // พื้นขาวสำหรับรูปโปร่งใส เพราะ JPEG ไม่มีพื้นโปร่งใส
        $target = imagecreatetruecolor($newWidth, $newHeight);
        imagefill($target, 0, 0, imagecolorallocate($target, 255, 255, 255));
        imagecopyresampled($target, $source, 0, 0, 0, 0, $newWidth, $newHeight, $width, $height);

        ob_start();
        imagejpeg($target, null, 88);

        return ob_get_clean() ?: null;
    }
}
