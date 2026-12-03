<?php

namespace SparkPass\Bridge\Support;

use DateTimeInterface;

final class WebhookEnvelope
{
    /**
     * @param array<string, mixed> $user
     * @return array<string, mixed>
     */
    public static function forUser(
        string $event,
        string $eventId,
        DateTimeInterface $occurredAt,
        array $user
    ): array {
        return [
            'event' => $event,
            'event_id' => $eventId,
            'occurred_at' => $occurredAt->format(DATE_ATOM),
            'data' => [
                'user' => $user,
            ],
        ];
    }

    /**
     * @param array<string, mixed> $payload
     */
    public static function encode(array $payload): string
    {
        return json_encode(
            $payload,
            JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE
        );
    }
}
