<?php

namespace SparkPass\Bridge\Controller;

use Flarum\User\UserRepository;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use SparkPass\Bridge\Support\UserPresenter;
use SparkPass\Bridge\Support\UserState;

final class AuthenticateController implements RequestHandlerInterface
{
    private UserRepository $users;

    public function __construct(UserRepository $users)
    {
        $this->users = $users;
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $body = $request->getParsedBody() ?? [];
        $identification = is_array($body) && isset($body['identification']) && is_string($body['identification'])
            ? trim($body['identification'])
            : '';
        $password = is_array($body) && isset($body['password']) && is_string($body['password'])
            ? $body['password']
            : '';

        if ($identification === '' || $password === '') {
            return $this->invalidCredentials();
        }

        $user = $this->users->findByIdentification($identification);

        // Deliberately identical response for unknown accounts and bad passwords.
        if (! $user || ! $user->checkPassword($password)) {
            return $this->invalidCredentials();
        }

        if (UserState::status($user->suspended_until) === UserState::SUSPENDED) {
            return new JsonResponse([
                'success' => false,
                'error' => [
                    'code' => 'account_suspended',
                    'message' => 'This account is suspended.',
                ],
            ], 403);
        }

        return new JsonResponse([
            'success' => true,
            'user' => UserPresenter::toArray($user),
        ]);
    }

    private function invalidCredentials(): JsonResponse
    {
        return new JsonResponse([
            'success' => false,
            'error' => [
                'code' => 'invalid_credentials',
                'message' => 'Invalid username/email or password.',
            ],
        ], 401);
    }
}
