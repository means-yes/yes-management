<?php

namespace App\Http\Controllers\Api\V1\Feedback;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\FeedbackPost;
use App\Models\FeedbackReply;
use App\Models\User;
use App\Support\AuditTrail;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * กระดานข้อเสนอแนะ (Feature 15 · ผู้ดูแลโครงการตัดสิน 17 ธ.ค. 2569 · test-plan FB1–FB9)
 * - กระดานเดียวใช้ร่วมกันทั้ง 2 บริษัท ทุก role อ่าน ตั้งกระทู้ และตอบได้ (ข้อยกเว้นของ ADR-0006 ชั้นที่ 2)
 * - Super admin, Admin และ HR (FeedbackPost::MODERATOR_ROLES) เปลี่ยนสถานะ ปักหมุด ลบของผู้อื่น และตอบในกระทู้ที่ปิดแล้ว
 * - เจ้าของลบกระทู้หรือคำตอบของตนเองได้ · ลบจริงพร้อมคำตอบ และบันทึกเนื้อหาที่ถูกลบใน AUDIT_LOG
 */
class FeedbackController extends Controller
{
    private const AUTHOR_RELATIONS = ['author.role', 'author.avatar', 'author.employee.profile', 'author.employee.org.company'];

    private const TITLE_MAX = 200;

    private const BODY_MAX = 5000;

    public function index(Request $request): array
    {
        $data = $request->validate([
            'q' => ['nullable', 'string', 'max:200'],
            'category' => ['nullable', Rule::in(FeedbackPost::CATEGORIES)],
            'status' => ['nullable', Rule::in(FeedbackPost::STATUSES)],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:50'],
        ], [
            'category.in' => 'หมวดหมู่ต้องเป็น bug, feature, ui หรือ general',
            'status.in' => 'สถานะต้องเป็น open, in_progress, resolved หรือ closed',
            'per_page.max' => 'แสดงได้ไม่เกิน 50 รายการต่อหน้า',
        ]);
        /** @var User $actor */
        $actor = $request->user();

        // ตัวนับแต่ละสถานะใช้ตัวกรองคำค้นและหมวดหมู่ แต่ไม่กรองสถานะ เพื่อให้แท็บสถานะแสดงจำนวนของทุกแท็บ
        $base = FeedbackPost::query()
            ->when(isset($data['category']), fn (Builder $q) => $q->where('category', $data['category']))
            ->when(trim((string) ($data['q'] ?? '')) !== '', fn (Builder $q) => $this->search($q, trim($data['q'])));

        $byStatus = (clone $base)->selectRaw('status, COUNT(*) AS total')->groupBy('status')->pluck('total', 'status');
        $counts = ['all' => (int) $byStatus->sum()];
        foreach (FeedbackPost::STATUSES as $status) {
            $counts[$status] = (int) ($byStatus[$status] ?? 0);
        }
        // ตัวเลขบนเมนู: กระทู้ open ที่ผู้เปิดดูยังไม่เคยเปิดอ่าน · ไม่ขึ้นกับคำค้นและหมวดหมู่ (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan FB9)
        $counts['unread'] = FeedbackPost::query()->where('status', FeedbackPost::OPEN)->unreadBy($actor)->count();

        $page = (clone $base)
            ->when(isset($data['status']), fn (Builder $q) => $q->where('status', $data['status']))
            ->with(self::AUTHOR_RELATIONS)->withCount('replies')
            ->withExists(['reads as is_read' => fn (Builder $q) => $q->where('user_id', $actor->id)])
            ->orderByDesc('is_pinned')->orderByDesc('created_at')->orderByDesc('id')
            ->paginate((int) ($data['per_page'] ?? 10), ['*'], 'page', (int) ($data['page'] ?? 1));

        return [
            'data' => collect($page->items())->map(fn (FeedbackPost $p) => $this->presentPost($p, $actor))->all(),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
                'counts' => $counts,
            ],
        ];
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validatePost($request);
        /** @var User $actor */
        $actor = $request->user();

        $post = FeedbackPost::create([
            'author_id' => $actor->id,
            'category' => $data['category'],
            'status' => FeedbackPost::OPEN,
            'is_pinned' => false,
            'title' => $data['title'],
            'body' => $data['body'],
        ]);
        // ผู้ตั้งกระทู้ถือว่าอ่านแล้ว ไม่นับในตัวเลขบนเมนูของตนเอง
        $post->markReadBy($actor);

        return response()->json([
            'data' => $this->presentPost($post->load(self::AUTHOR_RELATIONS)->loadCount('replies'), $actor),
            'message' => 'สร้างกระทู้ข้อเสนอแนะเรียบร้อยแล้ว',
        ], 201);
    }

    /**
     * เปิดหน้าข้อเสนอแนะ = อ่านทุกกระทู้แล้ว ตัวเลขบนเมนูหายทันทีโดยไม่ต้องเปิดทีละกระทู้ (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan FB9)
     * insertOrIgnore: เปิดหน้าพร้อมกันหลายแท็บแล้วไม่ชน unique (user_id, feedback_post_id)
     */
    public function markRead(Request $request): array
    {
        /** @var User $actor */
        $actor = $request->user();
        $ids = FeedbackPost::query()->unreadBy($actor)->pluck('id');
        if ($ids->isNotEmpty()) {
            $now = now();
            DB::table('feedback_post_reads')->insertOrIgnore($ids->map(fn (int $id) => [
                'feedback_post_id' => $id, 'user_id' => $actor->id, 'read_at' => $now,
            ])->all());
        }

        return ['data' => ['unread' => 0]];
    }

    public function show(Request $request, int $feedback): array
    {
        $data = $request->validate([
            'replies_page' => ['nullable', 'integer', 'min:1'],
            'replies_per_page' => ['nullable', 'integer', 'min:1', 'max:50'],
        ], ['replies_per_page.max' => 'แสดงคำตอบได้ไม่เกิน 50 รายการต่อหน้า']);
        /** @var User $actor */
        $actor = $request->user();
        $post = $this->findPost($feedback)->load(self::AUTHOR_RELATIONS)->loadCount('replies');
        // เปิดกระทู้ = อ่านแล้ว · ไม่นับในตัวเลขบนเมนูอีกแม้มีคำตอบใหม่ (ผู้ใช้สั่ง 21 ธ.ค. 2569)
        $post->markReadBy($actor);

        // คำตอบเรียงจากเก่าไปใหม่ตามลำดับการสนทนา
        $replies = $post->replies()->with(self::AUTHOR_RELATIONS)->orderBy('id')
            ->paginate((int) ($data['replies_per_page'] ?? 20), ['*'], 'replies_page', (int) ($data['replies_page'] ?? 1));

        return [
            'data' => $this->presentPost($post, $actor),
            'replies' => [
                'data' => collect($replies->items())->map(fn (FeedbackReply $r) => $this->presentReply($r, $actor))->all(),
                'meta' => [
                    'current_page' => $replies->currentPage(),
                    'last_page' => $replies->lastPage(),
                    'per_page' => $replies->perPage(),
                    'total' => $replies->total(),
                ],
            ],
        ];
    }

    public function reply(Request $request, int $feedback): JsonResponse
    {
        $data = $request->validate([
            'body' => ['required', 'string', 'max:'.self::BODY_MAX],
        ], [
            'body.required' => 'กรุณาพิมพ์คำตอบ',
            'body.max' => 'คำตอบยาวได้ไม่เกิน '.self::BODY_MAX.' ตัวอักษร',
        ]);
        $body = $this->requireText($data['body'], 'body', 'กรุณาพิมพ์คำตอบ');
        /** @var User $actor */
        $actor = $request->user();

        $reply = DB::transaction(function () use ($feedback, $actor, $body) {
            // ล็อกแถวกันกรณีผู้ดูแลปิดกระทู้พร้อมกับมีคนกำลังตอบ
            $post = FeedbackPost::query()->lockForUpdate()->find($feedback);
            if ($post === null) {
                throw new ApiException(404, 'FEEDBACK_NOT_FOUND', 'ไม่พบกระทู้ที่ต้องการ');
            }
            if ($post->status === FeedbackPost::CLOSED && ! FeedbackPost::isModerator($actor)) {
                throw new ApiException(409, 'FEEDBACK_CLOSED', 'กระทู้นี้ปิดรับคำตอบแล้ว');
            }
            $reply = $post->replies()->create(['author_id' => $actor->id, 'body' => $body]);
            // กระทู้ที่มีคำตอบใหม่ถือว่ามีความเคลื่อนไหวล่าสุด
            $post->touch();

            return $reply;
        });

        return response()->json([
            'data' => $this->presentReply($reply->load(self::AUTHOR_RELATIONS), $actor),
            'message' => 'ส่งคำตอบเรียบร้อยแล้ว',
        ], 201);
    }

    /** ผู้ดูแลเปลี่ยนสถานะหรือปักหมุด · บันทึกค่าก่อนและหลังใน AUDIT_LOG */
    public function update(Request $request, int $feedback): array
    {
        /** @var User $actor */
        $actor = $request->user();
        $post = $this->findPost($feedback);
        $this->requireModerator($actor);
        $data = $request->validate([
            'status' => ['sometimes', 'required', Rule::in(FeedbackPost::STATUSES)],
            'is_pinned' => ['sometimes', 'required', 'boolean'],
        ], [
            'status.*' => 'สถานะต้องเป็น open, in_progress, resolved หรือ closed',
            'is_pinned.*' => 'ค่าปักหมุดต้องเป็น true หรือ false',
        ]);
        if ($data === []) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', ['status' => ['กรุณาระบุสถานะหรือการปักหมุด']]);
        }

        $old = $post->only(array_keys($data));
        $post->fill($data);
        if ($post->isDirty()) {
            $changed = array_keys($post->getDirty());
            $post->save();
            AuditTrail::record($actor, AuditTrail::UPDATE, 'FEEDBACK_POST', $post->id,
                array_intersect_key($old, array_flip($changed)), $post->only($changed), $this->companyOf($post->author));
        }

        return [
            'data' => $this->presentPost($post->load(self::AUTHOR_RELATIONS)->loadCount('replies'), $actor),
            'message' => 'อัปเดตกระทู้เรียบร้อยแล้ว',
        ];
    }

    public function destroy(Request $request, int $feedback): array
    {
        /** @var User $actor */
        $actor = $request->user();
        $post = $this->findPost($feedback)->load('author.employee.org');
        $this->requireOwnerOrModerator($actor, $post->author_id);

        DB::transaction(function () use ($post, $actor) {
            $replies = $post->replies()->orderBy('id')->get(['id', 'author_id', 'body', 'created_at']);
            AuditTrail::record($actor, AuditTrail::DELETE, 'FEEDBACK_POST', $post->id, $post->only(['author_id', 'category', 'status', 'is_pinned', 'title', 'body']) + [
                'replies' => $replies->map(fn (FeedbackReply $r) => [
                    'id' => $r->id,
                    'author_id' => $r->author_id,
                    'body' => $r->body,
                    'created_at' => $r->created_at?->toIso8601String(),
                ])->all(),
            ], null, $this->companyOf($post->author));
            // คำตอบถูกลบตาม FK cascadeOnDelete
            $post->delete();
        });

        return ['message' => 'ลบกระทู้เรียบร้อยแล้ว'];
    }

    public function destroyReply(Request $request, int $reply): array
    {
        /** @var User $actor */
        $actor = $request->user();
        $record = FeedbackReply::query()->with('author.employee.org')->find($reply);
        if ($record === null) {
            throw new ApiException(404, 'FEEDBACK_REPLY_NOT_FOUND', 'ไม่พบคำตอบที่ต้องการ');
        }
        $this->requireOwnerOrModerator($actor, $record->author_id);

        DB::transaction(function () use ($record, $actor) {
            AuditTrail::record($actor, AuditTrail::DELETE, 'FEEDBACK_REPLY', $record->id,
                $record->only(['feedback_post_id', 'author_id', 'body']), null, $this->companyOf($record->author));
            $record->delete();
        });

        return ['message' => 'ลบคำตอบเรียบร้อยแล้ว'];
    }

    // ---------- ตัวช่วย ----------

    private function validatePost(Request $request): array
    {
        $data = $request->validate([
            'category' => ['nullable', Rule::in(FeedbackPost::CATEGORIES)],
            'title' => ['required', 'string', 'max:'.self::TITLE_MAX],
            'body' => ['required', 'string', 'max:'.self::BODY_MAX],
        ], [
            'category.*' => 'หมวดหมู่ต้องเป็น bug, feature, ui หรือ general',
            'title.required' => 'กรุณากรอกหัวข้อกระทู้',
            'title.max' => 'หัวข้อยาวได้ไม่เกิน '.self::TITLE_MAX.' ตัวอักษร',
            'body.required' => 'กรุณากรอกรายละเอียด',
            'body.max' => 'รายละเอียดยาวได้ไม่เกิน '.self::BODY_MAX.' ตัวอักษร',
        ]);
        $data['title'] = $this->requireText($data['title'], 'title', 'กรุณากรอกหัวข้อกระทู้');
        $data['body'] = $this->requireText($data['body'], 'body', 'กรุณากรอกรายละเอียด');
        $data['category'] ??= FeedbackPost::DEFAULT_CATEGORY;

        return $data;
    }

    /** ข้อความที่มีแต่ช่องว่างถือว่าไม่ได้กรอก */
    private function requireText(string $value, string $field, string $message): string
    {
        $value = trim($value);
        if ($value === '') {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', [$field => [$message]]);
        }

        return $value;
    }

    /** ค้นจากหัวข้อ รายละเอียด และชื่อผู้โพสต์ (ชื่อไม่ได้เข้ารหัส · เลขบัตรไม่ถูกค้น) */
    private function search(Builder $query, string $term): Builder
    {
        $like = '%'.addcslashes($term, '%_\\').'%';

        return $query->where(fn (Builder $q) => $q
            ->where('title', 'like', $like)
            ->orWhere('body', 'like', $like)
            ->orWhereHas('author.employee.profile', fn (Builder $p) => $p->matchingName($term)));
    }

    private function findPost(int $id): FeedbackPost
    {
        $post = FeedbackPost::query()->find($id);
        if ($post === null) {
            throw new ApiException(404, 'FEEDBACK_NOT_FOUND', 'ไม่พบกระทู้ที่ต้องการ');
        }

        return $post;
    }

    private function requireModerator(User $actor): void
    {
        if (! FeedbackPost::isModerator($actor)) {
            throw new ApiException(403, 'FORBIDDEN', 'เฉพาะ Super admin, Admin และ HR จัดการกระทู้ได้');
        }
    }

    private function requireOwnerOrModerator(User $actor, ?int $authorId): void
    {
        if ($authorId !== $actor->id && ! FeedbackPost::isModerator($actor)) {
            throw new ApiException(403, 'FORBIDDEN', 'ท่านลบได้เฉพาะกระทู้หรือคำตอบของตนเอง');
        }
    }

    private function companyOf(?User $user): ?int
    {
        return $user?->employee?->org?->company_id;
    }

    /** @return array<string, mixed> */
    private function presentAuthor(?User $user): ?array
    {
        if ($user === null) {
            return null;
        }
        $employee = $user->employee;

        return [
            'id' => $user->id,
            // ชื่อผู้โพสต์จากข้อมูลพนักงาน · ไม่มีข้อมูลพนักงาน (เช่น บัญชีระบบ) ใช้คำกลางแทนอีเมล
            'full_name' => $employee?->profile?->fullNameTh() ? $employee->labelName() : 'ผู้ใช้งานระบบ',
            'role' => $user->role?->code,
            'company_name' => $employee?->org?->company?->name,
            // ผู้โพสต์อาจอยู่ต่างบริษัท จึงส่งรูปมาพร้อมกระทู้ ไม่อ่านจาก GET /avatars
            'avatar_url' => $user->avatar?->url(),
        ];
    }

    /** @return array<string, mixed> */
    private function presentPost(FeedbackPost $post, User $actor): array
    {
        return [
            'id' => $post->id,
            'category' => $post->category,
            'status' => $post->status,
            'is_pinned' => $post->is_pinned,
            'title' => $post->title,
            'body' => $post->body,
            'author' => $this->presentAuthor($post->author),
            'is_owner' => $post->author_id !== null && $post->author_id === $actor->id,
            'replies_count' => (int) ($post->replies_count ?? 0),
            // รายการกระทู้ส่งว่าผู้เปิดดูอ่านแล้วหรือยัง · หน้าอื่นที่ไม่ได้โหลดค่านี้ถือว่าอ่านแล้ว (เปิดดูหรือเพิ่งสร้าง)
            'is_read' => (bool) ($post->is_read ?? true),
            'created_at' => $post->created_at?->toIso8601String(),
            'updated_at' => $post->updated_at?->toIso8601String(),
        ];
    }

    /** @return array<string, mixed> */
    private function presentReply(FeedbackReply $reply, User $actor): array
    {
        return [
            'id' => $reply->id,
            'feedback_id' => $reply->feedback_post_id,
            'body' => $reply->body,
            'author' => $this->presentAuthor($reply->author),
            'is_owner' => $reply->author_id !== null && $reply->author_id === $actor->id,
            'created_at' => $reply->created_at?->toIso8601String(),
        ];
    }
}
