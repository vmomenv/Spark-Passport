<?php

namespace SparkPass\Bridge\Http;

use RuntimeException;

final class BridgeAuthException extends RuntimeException
{
    private int $status;

    public function __construct(string $reason, int $status = 401)
    {
        parent::__construct($reason);
        $this->status = $status;
    }

    public function status(): int
    {
        return $this->status;
    }
}
