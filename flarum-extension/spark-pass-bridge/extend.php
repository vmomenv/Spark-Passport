<?php

use Flarum\Extend;
use Flarum\Http\Middleware\CheckCsrfToken;
use Flarum\Suspend\Event\Suspended;
use Flarum\Suspend\Event\Unsuspended;
use Flarum\User\Event\Activated;
use Flarum\User\Event\AvatarChanged;
use Flarum\User\Event\Deleted;
use Flarum\User\Event\EmailChanged;
use Flarum\User\Event\Registered;
use Flarum\User\Event\Renamed;
use SparkPass\Bridge\Controller\AuthenticateController;
use SparkPass\Bridge\Controller\ShowUserController;
use SparkPass\Bridge\Controller\ShowUserStatusController;
use SparkPass\Bridge\Http\VerifyBridgeSignature;
use SparkPass\Bridge\Webhook\WebhookListener;

return [
    (new Extend\Routes('api'))
        ->post('/spark-pass/authenticate', 'spark-pass.authenticate', AuthenticateController::class)
        ->get('/spark-pass/users/{id}', 'spark-pass.users.show', ShowUserController::class)
        ->get('/spark-pass/users/{id}/status', 'spark-pass.users.status', ShowUserStatusController::class),

    (new Extend\Csrf())
        ->exemptRoute('spark-pass.authenticate')
        ->exemptRoute('spark-pass.users.show')
        ->exemptRoute('spark-pass.users.status'),

    (new Extend\Middleware('api'))
        ->insertBefore(CheckCsrfToken::class, VerifyBridgeSignature::class),

    (new Extend\Event())
        ->listen(Registered::class, [WebhookListener::class, 'userCreated'])
        ->listen(Renamed::class, [WebhookListener::class, 'userUpdated'])
        ->listen(EmailChanged::class, [WebhookListener::class, 'userUpdated'])
        ->listen(AvatarChanged::class, [WebhookListener::class, 'userUpdated'])
        ->listen(Activated::class, [WebhookListener::class, 'userUpdated'])
        ->listen(Suspended::class, [WebhookListener::class, 'userSuspended'])
        ->listen(Unsuspended::class, [WebhookListener::class, 'userUnsuspended'])
        ->listen(Deleted::class, [WebhookListener::class, 'userDeleted']),
];
