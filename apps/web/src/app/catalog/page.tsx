import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import type { CatalogSearchResponse } from '@art-gallery/shared';
import { PricingMode } from '@art-gallery/shared';
import { AddToCartButton } from '@/components/AddToCartButton';
import { CatalogFilters } from '@/components/CatalogFilters';
import { SaveToGalleryButton } from '@/components/SaveToGalleryButton';

export const dynamic = 'force-dynamic';

type RawSearchParams = Promise<Record<string, string | string[] | undefined>>;

function pickFirst(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: RawSearchParams;
}): Promise<Metadata> {
  const params = await searchParams;
  const q = pickFirst(params.q);
  const movement = pickFirst(params.movement);
  const medium = pickFirst(params.mediumCategory);
  const subject = pickFirst(params.subject);

  const activeTerms = [q, movement, medium, subject].filter(Boolean);
  const title =
    activeTerms.length > 0
      ? `Art Catalog: ${activeTerms.join(' · ')} | Atelier Ledger`
      : 'Scientific Art Catalog & Discovery | Atelier Ledger';

  return {
    title,
    description:
      'Browse original fine art filtered scientifically across Movement/Period, Medium/Technique, Subject Matter, dominant color palette, dimensions, and fixed or auction pricing.',
  };
}

async function fetchCatalog(queryString: string): Promise<CatalogSearchResponse | null> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
  try {
    const response = await fetch(
      `${apiUrl.replace(/\/$/, '')}/api/artworks${queryString ? `?${queryString}` : ''}`,
      {
        cache: 'no-store',
        signal: AbortSignal.timeout(2000),
      },
    );
    if (!response.ok) return null;
    return (await response.json()) as CatalogSearchResponse;
  } catch {
    return null;
  }
}

export default async function CatalogPage({ searchParams }: { searchParams: RawSearchParams }) {
  const resolved = await searchParams;
  const qs = new URLSearchParams();
  for (const [key, val] of Object.entries(resolved)) {
    const first = pickFirst(val);
    if (first) qs.set(key, first);
  }

  const catalog = await fetchCatalog(qs.toString());

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <nav
        aria-label="Breadcrumb"
        className="mb-4 flex flex-wrap items-center gap-2 text-xs text-gallery-muted"
      >
        <Link href="/" className="hover:text-gallery-ink">
          Home
        </Link>
        <span>/</span>
        <Link href="/catalog" className="font-medium text-gallery-ink hover:underline">
          Catalog
        </Link>
        {catalog?.breadcrumbs.map((crumb) => (
          <span key={crumb.categoryId} className="flex items-center gap-2">
            <span>/</span>
            <Link
              href={`/catalog?category=${encodeURIComponent(crumb.slug)}`}
              className="hover:text-gallery-ink hover:underline"
            >
              {crumb.name}
            </Link>
          </span>
        ))}
      </nav>

      <header className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-gallery-border pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gallery-accent">
            Scientific Multi-Axial Discovery
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-gallery-ink">
            Curated Fine Art Catalog
          </h1>
        </div>

        {catalog && (
          <div className="rounded-lg border border-gallery-border bg-white px-3.5 py-2 text-xs text-gallery-muted">
            <span className="font-semibold text-gallery-ink">{catalog.total}</span> works found in{' '}
            <span className="font-semibold text-emerald-700">{catalog.processingTimeMs} ms</span> (
            {catalog.engine})
          </div>
        )}
      </header>

      {!catalog ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          Catalog API is offline or database has not been seeded yet. Run{' '}
          <code>docker compose up -d && npm run db:deploy && npm run db:seed && npm run dev</code>.
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[280px_1fr]">
          <Suspense
            fallback={<div className="h-96 rounded-xl border border-gallery-border bg-white p-5" />}
          >
            <CatalogFilters categories={catalog.categories} facets={catalog.facets} />
          </Suspense>

          <section>
            {catalog.items.length === 0 ? (
              <div className="rounded-xl border border-gallery-border bg-white p-10 text-center">
                <h2 className="text-lg font-semibold text-gallery-ink">No matching artworks</h2>
                <p className="mt-1 text-sm text-gallery-muted">
                  Try clearing one of your active taxonomy, color, or dimension filters.
                </p>
                <Link
                  href="/catalog"
                  className="mt-4 inline-block rounded-lg bg-gallery-ink px-4 py-2 text-xs font-semibold text-white"
                >
                  Clear All Filters
                </Link>
              </div>
            ) : (
              <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
                {catalog.items.map((artwork) => {
                  const previewUrl =
                    artwork.media.cardUrl ?? artwork.media.thumbnailWebpUrl ?? null;
                  return (
                    <article
                      key={artwork.artworkId}
                      className="flex flex-col overflow-hidden rounded-xl border border-gallery-border bg-white shadow-sm transition hover:shadow-md"
                    >
                      <Link
                        href={`/artworks/${artwork.slug}`}
                        className="relative block aspect-[4/3] bg-stone-100 select-none"
                      >
                        {previewUrl ? (
                          <>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={previewUrl}
                              alt={artwork.title}
                              draggable={false}
                              className="h-full w-full object-cover pointer-events-none select-none"
                            />
                            <div className="absolute inset-0 z-10" />
                          </>
                        ) : (
                          <div className="flex h-full items-center justify-center text-xs text-gallery-muted">
                            {artwork.medium} · {artwork.dimensionsCm}
                          </div>
                        )}
                        <span className="absolute left-3 top-3 z-20 rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-semibold text-gallery-ink shadow-sm">
                          {artwork.pricingMode === PricingMode.FIXED
                            ? 'Buy Now'
                            : 'Auction / Offer'}
                        </span>
                      </Link>

                      <div className="flex flex-1 flex-col justify-between p-4">
                        <div>
                          <Link
                            href={`/artworks/${artwork.slug}`}
                            className="text-base font-semibold text-gallery-ink hover:text-gallery-accent"
                          >
                            {artwork.title}
                          </Link>
                          <p className="mt-0.5 text-xs text-gallery-muted">
                            by {artwork.artistName} · {artwork.yearCreated}
                          </p>
                          <p className="mt-2 text-xs text-gallery-muted">
                            {artwork.medium} on {artwork.substrate} · {artwork.dimensionsCm}
                          </p>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-gallery-border pt-3">
                          <span className="text-sm font-semibold text-gallery-ink">
                            ${artwork.basePrice.toLocaleString()} {artwork.currency}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <SaveToGalleryButton artworkId={artwork.artworkId} />
                            <AddToCartButton
                              artworkId={artwork.artworkId}
                              pricingMode={artwork.pricingMode}
                              status={artwork.status}
                            />
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
