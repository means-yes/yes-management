<?php

namespace App\Support\Attendance;

use Illuminate\Support\Facades\Cache;
use Throwable;

/**
 * เทียบ IP สาธารณะของพนักงานกับ wifi_ip ของจุด check in (22 ธ.ค. 2569)
 * wifi_ip เป็นได้ทั้ง IP (IPv4 / IPv6) และชื่อโดเมน (เช่น ชื่อ Dynamic DNS ของเน็ตบริษัทที่ IP เปลี่ยนได้)
 * ชื่อโดเมนจะถาม DNS ว่าตอนนี้ชี้ไป IP ใด (A และ AAAA) แล้วเทียบกับ IP ของพนักงาน
 *
 * จำคำตอบ DNS ไว้ตามชื่อโดเมน (ไม่ใช่ตามแถวจุด check in) ค่าที่แก้ในหน้าองค์กรจึงมีผลทันทีเหมือนเดิม
 * ถามไม่สำเร็จไม่จำนาน เพื่อไม่ให้ DNS ขัดข้องครู่เดียวทำให้ check in ไม่ได้นาน
 * เวลาที่จำเป็นค่าทางเทคนิค ไม่ใช่ค่ากติกาธุรกิจ จึงไม่เก็บในฐานข้อมูล
 */
class WifiAddressMatcher
{
    /** จำคำตอบที่ได้ IP (วินาที) ตามที่ผู้ใช้กำหนด 1–2 นาที */
    public const CACHE_SECONDS = 90;

    /** จำคำตอบที่ถามไม่สำเร็จ (วินาที) */
    public const FAILURE_CACHE_SECONDS = 15;

    public function matches(?string $wifiIp, ?string $clientIp): bool
    {
        if ($wifiIp === null || $wifiIp === '' || $clientIp === null || $clientIp === '') {
            return false;
        }

        $client = @inet_pton($clientIp);
        if ($client === false) {
            return false;
        }

        $candidates = filter_var($wifiIp, FILTER_VALIDATE_IP) !== false
            ? [$wifiIp]
            : $this->resolve($wifiIp);

        foreach ($candidates as $ip) {
            // เทียบแบบ binary เพื่อให้ IPv6 ที่เขียนต่างรูปแบบ (ย่อ / ไม่ย่อ) ยังตรงกัน
            if (@inet_pton($ip) === $client) {
                return true;
            }
        }

        return false;
    }

    /**
     * IP ทั้งหมดที่ชื่อโดเมนชี้อยู่ตอนนี้ (ใช้คำตอบที่จำไว้ถ้ายังไม่หมดเวลา)
     *
     * @return list<string>
     */
    public function resolve(string $host): array
    {
        $host = self::normalizeHost($host);
        $key = self::cacheKey($host);

        $cached = Cache::get($key);
        if (is_array($cached)) {
            return $cached;
        }

        $ips = $this->lookup($host);
        Cache::put($key, $ips, $ips === [] ? self::FAILURE_CACHE_SECONDS : self::CACHE_SECONDS);

        return $ips;
    }

    public static function cacheKey(string $host): string
    {
        return 'wifi_host_ips:'.self::normalizeHost($host);
    }

    public static function normalizeHost(string $host): string
    {
        return rtrim(strtolower(trim($host)), '.');
    }

    /**
     * รับเมื่อเป็น IP หรือชื่อโดเมนที่มีจุดอย่างน้อย 1 จุดและส่วนท้ายมีตัวอักษร
     * ค่าที่มีแต่ตัวเลขกับจุด (เช่น 999.1.1.1) ต้องเป็น IP ที่ถูกต้องเท่านั้น ไม่นับเป็นชื่อ
     * ใช้กฎเดียวกับหน้าจอ (frontend/src/api/organization.js isValidIpOrHost)
     */
    public static function isValidAddress(string $value): bool
    {
        if (filter_var($value, FILTER_VALIDATE_IP) !== false) {
            return true;
        }

        $host = self::normalizeHost($value);
        if (strlen($host) > 253 || ! str_contains($host, '.')) {
            return false;
        }

        $labels = explode('.', $host);
        foreach ($labels as $label) {
            if (! preg_match('/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/', $label)) {
                return false;
            }
        }

        return (bool) preg_match('/[a-z]/', end($labels));
    }

    /**
     * ถาม DNS จริง · error หรือ warning ใด ๆ (ไม่พบชื่อ หมดเวลา) ถือว่าไม่ได้ IP
     * เพื่อให้พนักงานได้ OUTSIDE_NETWORK แทน error 500
     *
     * @return list<string>
     */
    protected function lookup(string $host): array
    {
        try {
            $records = @dns_get_record($host, DNS_A | DNS_AAAA);
        } catch (Throwable) {
            $records = false;
        }

        $ips = [];
        foreach (is_array($records) ? $records : [] as $record) {
            $ip = $record['ip'] ?? $record['ipv6'] ?? null;
            if (is_string($ip) && filter_var($ip, FILTER_VALIDATE_IP) !== false) {
                $ips[] = $ip;
            }
        }

        if ($ips === []) {
            try {
                $ips = @gethostbynamel($host) ?: [];
            } catch (Throwable) {
                $ips = [];
            }
        }

        return array_values(array_unique($ips));
    }
}
