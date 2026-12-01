# Artist.io — Online Art Gallery & Marketplace

Dual-sided web platform connecting independent artists with collectors through scientifically structured discovery, fixed and variable pricing, personal customer galleries, automated commission splits, and insured doorstep shipping.

## Workspace Layout

- `apps/web` — Next.js App Router + TypeScript + Tailwind CSS frontend (`http://localhost:3000`)
- `apps/api` — NestJS + TypeScript backend (`http://localhost:4000`, health endpoint `GET /api/health`)
- `packages/shared` — Shared enums, DTOs, and domain contracts (`@art-gallery/shared`)
- `docker-compose.yml` — PostgreSQL 16, Redis 7, and Meilisearch v1.11 with health checks

## Quick Start

1. Copy `.env.example` to `.env` and fill in environment values:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start infrastructure services:
   ```bash
   docker compose up -d
   ```
4. Start both dev servers (`apps/api` and `apps/web`):
   ```bash
   npm run dev
   ```
5. Verify health endpoint:
   ```bash
   curl http://localhost:4000/api/health
   ```
