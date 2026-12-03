<?php

namespace SparkPass\Bridge\Webhook;

use DateTimeImmutable;
use DateTimeZone;
use Flarum\Foundation\Config;
use Flarum\User\User;
use GuzzleHttp\Client;
use GuzzleHttp\Exception\GuzzleException;
use Psr\Log\LoggerInterface;
use SparkPass\Bridge\Support\BridgeSignature;
use SparkPass\Bridge\Support\UserPresenter;
use SparkPass\Bridge\Support\WebhookEnvelope;

final class WebhookDispatcher
{
    private const MAX_ATTEMPTS = 3;
    private const MIN_SECRET_LENGTH = 32;

    private Config $config;
    private LoggerInterface $logger;

    public function __construct(Config $config, LoggerInterface $logger)
    {
        $this->config = $config;
        $this->logger = $logger;
    }

    public function dispatch(string $event, User $user, ?string $statusOverride = null): void
    {
        $url = $this->config['spark-pass.webhook_url'];
        $secret = $this->config['spark-pass.webhook_secret'];

        if (! is_string($url) || $url === '' || ! is_string($secret) || strlen($secret) < self::MIN_SECRET_LENGTH) {
            $this->logger->warning('Spark Pass webhook is not configured; skipping delivery', [
                'event' => $event,
                'user_id' => $user->id,
            ]);

            return;
        }

        $timestamp = (string) time();
        $eventId = bin2hex(random_bytes(16));

        try {
            $body = WebhookEnvelope::encode(WebhookEnvelope::forUser(
                $event,
                $eventId,
                new DateTimeImmutable('now', new DateTimeZone('UTC')),
                UserPresenter::toArray($user, $statusOverride)
            ));
        } catch (\JsonException $exception) {
            $this->logger->error('Could not encode Spark Pass webhook payload', [
                'event' => $event,
                'user_id' => $user->id,
            ]);

            return;
        }

        $signature = BridgeSignature::signWebhook($secret, $timestamp, $body);
        $headers = [
            'Content-Type' => 'application/json',
            'Accept' => 'application/json',
            'X-Spark-Pass-Event' => $event,
            'X-Spark-Pass-Timestamp' => $timestamp,
            'X-Spark-Pass-Request-Id' => $eventId,
            'X-Spark-Pass-Signature' => $signature,
        ];

        $client = new Client([
            'timeout' => 5,
            'connect_timeout' => 3,
        ]);

        for ($attempt = 1; $attempt <= self::MAX_ATTEMPTS; $attempt++) {
            try {
                $response = $client->post($url, [
                    'headers' => $headers,
                    'body' => $body,
                    'http_errors' => false,
                ]);

                $status = $response->getStatusCode();

                if ($status >= 200 && $status < 300) {
                    return;
                }

                $this->logger->warning('Spark Pass webhook rejected', [
                    'event' => $event,
                    'event_id' => $eventId,
                    'user_id' => $user->id,
                    'status' => $status,
                    'attempt' => $attempt,
                ]);
            } catch (GuzzleException $exception) {
                $this->logger->warning('Spark Pass webhook delivery failed', [
                    'event' => $event,
                    'event_id' => $eventId,
                    'user_id' => $user->id,
                    'attempt' => $attempt,
                    'error' => $exception->getMessage(),
                ]);
            }

            if ($attempt < self::MAX_ATTEMPTS) {
                usleep(200_000 * $attempt);
            }
        }

        $this->logger->error('Spark Pass webhook could not be delivered', [
            'event' => $event,
            'event_id' => $eventId,
            'user_id' => $user->id,
        ]);
    }
}
