<?php

namespace App\Http\Controllers\Api\V1\PatchNotes;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\PatchNote;
use App\Models\User;
use App\Support\AuditTrail;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * อัปเดตระบบ (Feature 16 · ผู้ใช้สั่งเพิ่ม 18 ธ.ค. 2569 · test-plan PN1–PN7)
 * - ทุก role ดูอัปเดตส่วนตัว (scope=personal) · Super admin, Admin และ HR ดูได้ทั้งหมด (scope=all)
 * - ตัวเลขบนเมนู = จำนวนรายการที่เผยแพร่แล้วและบัญชีนี้ยังไม่ได้อ่าน เก็บการอ่านใน PATCH_NOTE_READ
 * - Super admin เพิ่ม แก้ และลบได้ บันทึก AUDIT_LOG (`PATCH_NOTE`)
 * - รายการที่ตั้งเวลาเผยแพร่ในอนาคตมีเฉพาะ Super admin ที่เห็น และไม่นับเป็นรายการใหม่จนกว่าจะถึงเวลา
 */
class PatchNoteController extends Controller
{
    private const TITLE_MAX = 200;

    private const BODY_MAX = 5000;

    public function index(Request $request): array
    {
        $data = $request->validate([
            'scope' => ['nullable', Rule::in(PatchNote::SCOPES)],
            'audience' => ['nullable', Rule::in(PatchNote::AUDIENCES)],
            'type' => ['nullable', Rule::in(PatchNote::TYPES)],
            'menu' => ['nullable', Rule::in(PatchNote::MENUS)],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:50'],
        ], [
            'scope.in' => 'ขอบเขตต้องเป็น personal หรือ all',
            'audience.in' => 'กลุ่มผู้ใช้ต้องเป็น personal หรือ admin',
            'type.in' => 'ประเภทต้องเป็น feature, improvement หรือ fix',
            'menu.in' => 'ไม่พบเมนูที่เลือก',
            'per_page.max' => 'แสดงได้ไม่เกิน 50 รายการต่อหน้า',
        ]);
        /** @var User $actor */
        $actor = $request->user();
        $scope = $this->resolveScope($actor, $data['scope'] ?? null);
        $includeScheduled = $scope === PatchNote::SCOPE_ALL && PatchNote::isManager($actor);

        $base = PatchNote::query()->inScope($scope, $includeScheduled)
            ->when(isset($data['audience']), fn (Builder $q) => $q->where('audience', $data['audience']))
            ->when(isset($data['menu']), fn (Builder $q) => $q->where('menu', $data['menu']));

        // ตัวนับแต่ละประเภทใช้ตัวกรองกลุ่มผู้ใช้และเมนู แต่ไม่กรองประเภท เพื่อให้แท็บประเภทแสดงจำนวนได้ครบ
        $byType = (clone $base)->selectRaw('type, COUNT(*) AS total')->groupBy('type')->pluck('total', 'type');
        $counts = ['all' => (int) $byType->sum()];
        foreach (PatchNote::TYPES as $type) {
            $counts[$type] = (int) ($byType[$type] ?? 0);
        }

        $page = (clone $base)
            ->when(isset($data['type']), fn (Builder $q) => $q->where('type', $data['type']))
            ->withExists(['reads as is_read' => fn (Builder $q) => $q->where('user_id', $actor->id)])
            ->orderByDesc('published_at')->orderByDesc('id')
            ->paginate((int) ($data['per_page'] ?? 20), ['*'], 'page', (int) ($data['page'] ?? 1));

        return [
            'data' => collect($page->items())->map(fn (PatchNote $n) => $this->present($n))->all(),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
                'counts' => $counts,
                'unread' => $this->unreadIn($actor, $scope),
                'can_manage' => PatchNote::isManager($actor),
            ],
        ];
    }

    /** จำนวนรายการใหม่สำหรับป้ายบนเมนู · all เป็น null สำหรับ role ที่ไม่เห็นอัปเดตของผู้ดูแล */
    public function unreadCount(Request $request): array
    {
        /** @var User $actor */
        $actor = $request->user();

        return ['data' => $this->unreadSummary($actor)];
    }

    /** ทำเครื่องหมายว่าอ่านแล้ว: ทุกรายการที่เผยแพร่แล้วในขอบเขตที่เปิดดู */
    public function markRead(Request $request): array
    {
        $data = $request->validate([
            'scope' => ['nullable', Rule::in(PatchNote::SCOPES)],
        ], ['scope.in' => 'ขอบเขตต้องเป็น personal หรือ all']);
        /** @var User $actor */
        $actor = $request->user();
        $scope = $this->resolveScope($actor, $data['scope'] ?? null);

        $ids = PatchNote::query()->inScope($scope)->unreadBy($actor)->pluck('id');
        if ($ids->isNotEmpty()) {
            $now = now();
            // insertOrIgnore: เปิดหน้าพร้อมกันหลายแท็บแล้วไม่ชน unique (user_id, patch_note_id)
            DB::table('patch_note_reads')->insertOrIgnore($ids->map(fn (int $id) => [
                'patch_note_id' => $id,
                'user_id' => $actor->id,
                'read_at' => $now,
            ])->all());
        }

        return ['data' => $this->unreadSummary($actor)];
    }

    public function store(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->requireManager($actor);
        $data = $this->validateNote($request);

        $note = PatchNote::create($data + ['author_id' => $actor->id]);
        AuditTrail::record($actor, AuditTrail::CREATE, 'PATCH_NOTE', $note->id, null, $this->auditFields($note));

        return response()->json([
            'data' => $this->present($note->loadExists(['reads as is_read' => fn (Builder $q) => $q->where('user_id', $actor->id)])),
            'message' => 'เพิ่มรายการอัปเดตเรียบร้อยแล้ว',
        ], 201);
    }

    public function update(Request $request, int $patchNote): array
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->requireManager($actor);
        $note = $this->findNote($patchNote);
        $data = $this->validateNote($request, $note);

        $old = $this->auditFields($note);
        $note->fill($data);
        if ($note->isDirty()) {
            $changed = array_keys($note->getDirty());
            $note->save();
            $new = $this->auditFields($note);
            AuditTrail::record($actor, AuditTrail::UPDATE, 'PATCH_NOTE', $note->id,
                array_intersect_key($old, array_flip($changed)), array_intersect_key($new, array_flip($changed)));
        }

        return [
            'data' => $this->present($note->loadExists(['reads as is_read' => fn (Builder $q) => $q->where('user_id', $actor->id)])),
            'message' => 'แก้ไขรายการอัปเดตเรียบร้อยแล้ว',
        ];
    }

    public function destroy(Request $request, int $patchNote): array
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->requireManager($actor);
        $note = $this->findNote($patchNote);

        DB::transaction(function () use ($note, $actor) {
            AuditTrail::record($actor, AuditTrail::DELETE, 'PATCH_NOTE', $note->id, $this->auditFields($note), null);
            // การอ่านของรายการนี้ถูกลบตาม FK cascadeOnDelete
            $note->delete();
        });

        return ['message' => 'ลบรายการอัปเดตเรียบร้อยแล้ว'];
    }

    // ---------- ตัวช่วย ----------

    /** ไม่ส่ง scope = personal · scope all ใช้ได้เฉพาะ Super admin, Admin และ HR */
    private function resolveScope(User $actor, ?string $scope): string
    {
        $scope ??= PatchNote::SCOPE_PERSONAL;
        if ($scope === PatchNote::SCOPE_ALL && ! PatchNote::isStaff($actor)) {
            throw new ApiException(403, 'FORBIDDEN', 'เฉพาะ Super admin, Admin และ HR ดูอัปเดตของผู้ดูแลได้');
        }

        return $scope;
    }

    private function unreadIn(User $actor, string $scope): int
    {
        return PatchNote::query()->inScope($scope)->unreadBy($actor)->count();
    }

    /** @return array{personal: int, all: int|null} */
    private function unreadSummary(User $actor): array
    {
        return [
            'personal' => $this->unreadIn($actor, PatchNote::SCOPE_PERSONAL),
            'all' => PatchNote::isStaff($actor) ? $this->unreadIn($actor, PatchNote::SCOPE_ALL) : null,
        ];
    }

    /** $existing = รายการที่กำลังแก้ไข (ไม่ส่งวันเวลามา = คงวันเวลาเดิม) · null = เพิ่มใหม่ (ไม่ส่ง = เผยแพร่ทันที) */
    private function validateNote(Request $request, ?PatchNote $existing = null): array
    {
        $data = $request->validate([
            'audience' => ['nullable', Rule::in(PatchNote::AUDIENCES)],
            'type' => ['nullable', Rule::in(PatchNote::TYPES)],
            'menu' => ['nullable', Rule::in(PatchNote::MENUS)],
            'title' => ['required', 'string', 'max:'.self::TITLE_MAX],
            'body' => ['required', 'string', 'max:'.self::BODY_MAX],
            'published_at' => ['nullable', 'date'],
        ], [
            'audience.*' => 'กลุ่มผู้ใช้ต้องเป็น personal หรือ admin',
            'type.*' => 'ประเภทต้องเป็น feature, improvement หรือ fix',
            'menu.*' => 'ไม่พบเมนูที่เลือก',
            'title.required' => 'กรุณากรอกหัวข้อ',
            'title.max' => 'หัวข้อยาวได้ไม่เกิน '.self::TITLE_MAX.' ตัวอักษร',
            'body.required' => 'กรุณากรอกรายการที่แก้ไขหรือเพิ่ม',
            'body.max' => 'รายละเอียดยาวได้ไม่เกิน '.self::BODY_MAX.' ตัวอักษร',
            'published_at.date' => 'รูปแบบวันเวลาที่อัปเดตไม่ถูกต้อง',
        ]);
        $data['title'] = $this->requireText($data['title'], 'title', 'กรุณากรอกหัวข้อ');
        $data['body'] = $this->requireText($data['body'], 'body', 'กรุณากรอกรายการที่แก้ไขหรือเพิ่ม');
        // หน้าจอไม่จำแนกกลุ่มผู้ใช้ ประเภทงาน และเมนูแล้ว (ผู้ใช้สั่ง 24 ธ.ค. 2569)
        // ไม่ส่งตอนเพิ่ม = ทุกคนเห็นและใช้ค่าเริ่มต้น · ไม่ส่งตอนแก้ = คงเดิม (อัปเดตเดิมของผู้ดูแลยังซ่อนจากพนักงาน)
        $data['audience'] = $data['audience'] ?? $existing?->audience ?? PatchNote::PERSONAL;
        $data['type'] = $data['type'] ?? $existing?->type ?? PatchNote::DEFAULT_TYPE;
        $data['menu'] = $data['menu'] ?? $existing?->menu ?? PatchNote::DEFAULT_MENU;
        // ค่าที่ส่งมาตีความเป็นเวลา Asia/Bangkok (timezone ของแอป) · ไม่ส่งตอนเพิ่ม = เผยแพร่ทันที · ไม่ส่งตอนแก้ = คงเดิม
        $data['published_at'] = match (true) {
            isset($data['published_at']) => Carbon::parse($data['published_at'], config('app.timezone'))->startOfMinute(),
            $existing !== null => $existing->published_at,
            default => now()->startOfMinute(),
        };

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

    private function findNote(int $id): PatchNote
    {
        $note = PatchNote::query()->find($id);
        if ($note === null) {
            throw new ApiException(404, 'PATCH_NOTE_NOT_FOUND', 'ไม่พบรายการอัปเดตที่ต้องการ');
        }

        return $note;
    }

    private function requireManager(User $actor): void
    {
        if (! PatchNote::isManager($actor)) {
            throw new ApiException(403, 'FORBIDDEN', 'เฉพาะ Super admin เพิ่ม แก้ไข และลบรายการอัปเดตได้');
        }
    }

    /** @return array<string, mixed> */
    private function auditFields(PatchNote $note): array
    {
        return [
            'audience' => $note->audience,
            'type' => $note->type,
            'menu' => $note->menu,
            'title' => $note->title,
            'body' => $note->body,
            'published_at' => $note->published_at?->toIso8601String(),
        ];
    }

    /** @return array<string, mixed> */
    private function present(PatchNote $note): array
    {
        return [
            'id' => $note->id,
            'audience' => $note->audience,
            'type' => $note->type,
            'menu' => $note->menu,
            'title' => $note->title,
            'body' => $note->body,
            // แยกบรรทัดให้หน้าจอแสดงเป็นรายการข้อ (ตัดบรรทัดว่างและเครื่องหมายหัวข้อที่พิมพ์มา)
            'items' => collect(preg_split('/\R/u', $note->body))
                ->map(fn (string $line) => trim(preg_replace('/^\s*(?:[-*•]|\d+[.)])\s+/u', '', $line)))
                ->filter(fn (string $line) => $line !== '')->values()->all(),
            'published_at' => $note->published_at?->toIso8601String(),
            'is_scheduled' => $note->published_at !== null && $note->published_at->isFuture(),
            'is_read' => (bool) ($note->is_read ?? false),
            'is_seeded' => $note->slug !== null,
        ];
    }
}
