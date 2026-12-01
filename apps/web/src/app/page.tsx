import Link from 'next/link';
import type { HealthCheckResponse } from '@art-gallery/shared';
import { UserRole } from '@art-gallery/shared';

async function fetchApiHealth(): Promise<HealthCheckResponse | null> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
  try {
    const response = await fetch(`${apiUrl.replace(/\/$/, '')}/api/health`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(1000),
    });
    if (!response.ok) return null;
    return (await response.json()) as HealthCheckResponse;
  } catch {
    return null;
  }
}

const platformPillars = [
  {
    title: 'Artist Membership & Protected Media',
    description:
      'Verified KYC onboarding, private lossless S3 originals, and watermarked CloudFront previews.',
  },
  {
    title: 'Scientific Multi-Axial Discovery',
    description:
      'Faceted filtering across Movement/Period, Medium/Technique, Subject Matter, palette, and dimensions.',
  },
  {
    title: 'Fixed & Variable Pricing Engine',
    description:
      'Buy-now carts with atomic 15-minute inventory locks alongside WebSocket auctions and binding offers.',
  },
  {
    title: 'Automated Commission & Insured Shipping',
    description:
      'Idempotent split payouts funding site operations plus courier labels and Certificate of Authenticity PDFs.',
  },
];

export default async function HomePage() {
  const health = await fetchApiHealth();
  const roles = Object.values(UserRole);

  return (
    <main className="mx-auto max-w-6xl px-6 py-12">
      <header className="border-b border-gallery-border pb-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gallery-accent">
              Artist.io · Fine Art Gallery &amp; Marketplace
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-gallery-ink sm:text-4xl">
              Artist.io
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-gallery-muted">
              Dual-sided platform connecting independent artists ({roles.join(' / ')}) with
              collectors through structured discovery, escrow-backed split payments, and insured
              delivery.
            </p>

            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                href="/catalog"
                className="rounded-lg bg-gallery-accent px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
              >
                Explore Catalog
              </Link>
              <Link
                href="/register/customer"
                className="rounded-lg bg-gallery-ink px-4 py-2 text-sm font-medium text-white hover:bg-stone-800"
              >
                Register as Collector
              </Link>
              <Link
                href="/register/artist"
                className="rounded-lg border border-gallery-ink bg-white px-4 py-2 text-sm font-medium text-gallery-ink hover:bg-stone-100"
              >
                Apply for Artist Membership
              </Link>
              <Link
                href="/login"
                className="rounded-lg border border-gallery-border bg-white px-4 py-2 text-sm font-medium text-gallery-muted hover:text-gallery-ink"
              >
                Sign In
              </Link>
            </div>
          </div>

          <div className="rounded-lg border border-gallery-border bg-white px-4 py-3 text-xs shadow-sm">
            <div className="font-semibold text-gallery-ink">API Gateway Status</div>
            {health ? (
              <div className="mt-1 space-y-1 text-gallery-muted">
                <p>
                  Health:{' '}
                  <span className="font-semibold uppercase text-emerald-700">{health.status}</span>
                </p>
                <p>
                  Postgres: {health.dependencies.postgres.status} · Redis:{' '}
                  {health.dependencies.redis.status} · Meilisearch:{' '}
                  {health.dependencies.meilisearch.status}
                </p>
              </div>
            ) : (
              <p className="mt-1 text-amber-700">
                API offline — start dev servers with <code>npm run dev</code>
              </p>
            )}
          </div>
        </div>
      </header>

      <section className="mt-10 grid gap-6 sm:grid-cols-2">
        {platformPillars.map((pillar) => (
          <article
            key={pillar.title}
            className="rounded-xl border border-gallery-border bg-white p-6 shadow-sm"
          >
            <h2 className="text-lg font-semibold text-gallery-ink">{pillar.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-gallery-muted">{pillar.description}</p>
          </article>
        ))}
      </section>
    </main>
  );
}
