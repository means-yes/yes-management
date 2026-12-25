<?php

namespace App\Support;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Validator;

/**
 * อ่านและตรวจไฟล์แนบของคำขอจาก multipart (25 ธ.ค. 2569 · test-plan MF1–MF7)
 * รับได้ 2 แบบ: หลายไฟล์ที่ช่องแบบรายการ (evidences[], medical_certs[]) หรือไฟล์เดียวที่ช่องเดิม (evidence, medical_cert)
 * ข้อผิดพลาดของทุกไฟล์รายงานที่ชื่อช่องเดิม เพราะฟอร์มแสดงข้อความที่ช่องนั้น
 */
class AttachmentInput
{
    public const MAX_FILES = 5;

    /**
     * ตรวจทั้งคำขอ คืนค่าที่ผ่านการตรวจ โดยช่อง $field เป็นรายการไฟล์เสมอ (ไม่แนบ = [])
     *
     * @param  array<string, mixed>  $rules  กติกาของช่องอื่น
     * @param  array<string, string>  $messages
     * @param  list<string>  $fileRules  กติกาของไฟล์แต่ละไฟล์
     * @return array<string, mixed>
     */
    public static function validate(Request $request, string $field, array $fileRules, bool $required, array $rules, array $messages): array
    {
        $input = $request->all();
        $input[$field] = self::collect($input, $field) ?: null;

        // ข้อความรวมของช่องไฟล์ (เช่น evidence.*) ใช้ตอนตรวจทีละไฟล์เท่านั้น มิฉะนั้นจะทับข้อความที่ rule() ส่งกลับมา
        $data = Validator::make($input, $rules + [
            $field => [$required ? 'required' : 'nullable', self::rule($fileRules, $messages)],
        ], array_diff_key($messages, [$field.'.*' => true]))->validate();
        $data[$field] ??= [];

        return $data;
    }

    /**
     * มีช่องแบบรายการให้ใช้ช่องนั้นช่องเดียว เพราะหน้าจอรุ่นก่อนส่งไฟล์แรกซ้ำที่ช่องเดิมด้วย
     *
     * @param  array<string, mixed>  $input
     * @return list<mixed>
     */
    private static function collect(array $input, string $field): array
    {
        $list = array_filter(Arr::wrap($input[$field.'s'] ?? null), fn ($file) => $file !== null);

        return array_values($list !== [] ? $list : Arr::wrap($input[$field] ?? null));
    }

    /** ตรวจจำนวน แล้วตรวจทีละไฟล์ด้วยกติกาและข้อความเดิม · หลายไฟล์ให้บอกชื่อไฟล์ที่ผิด */
    private static function rule(array $fileRules, array $messages): Closure
    {
        return function (string $attribute, mixed $files, Closure $fail) use ($fileRules, $messages) {
            if (count($files) > self::MAX_FILES) {
                $fail('แนบไฟล์ได้ไม่เกิน '.self::MAX_FILES.' ไฟล์ต่อคำขอ');

                return;
            }
            foreach ($files as $file) {
                $check = Validator::make([$attribute => $file], [$attribute => ['required', ...$fileRules]], $messages);
                if ($check->fails()) {
                    $name = count($files) > 1 && $file instanceof UploadedFile ? $file->getClientOriginalName().': ' : '';
                    $fail($name.$check->errors()->first($attribute));
                }
            }
        };
    }
}
