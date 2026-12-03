import { createHash } from "node:crypto";

import type { Redis } from "ioredis";

export interface LoginRateLimitOptions {
  ipLimit: number;
  accountLimit: number;
  windowSeconds: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

export const DEFAULT_LOGIN_RATE_LIMIT: LoginRateLimitOptions = {
  ipLimit: 20,
  accountLimit: 10,
  windowSeconds: 15 * 60,
};

function keyHash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export class LoginRateLimiter {
  private readonly options: LoginRateLimitOptions;

  constructor(
    private readonly redis: Redis,
    options: Partial<LoginRateLimitOptions> = {},
  ) {
    this.options = { ...DEFAULT_LOGIN_RATE_LIMIT, ...options };
  }

  async check(ip: string, identification: string): Promise<RateLimitDecision> {
    const ipKey = this.ipKey(ip);
    const accountKey = this.accountKey(identification);
    const [ipCount, accountCount] = await this.redis.mget(ipKey, accountKey);

    const blockedByIp = Number(ipCount ?? 0) >= this.options.ipLimit;
    const blockedByAccount = Number(accountCount ?? 0) >= this.options.accountLimit;

    if (!blockedByIp && !blockedByAccount) {
      return { allowed: true, retryAfterSeconds: 0 };
    }

    const ipTtl = await this.redis.ttl(ipKey);
    const accountTtl = await this.redis.ttl(accountKey);
    const ttl = Math.max(ipTtl, accountTtl, 1);

    return { allowed: false, retryAfterSeconds: ttl };
  }

  async recordFailure(ip: string, identification: string): Promise<void> {
    const ipKey = this.ipKey(ip);
    const accountKey = this.accountKey(identification);

    await this.redis
      .multi()
      .incr(ipKey)
      .expire(ipKey, this.options.windowSeconds)
      .incr(accountKey)
      .expire(accountKey, this.options.windowSeconds)
      .exec();
  }

  async resetAccount(identification: string): Promise<void> {
    await this.redis.del(this.accountKey(identification));
  }

  private ipKey(ip: string): string {
    return `spark-pass:login:ip:${keyHash(ip)}`;
  }

  private accountKey(identification: string): string {
    return `spark-pass:login:account:${keyHash(identification.trim().toLowerCase())}`;
  }
}
