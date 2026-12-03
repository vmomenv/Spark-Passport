<?php

namespace SparkPass\Bridge\Http;

use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Psr\Log\LoggerInterface;

final class VerifyBridgeSignature implements MiddlewareInterface
{
    private BridgeRequestGuard $guard;
    private LoggerInterface $logger;

    public function __construct(BridgeRequestGuard $guard, LoggerInterface $logger)
    {
        $this->guard = $guard;
        $this->logger = $logger;
    }

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        // Route names are used because Flarum may strip the /api base path from
        // the request URI before extension middleware runs.
        $routeName = (string) $request->getAttribute('routeName');

        if (! str_starts_with($routeName, 'spark-pass.')) {
            return $handler->handle($request);
        }

        try {
            $this->guard->verify($request);
        } catch (BridgeAuthException $exception) {
            $this->logger->warning('Rejected Spark Pass bridge request', [
                'reason' => $exception->getMessage(),
                'path' => $request->getUri()->getPath(),
            ]);

            return new JsonResponse([
                'success' => false,
                'error' => [
                    'code' => 'unauthorized',
                    'message' => 'Invalid bridge request.',
                ],
            ], $exception->status());
        }

        return $handler->handle($request);
    }
}
