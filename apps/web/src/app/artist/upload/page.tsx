'use client';

import Link from 'next/link';
import React, { useEffect, useMemo, useState } from 'react';
import type { ArtworkResponse, CategoryNode } from '@art-gallery/shared';
import { PricingMode, TaxonomyAxis, UserRole } from '@art-gallery/shared';
import { useAuth } from '@/components/AuthProvider';
import { ApiRequestError, apiRequest } from '@/lib/api-client';

export default function ArtistUploadPage() {
  const { user, accessToken, isLoading } = useAuth();

  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [medium, setMedium] = useState('Oil');
  const [substrate, setSubstrate] = useState('Belgian Linen');
  const [widthCm, setWidthCm] = useState('120');
  const [heightCm, setHeightCm] = useState('90');
  const [depthCm, setDepthCm] = useState('3.5');
  const [yearCreated, setYearCreated] = useState(String(new Date().getFullYear()));
  const [editionInfo, setEditionInfo] = useState('Unique Original');
  const [provenance, setProvenance] = useState('Direct from Artist Studio, Signed Verso');
  const [tags, setTags] = useState('');
  const [pricingMode, setPricingMode] = useState<PricingMode>(PricingMode.FIXED);
  const [basePrice, setBasePrice] = useState('1000');
  const [reservePrice, setReservePrice] = useState('');
  const [minBidIncrement, setMinBidIncrement] = useState('100');

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadedArtwork, setUploadedArtwork] = useState<ArtworkResponse | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const list = await apiRequest<CategoryNode[]>('/api/categories');
        if (active) setCategories(list);
      } catch {
        // Categories remain empty if database is not yet seeded.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const groupedCategories = useMemo(() => {
    const groups: Record<TaxonomyAxis, CategoryNode[]> = {
      [TaxonomyAxis.MOVEMENT]: [],
      [TaxonomyAxis.MEDIUM]: [],
      [TaxonomyAxis.SUBJECT]: [],
    };
    for (const cat of categories) {
      groups[cat.taxonomyAxis]?.push(cat);
    }
    return groups;
  }, [categories]);

  const toggleCategory = (categoryId: string) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(categoryId) ? prev.filter((id) => id !== categoryId) : [...prev, categoryId],
    );
  };

  if (isLoading) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-12 text-sm text-gallery-muted">
        Loading studio upload pipeline...
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-xl px-6 py-12">
        <div className="rounded-xl border border-gallery-border bg-white p-8 text-center">
          <h1 className="text-xl font-semibold text-gallery-ink">Artist Sign-In Required</h1>
          <p className="mt-2 text-sm text-gallery-muted">
            Sign in with an Artist account to upload high-resolution digital copies.
          </p>
          <Link
            href="/login"
            className="mt-4 inline-block rounded-lg bg-gallery-ink px-4 py-2 text-sm font-medium text-white"
          >
            Sign In
          </Link>
        </div>
      </main>
    );
  }

  if (user.role !== UserRole.ARTIST) {
    return (
      <main className="mx-auto max-w-xl px-6 py-12">
        <div className="rounded-xl border border-red-200 bg-red-50 p-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-red-700">
            HTTP 403 · Artist Role Required
          </p>
          <h1 className="mt-2 text-xl font-semibold text-red-900">Upload Restricted to Artists</h1>
          <p className="mt-2 text-sm text-red-800">
            Your account role is <strong>{user.role}</strong>. Artwork publishing is restricted to{' '}
            <code>ARTIST</code> accounts.
          </p>
        </div>
      </main>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setUploadedArtwork(null);

    if (!file) {
      setError('Please select a high-resolution PNG, JPEG, TIFF, or WebP artwork image.');
      return;
    }
    if (selectedCategoryIds.length === 0) {
      setError('Please select at least one scientific category.');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', title.trim());
    formData.append('description', description.trim());
    formData.append('medium', medium.trim());
    formData.append('substrate', substrate.trim());
    formData.append('widthCm', widthCm);
    formData.append('heightCm', heightCm);
    if (depthCm.trim()) formData.append('depthCm', depthCm.trim());
    formData.append('yearCreated', yearCreated);
    formData.append('editionInfo', editionInfo.trim());
    if (provenance.trim()) formData.append('provenance', provenance.trim());
    formData.append('categoryIds', JSON.stringify(selectedCategoryIds));
    formData.append('primaryCategoryId', selectedCategoryIds[0]!);
    formData.append('pricingMode', pricingMode);
    formData.append('basePrice', basePrice);
    if (pricingMode === PricingMode.VARIABLE && reservePrice.trim()) {
      formData.append('reservePrice', reservePrice.trim());
    }
    if (pricingMode === PricingMode.VARIABLE && minBidIncrement.trim()) {
      formData.append('minBidIncrement', minBidIncrement.trim());
    }
    if (tags.trim()) {
      formData.append('tags', tags.trim());
    }

    setSubmitting(true);
    try {
      const created = await apiRequest<ArtworkResponse>('/api/artworks', {
        method: 'POST',
        accessToken,
        body: formData,
      });
      setUploadedArtwork(created);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.details.join(' ')
          : 'Failed to upload artwork and generate previews.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-4xl space-y-8 px-6 py-12">
      <section className="rounded-xl border border-gallery-border bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-widest text-gallery-gold">
          Private Lossless Archival &amp; Watermarked CDN Previews
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-gallery-ink">Upload Artwork Listing</h1>
        <p className="mt-1 text-sm text-gallery-muted">
          Lossless originals are archived privately (never publicly readable). Sharp automatically
          generates WebP/AVIF thumbnails, medium gallery cards, and watermarked high-zoom previews.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-6">
          <div>
            <label htmlFor="artworkFile" className="block text-sm font-medium text-gallery-ink">
              High-Resolution Digital Artwork Copy (PNG / JPEG / TIFF / WebP, max 50 MB)
            </label>
            <input
              id="artworkFile"
              type="file"
              accept="image/png,image/jpeg,image/tiff,image/webp,image/avif"
              required
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="mt-2 block w-full rounded-lg border border-dashed border-gallery-border bg-stone-50 p-4 text-sm"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="title" className="block text-sm font-medium text-gallery-ink">
                Artwork Title
              </label>
              <input
                id="title"
                type="text"
                required
                minLength={2}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Monsoon Horizon No. 5"
                className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="yearCreated" className="block text-sm font-medium text-gallery-ink">
                Year Created
              </label>
              <input
                id="yearCreated"
                type="number"
                required
                min={1400}
                max={2100}
                value={yearCreated}
                onChange={(e) => setYearCreated(e.target.value)}
                className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="description" className="block text-sm font-medium text-gallery-ink">
              Curatorial Description
            </label>
            <textarea
              id="description"
              required
              rows={3}
              minLength={10}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe composition, brushwork, archival materials, and framing condition..."
              className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="medium" className="block text-sm font-medium text-gallery-ink">
                Medium
              </label>
              <input
                id="medium"
                type="text"
                required
                value={medium}
                onChange={(e) => setMedium(e.target.value)}
                className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="substrate" className="block text-sm font-medium text-gallery-ink">
                Substrate
              </label>
              <input
                id="substrate"
                type="text"
                required
                value={substrate}
                onChange={(e) => setSubstrate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="editionInfo" className="block text-sm font-medium text-gallery-ink">
                Edition
              </label>
              <input
                id="editionInfo"
                type="text"
                value={editionInfo}
                onChange={(e) => setEditionInfo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="widthCm" className="block text-sm font-medium text-gallery-ink">
                Width (cm)
              </label>
              <input
                id="widthCm"
                type="number"
                step="0.1"
                required
                value={widthCm}
                onChange={(e) => setWidthCm(e.target.value)}
                className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="heightCm" className="block text-sm font-medium text-gallery-ink">
                Height (cm)
              </label>
              <input
                id="heightCm"
                type="number"
                step="0.1"
                required
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value)}
                className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="depthCm" className="block text-sm font-medium text-gallery-ink">
                Depth (cm, optional)
              </label>
              <input
                id="depthCm"
                type="number"
                step="0.1"
                value={depthCm}
                onChange={(e) => setDepthCm(e.target.value)}
                className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="provenance" className="block text-sm font-medium text-gallery-ink">
              Provenance
            </label>
            <input
              id="provenance"
              type="text"
              value={provenance}
              onChange={(e) => setProvenance(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
            />
          </div>

          <div>
            <span className="block text-sm font-medium text-gallery-ink">
              Scientific Multi-Axial Categorization
            </span>
            {categories.length === 0 ? (
              <p className="mt-1 text-xs text-amber-700">
                No categories loaded — ensure PostgreSQL is migrated and seeded (
                <code>npm run db:seed</code>).
              </p>
            ) : (
              <div className="mt-2 grid gap-4 sm:grid-cols-3">
                {Object.values(TaxonomyAxis).map((axis) => (
                  <div key={axis} className="rounded-lg border border-gallery-border p-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-gallery-accent">
                      {axis}
                    </p>
                    <div className="mt-2 max-h-44 space-y-1.5 overflow-y-auto text-xs">
                      {groupedCategories[axis].map((cat) => (
                        <label key={cat.categoryId} className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={selectedCategoryIds.includes(cat.categoryId)}
                            onChange={() => toggleCategory(cat.categoryId)}
                          />
                          <span>{cat.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="pricingMode" className="block text-sm font-medium text-gallery-ink">
                Pricing Mode
              </label>
              <select
                id="pricingMode"
                value={pricingMode}
                onChange={(e) => setPricingMode(e.target.value as PricingMode)}
                className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
              >
                <option value={PricingMode.FIXED}>FIXED (Buy Now)</option>
                <option value={PricingMode.VARIABLE}>VARIABLE (Auction / Offer)</option>
              </select>
            </div>
            <div>
              <label htmlFor="basePrice" className="block text-sm font-medium text-gallery-ink">
                Base / Starting Price (USD)
              </label>
              <input
                id="basePrice"
                type="number"
                step="0.01"
                required
                value={basePrice}
                onChange={(e) => setBasePrice(e.target.value)}
                className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
              />
            </div>
            {pricingMode === PricingMode.VARIABLE && (
              <div>
                <label
                  htmlFor="reservePrice"
                  className="block text-sm font-medium text-gallery-ink"
                >
                  Hidden Reserve Price (USD)
                </label>
                <input
                  id="reservePrice"
                  type="number"
                  step="0.01"
                  value={reservePrice}
                  onChange={(e) => setReservePrice(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
                />
              </div>
            )}
          </div>

          {pricingMode === PricingMode.VARIABLE && (
            <div className="max-w-xs">
              <label
                htmlFor="minBidIncrement"
                className="block text-sm font-medium text-gallery-ink"
              >
                Minimum Bid Increment (USD)
              </label>
              <input
                id="minBidIncrement"
                type="number"
                step="1"
                value={minBidIncrement}
                onChange={(e) => setMinBidIncrement(e.target.value)}
                className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
              />
            </div>
          )}

          <div>
            <label htmlFor="tags" className="block text-sm font-medium text-gallery-ink">
              Search Tags (comma-separated)
            </label>
            <input
              id="tags"
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="coastal, impasto, atmospheric"
              className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-gallery-ink px-6 py-2.5 text-sm font-semibold text-white hover:bg-stone-800 disabled:opacity-60"
          >
            {submitting
              ? 'Processing Lossless Original & Generating Watermarked Previews...'
              : 'Upload & Process Artwork'}
          </button>
        </form>
      </section>

      {uploadedArtwork && (
        <section className="rounded-xl border border-emerald-200 bg-white p-8 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
            Artwork Uploaded · Status: {uploadedArtwork.status}
          </p>
          <h2 className="mt-1 text-xl font-semibold text-gallery-ink">{uploadedArtwork.title}</h2>
          <p className="mt-1 text-sm text-gallery-muted">
            {uploadedArtwork.medium} on {uploadedArtwork.substrate} · {uploadedArtwork.dimensionsCm}{' '}
            · Orientation: {uploadedArtwork.orientation} · Watermarked:{' '}
            {uploadedArtwork.isWatermarked ? 'Yes' : 'No'}
          </p>

          {uploadedArtwork.media.zoomPreviewUrl && (
            <div className="mt-4">
              <p className="mb-2 text-xs font-medium text-gallery-muted">
                Signed Watermarked High-Zoom Preview (expires{' '}
                {new Date(uploadedArtwork.media.expiresAt).toLocaleTimeString()}):
              </p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={uploadedArtwork.media.zoomPreviewUrl}
                alt={uploadedArtwork.title}
                onContextMenu={(e) => e.preventDefault()}
                draggable={false}
                className="max-h-96 rounded-lg border border-gallery-border object-contain select-none"
              />
            </div>
          )}
        </section>
      )}
    </main>
  );
}
