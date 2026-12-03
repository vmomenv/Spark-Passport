<?php

namespace SparkPass\Bridge\Http;

use Flarum\Foundation\Config;
use Illuminate\Contracts\Cache\Repository as CacheRepository;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Message\UriInterface;
use SparkPass\Bridge\Support\BridgeSignature;

final class BridgeRequestGuard
{
    private const MAX_CLOCK_SKEW_SECONDS = 300;
    private const REPLAY_TTL_SECONDS = 600;
    private const MIN_SECRET_LENGTH = 32;

    private Config $config;
    private CacheRepository $cache;

    public function __construct(Config $config, CacheRepository $cache)
    {
        $this->config = $config;
        $this->cache = $cache;
    }

    public function verify(ServerRequestInterface $request): void
    {
        $secret = $this->config['spark-pass.bridge_secret'];

        if (! is_string($secret) || strlen($secret) < self::MIN_SECRET_LENGTH) {
            throw new BridgeAuthException('bridge_secret is missing or too short', 503);
        }

        $timestamp = $request->getHeaderLine('X-Spark-Pass-Timestamp');
        $requestId = $request->getHeaderLine('X-Spark-Pass-Request-Id');
        $signature = $request->getHeaderLine('X-Spark-Pass-Signature');

        if (! preg_match('/^\d{10}$/', $timestamp)) {
            throw new BridgeAuthException('invalid timestamp');
        }

        if (abs(time() - (int) $timestamp) > self::MAX_CLOCK_SKEW_SECONDS) {
            throw new BridgeAuthException('stale timestamp');
        }

        if (! preg_match('/^[A-Za-z0-9._-]{8,128}$/', $requestId)) {
            throw new BridgeAuthException('invalid request id');
        }

        $expected = BridgeSignature::signRequest(
            $secret,
            $timestamp,
            $requestId,
            $request->getMethod(),
            $this->requestPath($request),
            $this->rawBody($request)
        );

        if (! BridgeSignature::verify($expected, $signature)) {
            throw new BridgeAuthException('invalid signature');
        }

        $replayKey = 'spark-pass:bridge-request:'.hash('sha256', $requestId);

        if (! $this->cache->add($replayKey, time(), self::REPLAY_TTL_SECONDS)) {
            throw new BridgeAuthException('replayed request');
        }
    }

    private function requestPath(ServerRequestInterface $request): string
    {
        $originalUri = $request->getAttribute('originalUri');

        return $originalUri instanceof UriInterface
            ? $originalUri->getPath()
            : $request->getUri()->getPath();
    }

    private function rawBody(ServerRequestInterface $request): string
    {
        $stream = $request->getBody();

        if ($stream->isSeekable()) {
            $stream->rewind();
        }

        $body = $stream->getContents();

        if ($stream->isSeekable()) {
            $stream->rewind();
        }

        return $body;
    }
}
