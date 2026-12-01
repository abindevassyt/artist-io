export type DependencyStatus = 'up' | 'down' | 'unconfigured';

export interface DependencyCheckResult {
  status: DependencyStatus;
  latencyMs: number | null;
  detail?: string;
}

export interface HealthCheckResponse {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  timestamp: string;
  uptimeSeconds: number;
  environment: string;
  dependencies: {
    postgres: DependencyCheckResult;
    redis: DependencyCheckResult;
    meilisearch: DependencyCheckResult;
  };
}
