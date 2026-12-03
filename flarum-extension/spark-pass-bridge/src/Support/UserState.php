<?php

namespace SparkPass\Bridge\Support;

use DateTimeInterface;

final class UserState
{
    public const ACTIVE = 'active';
    public const SUSPENDED = 'suspended';
    public const DELETED = 'deleted';

    /**
     * Flarum stores suspensions as a nullable `suspended_until` timestamp.
     * Only a future timestamp means the account is currently suspended.
     *
     * The value is mixed because the suspend extension is optional: when it is
     * disabled the attribute may be absent or an unparsed string.
     *
     * @param mixed $suspendedUntil
     */
    public static function status($suspendedUntil, ?DateTimeInterface $now = null): string
    {
        if ($suspendedUntil === null) {
            return self::ACTIVE;
        }

        if (! $suspendedUntil instanceof DateTimeInterface) {
            try {
                $suspendedUntil = new \DateTimeImmutable((string) $suspendedUntil);
            } catch (\Exception $exception) {
                return self::ACTIVE;
            }
        }

        $now = $now ?? new \DateTimeImmutable('now');

        return $suspendedUntil > $now ? self::SUSPENDED : self::ACTIVE;
    }
}
