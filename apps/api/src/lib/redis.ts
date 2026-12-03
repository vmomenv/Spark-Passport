import { Redis } from "ioredis";

export type RedisClient = Redis;

/**
 * Creates a Redis client without connecting. Callers decide when to connect so
 * tests and short-lived commands do not open idle sockets.
 */
export function createRedisClient(url: string): RedisClient {
  return new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 2,
    enableOfflineQueue: false,
  });
}
