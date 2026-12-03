<?php

namespace SparkPass\Bridge\Support;

/**
 * HMAC-SHA256 helpers shared by the bridge API verifier and the webhook sender.
 *
 * The canonical string formats are documented in docs/flarum-bridge-research.md
 * and must stay in sync with the Spark Pass API verifier.
 */
final class BridgeSignature
{
    public static function requestCanonicalString(
        string $timestamp,
        string $requestId,
        string $method,
        string $path,
        string $body
    ): string {
        return implode("\n", [
            $timestamp,
            $requestId,
            strtoupper($method),
            $path,
            hash('sha256', $body),
        ]);
    }

    public static function signRequest(
        string $secret,
        string $timestamp,
        string $requestId,
        string $method,
        string $path,
        string $body
    ): string {
        return hash_hmac(
            'sha256',
            self::requestCanonicalString($timestamp, $requestId, $method, $path, $body),
            $secret
        );
    }

    public static function signWebhook(string $secret, string $timestamp, string $body): string
    {
        return hash_hmac('sha256', $timestamp.'.'.$body, $secret);
    }

    public static function verify(string $expected, string $provided): bool
    {
        $provided = strtolower(trim($provided));

        if (strlen($provided) !== 64 || ! ctype_xdigit($provided)) {
            return false;
        }

        return hash_equals($expected, $provided);
    }
}
