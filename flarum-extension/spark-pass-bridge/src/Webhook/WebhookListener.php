<?php

namespace SparkPass\Bridge\Webhook;

use Flarum\Suspend\Event\Suspended;
use Flarum\Suspend\Event\Unsuspended;
use Flarum\User\Event\Activated;
use Flarum\User\Event\AvatarChanged;
use Flarum\User\Event\Deleted;
use Flarum\User\Event\EmailChanged;
use Flarum\User\Event\Registered;
use Flarum\User\Event\Renamed;
use SparkPass\Bridge\Support\UserState;

final class WebhookListener
{
    public const USER_CREATED = 'user.created';
    public const USER_UPDATED = 'user.updated';
    public const USER_SUSPENDED = 'user.suspended';
    public const USER_UNSUSPENDED = 'user.unsuspended';
    public const USER_DELETED = 'user.deleted';

    private WebhookDispatcher $dispatcher;

    public function __construct(WebhookDispatcher $dispatcher)
    {
        $this->dispatcher = $dispatcher;
    }

    public function userCreated(Registered $event): void
    {
        $this->dispatcher->dispatch(self::USER_CREATED, $event->user);
    }

    public function userUpdated(Renamed|EmailChanged|AvatarChanged|Activated $event): void
    {
        $this->dispatcher->dispatch(self::USER_UPDATED, $event->user);
    }

    public function userSuspended(Suspended $event): void
    {
        $this->dispatcher->dispatch(self::USER_SUSPENDED, $event->user, UserState::SUSPENDED);
    }

    public function userUnsuspended(Unsuspended $event): void
    {
        $this->dispatcher->dispatch(self::USER_UNSUSPENDED, $event->user, UserState::ACTIVE);
    }

    public function userDeleted(Deleted $event): void
    {
        $this->dispatcher->dispatch(self::USER_DELETED, $event->user, UserState::DELETED);
    }
}
