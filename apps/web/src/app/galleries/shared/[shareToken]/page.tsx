import type { Metadata } from 'next';
import Link from 'next/link';
import type { CustomerGalleryResponse } from '@art-gallery/shared';

export const dynamic = 'force-dynamic';

type ParamsPromise = Promise<{ shareToken: string }>;

async function fetchSharedGallery(
  shareToken: string,
): Promise<{ gallery: CustomerGalleryResponse | null; status: number }> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
  try {
    const response = await fetch(
      `${apiUrl.replace(/\/$/, '')}/api/galleries/shared/${encodeURIComponent(shareToken)}`,
      {
        cache: 'no-store',
        signal: AbortSignal.timeout(2000),
      },
    );
    if (!response.ok) {
      return { gallery: null, status: response.status };
    }
    return { gallery: (await response.json()) as CustomerGalleryResponse, status: 200 };
  } catch {
    return { gallery: null, status: 500 };
  }
}

export async function generateMetadata({ params }: { params: ParamsPromise }): Promise<Metadata> {
  const { shareToken } = await params;
  const { gallery } = await fetchSharedGallery(shareToken);
  if (!gallery) {
    return { title: 'Curated Gallery | Atelier Ledger' };
  }
  return {
    title: `${gallery.galleryName} — Curated by ${gallery.customerName} | Atelier Ledger`,
    description: gallery.description ?? `Shared art shortlist of ${gallery.itemCount} artworks.`,
  };
}

export default async function SharedGalleryPage({ params }: { params: ParamsPromise }) {
  const { shareToken } = await params;
  const { gallery, status } = await fetchSharedGallery(shareToken);

  if (!gallery) {
    return (
      <main className="mx-auto max-w-xl px-6 py-16 text-center">
        <div className="rounded-xl border border-gallery-border bg-white p-8 shadow-sm">
          <h1 className="text-2xl font-semibold text-gallery-ink">
            {status === 403 ? 'This Gallery Is Private' : 'Shared Gallery Not Found'}
          </h1>
          <p className="mt-2 text-sm text-gallery-muted">
            {status === 403
              ? 'The collector has set this gallery to PRIVATE visibility.'
              : 'This share link is invalid or the gallery no longer exists.'}
          </p>
          <Link
            href="/catalog"
            className="mt-5 inline-block rounded-lg bg-gallery-ink px-4 py-2 text-xs font-semibold text-white"
          >
            Explore Main Catalog
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-6 py-12">
      <header className="border-b border-gallery-border pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700">
          Read-Only Shared Collector Gallery
        </p>
        <h1 className="mt-2 text-3xl font-semibold text-gallery-ink">{gallery.galleryName}</h1>
        <p className="mt-1 text-sm text-gallery-muted">
          Curated by <strong className="text-gallery-ink">{gallery.customerName}</strong> ·{' '}
          {gallery.itemCount} shortlisted works
        </p>
        {gallery.description && (
          <p className="mt-3 max-w-2xl text-sm text-gallery-ink">{gallery.description}</p>
        )}
      </header>

      <section className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {gallery.items.map((item) => {
          const preview = item.artwork.media.cardUrl ?? item.artwork.media.thumbnailWebpUrl;
          return (
            <article
              key={item.galleryItemId}
              className="overflow-hidden rounded-xl border border-gallery-border bg-white shadow-sm"
            >
              <Link
                href={`/artworks/${item.artwork.slug}`}
                className="block aspect-[4/3] bg-stone-100"
              >
                {preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={preview}
                    alt={item.artwork.title}
                    draggable={false}
                    className="h-full w-full object-cover select-none"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-gallery-muted">
                    {item.artwork.medium} · {item.artwork.dimensionsCm}
                  </div>
                )}
              </Link>
              <div className="p-4">
                <Link
                  href={`/artworks/${item.artwork.slug}`}
                  className="text-base font-semibold text-gallery-ink hover:text-gallery-accent"
                >
                  {item.artwork.title}
                </Link>
                <p className="mt-0.5 text-xs text-gallery-muted">
                  by {item.artwork.artistName} · {item.artwork.dimensionsCm}
                </p>
                <p className="mt-2 text-sm font-semibold text-gallery-ink">
                  ${item.artwork.basePrice.toLocaleString()} {item.artwork.currency}
                </p>
              </div>
            </article>
          );
        })}
      </section>
    </main>
  );
}
