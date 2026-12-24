<?php

namespace App\Support\Notifications;

use App\Models\NotificationChannel;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * เรียก Slack Web API ด้วย Bot token ของบริษัท (ADR-0008)
 * scope ที่ต้องมี: chat:write, users:read, users:read.email · bot ต้องอยู่ในช่องที่ส่ง
 */
class SlackClient
{
    private const BASE = 'https://slack.com/api';

    /** @param  string|null  $email  อีเมลผู้รับเมื่อปลายทางเป็นรายบุคคล */
    public static function send(NotificationChannel $config, ?string $email, string $text): void
    {
        $token = (string) $config->access_token;
        $to = $config->target === NotificationChannel::INDIVIDUAL
            ? self::userIdOf($token, (string) $email)
            : (string) $config->destination_id;

        self::call($token, fn (PendingRequest $http) => $http->post(self::BASE.'/chat.postMessage', [
            'channel' => $to, 'text' => $text, 'unfurl_links' => false,
        ]));
    }

    private static function userIdOf(string $token, string $email): string
    {
        $body = self::call($token, fn (PendingRequest $http) => $http->get(self::BASE.'/users.lookupByEmail', ['email' => $email]));

        return (string) ($body['user']['id'] ?? throw new SlackException('users_not_found'));
    }

    /**
     * Slack ตอบ ok = false แม้สถานะ HTTP เป็น 200 จึงต้องตรวจทั้งสองอย่าง
     *
     * @param  callable(PendingRequest): Response  $request
     * @return array<string, mixed>
     */
    private static function call(string $token, callable $request): array
    {
        try {
            $response = $request(Http::withToken($token)->acceptJson()->timeout(10)->connectTimeout(5));
        } catch (ConnectionException) {
            // ไม่ส่งต่อข้อความเดิม เพราะ URL มีอีเมลผู้รับ
            throw new SlackException('connection_failed');
        }

        if ($response->status() === 429) {
            throw new SlackException('ratelimited');
        }
        if ($response->serverError()) {
            throw new SlackException('service_unavailable');
        }
        $body = $response->json();
        if (! is_array($body) || ($body['ok'] ?? false) !== true) {
            $error = is_array($body) && is_string($body['error'] ?? null) ? $body['error'] : 'unknown_error';
            throw new SlackException(preg_replace('/[^a-z0-9_]/', '', $error) ?: 'unknown_error');
        }

        return $body;
    }
}
