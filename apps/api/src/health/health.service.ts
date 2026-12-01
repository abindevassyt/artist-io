import * as net from 'node:net';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DependencyCheckResult, HealthCheckResponse } from '@art-gallery/shared';

@Injectable()
export class HealthService {
  constructor(@Inject(ConfigService) private readonly configService: ConfigService) {}

  async check(): Promise<HealthCheckResponse> {
    const [postgres, redis, meilisearch] = await Promise.all([
      this.checkPostgres(),
      this.checkRedis(),
      this.checkMeilisearch(),
    ]);

    const allUp = postgres.status === 'up' && redis.status === 'up' && meilisearch.status === 'up';

    return {
      status: allUp ? 'ok' : 'degraded',
      service: 'art-gallery-api',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      environment: this.configService.get<string>('NODE_ENV') ?? 'development',
      dependencies: {
        postgres,
        redis,
        meilisearch,
      },
    };
  }

  private async checkPostgres(): Promise<DependencyCheckResult> {
    const databaseUrl = this.configService.get<string>('DATABASE_URL');
    let host = this.configService.get<string>('POSTGRES_HOST') ?? 'localhost';
    let port = Number(this.configService.get<string>('POSTGRES_PORT') ?? 5432);

    if (databaseUrl) {
      try {
        const parsed = new URL(databaseUrl);
        host = parsed.hostname || host;
        port = parsed.port ? Number(parsed.port) : port;
      } catch {
        return { status: 'down', latencyMs: null, detail: 'Invalid DATABASE_URL' };
      }
    }

    return this.checkTcpPort(host, port);
  }

  private async checkRedis(): Promise<DependencyCheckResult> {
    const redisUrl = this.configService.get<string>('REDIS_URL');
    let host = this.configService.get<string>('REDIS_HOST') ?? 'localhost';
    let port = Number(this.configService.get<string>('REDIS_PORT') ?? 6379);

    if (redisUrl) {
      try {
        const parsed = new URL(redisUrl);
        host = parsed.hostname || host;
        port = parsed.port ? Number(parsed.port) : port;
      } catch {
        return { status: 'down', latencyMs: null, detail: 'Invalid REDIS_URL' };
      }
    }

    return this.checkTcpPort(host, port);
  }

  private async checkMeilisearch(): Promise<DependencyCheckResult> {
    const meiliHost = this.configService.get<string>('MEILI_HOST') ?? 'http://localhost:7700';
    const startedAt = Date.now();

    try {
      const response = await fetch(`${meiliHost.replace(/\/$/, '')}/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(800),
      });
      const latencyMs = Date.now() - startedAt;

      if (!response.ok) {
        return {
          status: 'down',
          latencyMs,
          detail: `HTTP ${response.status}`,
        };
      }

      return { status: 'up', latencyMs };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: Date.now() - startedAt,
        detail: error instanceof Error ? error.message : 'Unreachable',
      };
    }
  }

  private checkTcpPort(
    host: string,
    port: number,
    timeoutMs = 800,
  ): Promise<DependencyCheckResult> {
    const startedAt = Date.now();

    return new Promise((resolve) => {
      const socket = new net.Socket();
      let settled = false;

      const finish = (result: DependencyCheckResult): void => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve(result);
      };

      socket.setTimeout(timeoutMs);

      socket.once('connect', () => {
        finish({ status: 'up', latencyMs: Date.now() - startedAt });
      });

      socket.once('timeout', () => {
        finish({
          status: 'down',
          latencyMs: Date.now() - startedAt,
          detail: `TCP timeout (${host}:${port})`,
        });
      });

      socket.once('error', (error) => {
        finish({
          status: 'down',
          latencyMs: Date.now() - startedAt,
          detail: error.message,
        });
      });

      socket.connect(port, host);
    });
  }
}
