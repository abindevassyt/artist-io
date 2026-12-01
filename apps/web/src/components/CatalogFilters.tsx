'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import React, { useState } from 'react';
import type { CategoryNode, FacetBucket } from '@art-gallery/shared';
import { ArtworkOrientation, PricingMode, TaxonomyAxis } from '@art-gallery/shared';

interface CatalogFiltersProps {
  categories: CategoryNode[];
  facets: {
    movement: FacetBucket[];
    medium: FacetBucket[];
    subject: FacetBucket[];
    orientation: FacetBucket[];
    pricingMode: FacetBucket[];
    colorFamilies: FacetBucket[];
  };
}

const COLOR_SWATCHES: Array<{ key: string; label: string; hex: string }> = [
  { key: 'cobalt', label: 'Cobalt', hex: '#1e3a8a' },
  { key: 'ochre', label: 'Ochre', hex: '#b45309' },
  { key: 'gold', label: 'Gold', hex: '#ca8a04' },
  { key: 'emerald', label: 'Emerald', hex: '#15803d' },
  { key: 'crimson', label: 'Crimson', hex: '#b91c1c' },
  { key: 'teal', label: 'Teal', hex: '#0f766e' },
  { key: 'violet', label: 'Violet', hex: '#6d28d9' },
  { key: 'charcoal', label: 'Charcoal', hex: '#292524' },
  { key: 'neutral', label: 'Neutral', hex: '#78716c' },
  { key: 'ivory', label: 'Ivory', hex: '#f5f5f4' },
];

export function CatalogFilters({ categories, facets }: CatalogFiltersProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [searchInput, setSearchInput] = useState(searchParams.get('q') ?? '');
  const [minPrice, setMinPrice] = useState(searchParams.get('minPrice') ?? '');
  const [maxPrice, setMaxPrice] = useState(searchParams.get('maxPrice') ?? '');
  const [minWidthCm, setMinWidthCm] = useState(searchParams.get('minWidthCm') ?? '');
  const [maxWidthCm, setMaxWidthCm] = useState(searchParams.get('maxWidthCm') ?? '');

  const pushFilters = (updates: Record<string, string | undefined>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (value && value.trim()) {
        params.set(key, value.trim());
      } else {
        params.delete(key);
      }
    }
    params.delete('page');
    const qs = params.toString();
    router.push(qs ? `/catalog?${qs}` : '/catalog');
  };

  const facetCountFor = (buckets: FacetBucket[], slug: string): number | undefined =>
    buckets.find((b) => b.value === slug)?.count;

  const movementCategories = categories.filter((c) => c.taxonomyAxis === TaxonomyAxis.MOVEMENT);
  const mediumCategories = categories.filter((c) => c.taxonomyAxis === TaxonomyAxis.MEDIUM);
  const subjectCategories = categories.filter((c) => c.taxonomyAxis === TaxonomyAxis.SUBJECT);

  const activeColor = searchParams.get('color') ?? '';
  const activeOrientation = searchParams.get('orientation') ?? '';
  const activePricingMode = searchParams.get('pricingMode') ?? '';
  const activeSort = searchParams.get('sort') ?? 'newest';

  return (
    <aside className="space-y-6 rounded-xl border border-gallery-border bg-white p-5 shadow-sm">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          pushFilters({ q: searchInput });
        }}
        className="space-y-2"
      >
        <label
          htmlFor="catalog-search"
          className="block text-xs font-semibold uppercase tracking-wider text-gallery-ink"
        >
          Full-Text Search (Typo-Tolerant)
        </label>
        <div className="flex gap-2">
          <input
            id="catalog-search"
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Title, artist, medium, tag..."
            className="w-full rounded-lg border border-gallery-border px-3 py-1.5 text-sm focus:border-gallery-accent focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg bg-gallery-ink px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800"
          >
            Go
          </button>
        </div>
      </form>

      <div>
        <label
          htmlFor="catalog-sort"
          className="block text-xs font-semibold uppercase tracking-wider text-gallery-ink"
        >
          Sort Order
        </label>
        <select
          id="catalog-sort"
          value={activeSort}
          onChange={(e) => pushFilters({ sort: e.target.value })}
          className="mt-1.5 w-full rounded-lg border border-gallery-border px-3 py-1.5 text-sm"
        >
          <option value="newest">Newest Curations</option>
          <option value="price_asc">Price: Low to High</option>
          <option value="price_desc">Price: High to Low</option>
        </select>
      </div>

      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-gallery-ink">
          Pricing Mode
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {[
            { value: '', label: 'All' },
            { value: PricingMode.FIXED, label: 'Fixed (Buy Now)' },
            { value: PricingMode.VARIABLE, label: 'Variable (Auction/Offer)' },
          ].map((option) => (
            <button
              key={option.label}
              type="button"
              onClick={() => pushFilters({ pricingMode: option.value || undefined })}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${
                activePricingMode === option.value
                  ? 'border-gallery-ink bg-gallery-ink text-white'
                  : 'border-gallery-border bg-white text-gallery-muted hover:text-gallery-ink'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label
          htmlFor="filter-movement"
          className="block text-xs font-semibold uppercase tracking-wider text-gallery-ink"
        >
          Movement / Period
        </label>
        <select
          id="filter-movement"
          value={searchParams.get('movement') ?? ''}
          onChange={(e) => pushFilters({ movement: e.target.value || undefined })}
          className="mt-1.5 w-full rounded-lg border border-gallery-border px-3 py-1.5 text-sm"
        >
          <option value="">All Movements</option>
          {movementCategories.map((cat) => {
            const count = facetCountFor(facets.movement, cat.slug);
            return (
              <option key={cat.categoryId} value={cat.slug}>
                {cat.name}
                {count !== undefined ? ` (${count})` : ''}
              </option>
            );
          })}
        </select>
      </div>

      <div>
        <label
          htmlFor="filter-medium"
          className="block text-xs font-semibold uppercase tracking-wider text-gallery-ink"
        >
          Medium / Technique
        </label>
        <select
          id="filter-medium"
          value={searchParams.get('mediumCategory') ?? ''}
          onChange={(e) => pushFilters({ mediumCategory: e.target.value || undefined })}
          className="mt-1.5 w-full rounded-lg border border-gallery-border px-3 py-1.5 text-sm"
        >
          <option value="">All Mediums</option>
          {mediumCategories.map((cat) => {
            const count = facetCountFor(facets.medium, cat.slug);
            return (
              <option key={cat.categoryId} value={cat.slug}>
                {cat.name}
                {count !== undefined ? ` (${count})` : ''}
              </option>
            );
          })}
        </select>
      </div>

      <div>
        <label
          htmlFor="filter-subject"
          className="block text-xs font-semibold uppercase tracking-wider text-gallery-ink"
        >
          Subject Matter
        </label>
        <select
          id="filter-subject"
          value={searchParams.get('subject') ?? ''}
          onChange={(e) => pushFilters({ subject: e.target.value || undefined })}
          className="mt-1.5 w-full rounded-lg border border-gallery-border px-3 py-1.5 text-sm"
        >
          <option value="">All Subjects</option>
          {subjectCategories.map((cat) => {
            const count = facetCountFor(facets.subject, cat.slug);
            return (
              <option key={cat.categoryId} value={cat.slug}>
                {cat.name}
                {count !== undefined ? ` (${count})` : ''}
              </option>
            );
          })}
        </select>
      </div>

      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-gallery-ink">
          Dominant Color Palette
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {COLOR_SWATCHES.map((swatch) => {
            const selected = activeColor === swatch.key;
            return (
              <button
                key={swatch.key}
                type="button"
                title={swatch.label}
                onClick={() => pushFilters({ color: selected ? undefined : swatch.key })}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
                  selected
                    ? 'border-gallery-ink bg-stone-100 font-semibold text-gallery-ink'
                    : 'border-gallery-border text-gallery-muted hover:text-gallery-ink'
                }`}
              >
                <span
                  className="inline-block h-3 w-3 rounded-full border border-stone-300"
                  style={{ backgroundColor: swatch.hex }}
                />
                {swatch.label}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label
          htmlFor="filter-orientation"
          className="block text-xs font-semibold uppercase tracking-wider text-gallery-ink"
        >
          Orientation
        </label>
        <select
          id="filter-orientation"
          value={activeOrientation}
          onChange={(e) => pushFilters({ orientation: e.target.value || undefined })}
          className="mt-1.5 w-full rounded-lg border border-gallery-border px-3 py-1.5 text-sm"
        >
          <option value="">Any Orientation</option>
          {Object.values(ArtworkOrientation).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-gallery-ink">
          Price Range (USD)
        </p>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            min={0}
            placeholder="Min $"
            value={minPrice}
            onChange={(e) => setMinPrice(e.target.value)}
            className="rounded-lg border border-gallery-border px-2.5 py-1.5 text-xs"
          />
          <input
            type="number"
            min={0}
            placeholder="Max $"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            className="rounded-lg border border-gallery-border px-2.5 py-1.5 text-xs"
          />
        </div>
        <p className="pt-1 text-xs font-semibold uppercase tracking-wider text-gallery-ink">
          Width Range (cm)
        </p>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            min={0}
            placeholder="Min cm"
            value={minWidthCm}
            onChange={(e) => setMinWidthCm(e.target.value)}
            className="rounded-lg border border-gallery-border px-2.5 py-1.5 text-xs"
          />
          <input
            type="number"
            min={0}
            placeholder="Max cm"
            value={maxWidthCm}
            onChange={(e) => setMaxWidthCm(e.target.value)}
            className="rounded-lg border border-gallery-border px-2.5 py-1.5 text-xs"
          />
        </div>
        <div className="flex gap-2 pt-2">
          <button
            type="button"
            onClick={() =>
              pushFilters({
                minPrice: minPrice || undefined,
                maxPrice: maxPrice || undefined,
                minWidthCm: minWidthCm || undefined,
                maxWidthCm: maxWidthCm || undefined,
              })
            }
            className="flex-1 rounded-lg border border-gallery-ink px-3 py-1.5 text-xs font-semibold text-gallery-ink hover:bg-stone-100"
          >
            Apply Ranges
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchInput('');
              setMinPrice('');
              setMaxPrice('');
              setMinWidthCm('');
              setMaxWidthCm('');
              router.push('/catalog');
            }}
            className="rounded-lg border border-gallery-border px-3 py-1.5 text-xs text-gallery-muted hover:text-gallery-ink"
          >
            Reset
          </button>
        </div>
      </div>
    </aside>
  );
}
