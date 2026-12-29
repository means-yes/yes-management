<?php

namespace App\Support\Reports;

use App\Models\SystemSetting;

/**
 * กฎคำนวณคะแนน Performance รายเดือน (Feature 13 · ผู้ใช้กำหนด 28 ธ.ค. 2569 · test-plan MR1–MR4, MR17)
 * ไม่มีค่ากติกาในคลาสนี้ น้ำหนักและเกณฑ์ระดับอ่านจาก SYSTEM_SETTING ทุกครั้ง
 */
class PerformanceScore
{
    public const EXCELLENT = 'excellent';

    public const GOOD = 'good';

    public const WATCH = 'watch';

    /** @return array{weights: array{on_time: int, presence: int, punch: int}, levels: array{excellent: float, good: float}}|null null = บริษัทยังตั้งค่าไม่ครบ */
    public static function rules(?SystemSetting $setting): ?array
    {
        foreach (SystemSetting::PERFORMANCE_FIELDS as $field) {
            if ($setting?->{$field} === null) {
                return null;
            }
        }

        return [
            'weights' => [
                'on_time' => $setting->performance_weight_on_time,
                'presence' => $setting->performance_weight_presence,
                'punch' => $setting->performance_weight_punch,
            ],
            'levels' => ['excellent' => $setting->performance_level_excellent, 'good' => $setting->performance_level_good],
        ];
    }

    /**
     * ตรงเวลา = วันที่มาตรงเวลา ÷ วันที่มาทำงาน · มาทำงานครบ = หักขาดงาน 1 และขาดครึ่งเช้า 0.5 จากวันที่ต้องทำงาน
     * ลงเวลาครบ = หักวันที่ลงเวลาเพียงขาเดียว · วันลาไม่อยู่ในวันที่ต้องทำงาน จึงไม่ถูกหักคะแนน
     * ตัวอย่าง น้ำหนัก 50/30/20 ทำงาน 20 วัน สาย 3 ขาด 1: 16/19×50 + 19/20×30 + 20 = 90.6
     *
     * @param  float  $judged  วันที่ต้องทำงาน (ไม่รวมวันลา)
     * @param  array{on_time: int, presence: int, punch: int}  $weights
     * @return array{score: float, points: array{on_time: float, presence: float, punch: float}}|null null = ไม่มีวันที่ต้องทำงาน
     */
    public static function compute(float $judged, int $came, int $late, int $half, int $absent, int $missing, array $weights): ?array
    {
        if ($judged <= 0) {
            return null;
        }
        $ratio = fn (float $value) => max(0.0, min(1.0, $value));
        $points = $came === 0
            ? ['on_time' => 0.0, 'presence' => 0.0, 'punch' => 0.0]
            : [
                'on_time' => $ratio(($came - $late - $half) / $came) * $weights['on_time'],
                'presence' => $ratio(1 - ($absent + $half / 2) / $judged) * $weights['presence'],
                'punch' => $ratio(1 - $missing / $came) * $weights['punch'],
            ];

        return ['score' => round(array_sum($points), 1), 'points' => array_map(fn (float $p) => round($p, 1), $points)];
    }

    /** @param  array{excellent: float, good: float}  $levels */
    public static function level(float $score, array $levels): string
    {
        return match (true) {
            $score >= $levels['excellent'] => self::EXCELLENT,
            $score >= $levels['good'] => self::GOOD,
            default => self::WATCH,
        };
    }

    /**
     * คะแนนเฉลี่ยของกลุ่ม ไม่นับคนที่ไม่มีคะแนน
     *
     * @param  iterable<float|null>  $scores
     */
    public static function average(iterable $scores): ?float
    {
        $scores = collect($scores)->filter(fn (?float $s) => $s !== null);

        return $scores->isEmpty() ? null : round($scores->avg(), 1);
    }
}
