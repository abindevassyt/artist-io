import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

@Injectable()
export class RedisLockService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisLockService.name);
  private redisClient: Redis | null = null;
  private redisAvailable = false;
  private readonly fallbackLocks = new Map<string, { token: string; expiresAtMs: number }>();

  constructor(@Inject(ConfigService) private readonly configService: ConfigService) {}

  async onModuleInit(): Promise<void> {
    const redisUrl = this.configService.get<string>('REDIS_URL');
    const host = this.configService.get<string>('REDIS_HOST');
    const port = Number(this.configService.get<string>('REDIS_PORT') ?? 6379);
    const password = this.configService.get<string>('REDIS_PASSWORD');

    if (!redisUrl && !host) {
      this.logger.log('Redis not configured; using in-process atomic lock store.');
      return;
    }

    try {
      const client = redisUrl
        ? new Redis(redisUrl, {
            lazyConnect: true,
            maxRetriesPerRequest: 1,
            connectTimeout: 800,
            retryStrategy: () => null,
          })
        : new Redis({
            host: host ?? 'localhost',
            port,
            password: password && !password.startsWith('change_me_') ? password : undefined,
            lazyConnect: true,
            maxRetriesPerRequest: 1,
            connectTimeout: 800,
            retryStrategy: () => null,
          });

      client.on('error', () => {
        this.redisAvailable = false;
      });

      await client.connect();
      await client.ping();
      this.redisClient = client;
      this.redisAvailable = true;
      this.logger.log('Connected to Redis for atomic locks & real-time state.');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Redis unavailable (${message}); using in-process atomic lock store.`);
      this.redisAvailable = false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redisClient) {
      await this.redisClient.quit().catch(() => undefined);
      this.redisClient = null;
      this.redisAvailable = false;
    }
  }

  isRedisConnected(): boolean {
    return this.redisAvailable && this.redisClient !== null;
  }

  async acquireLock(key: string, ttlSeconds: number, ownerToken?: string): Promise<string | null> {
    const token = ownerToken ?? randomUUID();

    if (this.redisAvailable && this.redisClient) {
      try {
        const result = await this.redisClient.set(key, token, 'EX', ttlSeconds, 'NX');
        return result === 'OK' ? token : null;
      } catch {
        this.redisAvailable = false;
      }
    }

    const now = Date.now();
    const existing = this.fallbackLocks.get(key);
    if (existing && existing.expiresAtMs > now) {
      return null;
    }

    this.fallbackLocks.set(key, {
      token,
      expiresAtMs: now + ttlSeconds * 1000,
    });
    return token;
  }

  async releaseLock(key: string, token: string): Promise<boolean> {
    if (this.redisAvailable && this.redisClient) {
      try {
        const deleted = await this.redisClient.eval(RELEASE_LOCK_LUA, 1, key, token);
        return Number(deleted) === 1;
      } catch {
        this.redisAvailable = false;
      }
    }

    const existing = this.fallbackLocks.get(key);
    if (!existing || existing.token !== token) {
      return false;
    }
    this.fallbackLocks.delete(key);
    return true;
  }

  async forceReleaseLock(key: string): Promise<void> {
    if (this.redisAvailable && this.redisClient) {
      try {
        await this.redisClient.del(key);
      } catch {
        this.redisAvailable = false;
      }
    }
    this.fallbackLocks.delete(key);
  }

  async getLockToken(key: string): Promise<string | null> {
    if (this.redisAvailable && this.redisClient) {
      try {
        return await this.redisClient.get(key);
      } catch {
        this.redisAvailable = false;
      }
    }

    const existing = this.fallbackLocks.get(key);
    if (!existing) return null;
    if (existing.expiresAtMs <= Date.now()) {
      this.fallbackLocks.delete(key);
      return null;
    }
    return existing.token;
  }
}
