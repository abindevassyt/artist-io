import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ArtworkResponse } from '@art-gallery/shared';
import { PricingMode } from '@art-gallery/shared';
import { AddToCartButton } from '@/components/AddToCartButton';
import { ArtworkZoomViewer } from '@/components/ArtworkZoomViewer';
import { LiveBiddingPanel } from '@/components/LiveBiddingPanel';
import { SaveToGalleryButton } from '@/components/SaveToGalleryButton';

export const dynamic = 'force-dynamic';

type ParamsPromise = Promise<{ idOrSlug: string }>;

async function fetchArtwork(idOrSlug: string): Promise<ArtworkResponse | null> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
  try {
    const response = await fetch(
      `${apiUrl.replace(/\/$/, '')}/api/artworks/${encodeURIComponent(idOrSlug)}`,
      {
        cache: 'no-store',
        signal: AbortSignal.timeout(2000),
      },
    );
    if (!response.ok) return null;
    return (await response.json()) as ArtworkResponse;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: { params: ParamsPromise }): Promise<Metadata> {
  const { idOrSlug } = await params;
  const artwork = await fetchArtwork(idOrSlug);
  if (!artwork) {
    return { title: 'Artwork Not Found | Atelier Ledger' };
  }
  return {
    title: `${artwork.title} by ${artwork.artistName} | Atelier Ledger`,
    description: `${artwork.medium} on ${artwork.substrate} (${artwork.dimensionsCm}, ${artwork.yearCreated}). ${artwork.description.slice(0, 140)}`,
  };
}

export default async function ArtworkDetailPage({ params }: { params: ParamsPromise }) {
  const { idOrSlug } = await params;
  const artwork = await fetchArtwork(idOrSlug);

  if (!artwork) {
    notFound();
  }

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <nav
        aria-label="Breadcrumb"
        className="mb-6 flex flex-wrap items-center gap-2 text-xs text-gallery-muted"
      >
        <Link href="/catalog" className="hover:text-gallery-ink">
          Catalog
        </Link>
        {artwork.categories.map((cat) => (
          <span key={cat.categoryId} className="flex items-center gap-2">
            <span>/</span>
            <Link
              href={`/catalog?category=${encodeURIComponent(cat.slug)}`}
              className="hover:text-gallery-ink hover:underline"
            >
              {cat.name}
            </Link>
          </span>
        ))}
        <span>/</span>
        <span className="font-medium text-gallery-ink">{artwork.title}</span>
      </nav>

      <div className="grid gap-10 lg:grid-cols-[1.2fr_1fr]">
        <ArtworkZoomViewer
          src={artwork.media.zoomPreviewUrl ?? artwork.media.cardUrl}
          title={artwork.title}
          medium={artwork.medium}
          dimensionsCm={artwork.dimensionsCm}
        />

        <section className="space-y-6 rounded-xl border border-gallery-border bg-white p-7 shadow-sm">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-stone-100 px-3 py-0.5 text-xs font-semibold text-gallery-ink">
                  {artwork.pricingMode === PricingMode.FIXED
                    ? 'Fixed-Price Listing'
                    : 'Variable-Price Auction / Offer'}
                </span>
                <span className="rounded-full bg-emerald-100 px-3 py-0.5 text-xs font-semibold text-emerald-800">
                  {artwork.status}
                </span>
              </div>
              <SaveToGalleryButton artworkId={artwork.artworkId} />
            </div>

            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-gallery-ink">
              {artwork.title}
            </h1>
            <p className="mt-1 text-sm text-gallery-muted">
              by <strong className="text-gallery-ink">{artwork.artistName}</strong> ·{' '}
              {artwork.yearCreated}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-gallery-border bg-gallery-canvas p-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-gallery-muted">
                {artwork.pricingMode === PricingMode.FIXED
                  ? 'Buy Now Price'
                  : 'Starting / Base Price'}
              </p>
              <p className="mt-1 text-2xl font-semibold text-gallery-ink">
                ${artwork.basePrice.toLocaleString()} {artwork.currency}
              </p>
              {artwork.minBidIncrement && (
                <p className="mt-1 text-xs text-gallery-muted">
                  Minimum bid increment: ${artwork.minBidIncrement.toLocaleString()}{' '}
                  {artwork.currency}
                </p>
              )}
            </div>
            <AddToCartButton
              artworkId={artwork.artworkId}
              pricingMode={artwork.pricingMode}
              status={artwork.status}
            />
          </div>

          <p className="text-sm leading-relaxed text-gallery-ink">{artwork.description}</p>

          <dl className="grid grid-cols-2 gap-4 border-t border-gallery-border pt-4 text-xs">
            <div>
              <dt className="text-gallery-muted">Medium</dt>
              <dd className="mt-0.5 font-semibold text-gallery-ink">{artwork.medium}</dd>
            </div>
            <div>
              <dt className="text-gallery-muted">Substrate</dt>
              <dd className="mt-0.5 font-semibold text-gallery-ink">{artwork.substrate}</dd>
            </div>
            <div>
              <dt className="text-gallery-muted">Dimensions</dt>
              <dd className="mt-0.5 font-semibold text-gallery-ink">{artwork.dimensionsCm}</dd>
            </div>
            <div>
              <dt className="text-gallery-muted">Edition</dt>
              <dd className="mt-0.5 font-semibold text-gallery-ink">{artwork.editionInfo}</dd>
            </div>
            <div>
              <dt className="text-gallery-muted">Orientation</dt>
              <dd className="mt-0.5 font-semibold text-gallery-ink">{artwork.orientation}</dd>
            </div>
            <div>
              <dt className="text-gallery-muted">Dominant Palette</dt>
              <dd className="mt-1 flex items-center gap-1.5">
                {artwork.dominantColors.map((hex) => (
                  <span
                    key={hex}
                    title={hex}
                    className="inline-block h-4 w-4 rounded-full border border-stone-300"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </dd>
            </div>
          </dl>

          {artwork.provenance && (
            <div className="border-t border-gallery-border pt-4 text-xs">
              <p className="font-semibold text-gallery-ink">Provenance</p>
              <p className="mt-1 text-gallery-muted">{artwork.provenance}</p>
            </div>
          )}

          <div className="flex flex-wrap gap-2 border-t border-gallery-border pt-4">
            {artwork.categories.map((cat) => (
              <Link
                key={cat.categoryId}
                href={`/catalog?category=${encodeURIComponent(cat.slug)}`}
                className="rounded-full border border-gallery-border px-3 py-1 text-xs text-gallery-muted hover:border-gallery-ink hover:text-gallery-ink"
              >
                {cat.taxonomyAxis}: {cat.name}
              </Link>
            ))}
          </div>

          <LiveBiddingPanel artwork={artwork} />
        </section>
      </div>
    </main>
  );
}
