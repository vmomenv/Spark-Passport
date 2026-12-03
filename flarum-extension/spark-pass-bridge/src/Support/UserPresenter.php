<?php

namespace SparkPass\Bridge\Support;

use Flarum\User\User;

final class UserPresenter
{
    /**
     * @return array<string, mixed>
     */
    public static function toArray(User $user, ?string $statusOverride = null): array
    {
        return [
            'id' => (string) $user->id,
            'username' => (string) $user->username,
            'email' => (string) $user->email,
            'email_verified' => (bool) $user->is_email_confirmed,
            'avatar' => $user->avatar_url ?: null,
            'status' => $statusOverride ?? UserState::status($user->suspended_until),
        ];
    }
}
