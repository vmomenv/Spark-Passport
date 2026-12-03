<?php

namespace SparkPass\Bridge\Controller;

use Flarum\User\UserRepository;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use SparkPass\Bridge\Support\UserState;

final class ShowUserStatusController implements RequestHandlerInterface
{
    private UserRepository $users;

    public function __construct(UserRepository $users)
    {
        $this->users = $users;
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $id = (string) ($request->getQueryParams()['id'] ?? '');

        if (! ctype_digit($id)) {
            return $this->notFound();
        }

        $user = $this->users->query()->find((int) $id);

        if (! $user) {
            return $this->notFound();
        }

        return new JsonResponse([
            'success' => true,
            'user' => [
                'id' => (string) $user->id,
                'status' => UserState::status($user->suspended_until),
            ],
        ]);
    }

    private function notFound(): JsonResponse
    {
        return new JsonResponse([
            'success' => false,
            'error' => [
                'code' => 'user_not_found',
                'message' => 'User not found.',
            ],
        ], 404);
    }
}
