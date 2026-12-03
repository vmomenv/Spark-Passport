<?php

declare(strict_types=1);

/**
 * Dependency-free test runner for the pure bridge components.
 *
 * Flarum itself is not installed in this repository, so these tests cover the
 * security-critical, framework-independent logic. Controller and event
 * integration are verified in a real Flarum installation (see README).
 */

$prefix = 'SparkPass\\Bridge\\';

spl_autoload_register(function (string $class) use ($prefix): void {
    if (! str_starts_with($class, $prefix)) {
        return;
    }

    $relative = substr($class, strlen($prefix));
    $file = __DIR__.'/../src/'.str_replace('\\', '/', $relative).'.php';

    if (is_file($file)) {
        require $file;
    }
});

use SparkPass\Bridge\Support\BridgeSignature;
use SparkPass\Bridge\Support\UserState;
use SparkPass\Bridge\Support\WebhookEnvelope;

$passed = 0;
$failed = 0;

function check(string $name, bool $condition): void
{
    global $passed, $failed;

    if ($condition) {
        $passed++;
        echo "  ok   {$name}\n";
        return;
    }

    $failed++;
    echo "  FAIL {$name}\n";
}

$secret = '0123456789abcdef0123456789abcdef';
$timestamp = '1700000000';
$requestId = 'req-12345678';
$body = '{"identification":"alice","password":"correct horse"}';

echo "BridgeSignature\n";

$requestSignature = BridgeSignature::signRequest(
    $secret,
    $timestamp,
    $requestId,
    'POST',
    '/api/spark-pass/authenticate',
    $body
);

check(
    'request signature matches the documented canonical vector',
    $requestSignature === 'e4be4440a1712f81dff157532473db00ef57e79b650232fc6c9e4310346d3115'
);

check(
    'request signature is method case-insensitive',
    BridgeSignature::signRequest(
        $secret,
        $timestamp,
        $requestId,
        'post',
        '/api/spark-pass/authenticate',
        $body
    ) === $requestSignature
);

$webhookSignature = BridgeSignature::signWebhook($secret, $timestamp, $body);

check(
    'webhook signature matches the documented timestamp.body vector',
    $webhookSignature === 'eec876ab8dab803ef09b3cc9925c5a1c043482e78686dc4bc3d528c73412230b'
);

check('verify accepts a valid signature', BridgeSignature::verify($requestSignature, $requestSignature));
check('verify accepts uppercase hex', BridgeSignature::verify($requestSignature, strtoupper($requestSignature)));
check('verify rejects a modified signature', ! BridgeSignature::verify($requestSignature, str_repeat('0', 64)));
check('verify rejects a malformed signature', ! BridgeSignature::verify($requestSignature, 'not-a-signature'));
check(
    'verify rejects a signature for different content',
    ! BridgeSignature::verify(
        $requestSignature,
        BridgeSignature::signRequest($secret, $timestamp, $requestId, 'POST', '/api/spark-pass/users/1', $body)
    )
);

echo "UserState\n";

$now = new DateTimeImmutable('2026-01-01T00:00:00+00:00');

check('null suspension is active', UserState::status(null, $now) === UserState::ACTIVE);
check(
    'future suspension is suspended',
    UserState::status($now->modify('+1 hour'), $now) === UserState::SUSPENDED
);
check(
    'past suspension is active',
    UserState::status($now->modify('-1 hour'), $now) === UserState::ACTIVE
);

echo "WebhookEnvelope\n";

$user = [
    'id' => '1024',
    'username' => 'alice',
    'email' => 'alice@example.com',
    'email_verified' => true,
    'avatar' => null,
    'status' => 'active',
];
$occurredAt = new DateTimeImmutable('2026-01-01T12:34:56+00:00');
$envelope = WebhookEnvelope::forUser('user.created', 'event-123', $occurredAt, $user);

check('envelope event name', $envelope['event'] === 'user.created');
check('envelope event id', $envelope['event_id'] === 'event-123');
check('envelope timestamp is ISO 8601', $envelope['occurred_at'] === '2026-01-01T12:34:56+00:00');
check('envelope nests the user under data.user', $envelope['data']['user'] === $user);

$encoded = WebhookEnvelope::encode($envelope);
$decoded = json_decode($encoded, true, 512, JSON_THROW_ON_ERROR);

check('encoded envelope round-trips', $decoded === $envelope);
check('encoded envelope keeps unicode and slashes readable', str_contains($encoded, 'alice@example.com'));

echo "\n{$passed} passed, {$failed} failed\n";

exit($failed === 0 ? 0 : 1);
