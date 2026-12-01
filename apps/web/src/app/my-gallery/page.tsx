'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import type { CustomerGalleryResponse } from '@art-gallery/shared';
import { GalleryVisibility, UserRole } from '@art-gallery/shared';
import { useAuth } from '@/components/AuthProvider';
import { ApiRequestError, apiRequest } from '@/lib/api-client';

export default function MyGalleryPage() {
  const { user, accessToken, isLoading } = useAuth();

  const [galleries, setGalleries] = useState<CustomerGalleryResponse[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newVisibility, setNewVisibility] = useState<GalleryVisibility>(GalleryVisibility.PRIVATE);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(false);

  const loadGalleries = useCallback(async () => {
    if (!accessToken) return;
    setLoadingList(true);
    try {
      const list = await apiRequest<CustomerGalleryResponse[]>('/api/galleries', {
        accessToken,
      });
      setGalleries(list);
      setSelectedId((prev) =>
        prev && list.some((g) => g.galleryId === prev) ? prev : (list[0]?.galleryId ?? null),
      );
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.details.join(' ') : 'Failed to load galleries.',
      );
    } finally {
      setLoadingList(false);
    }
  }, [accessToken]);

  useEffect(() => {
    if (user?.role === UserRole.CUSTOMER && accessToken) {
      void loadGalleries();
    }
  }, [user, accessToken, loadGalleries]);

  if (isLoading) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12 text-sm text-gallery-muted">
        Loading your curated galleries...
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-xl px-6 py-12">
        <div className="rounded-xl border border-gallery-border bg-white p-8 text-center">
          <h1 className="text-xl font-semibold text-gallery-ink">Collector Sign-In Required</h1>
          <p className="mt-2 text-sm text-gallery-muted">
            Sign in as a Collector to organize themed personal galleries and share curated boards.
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

  if (user.role !== UserRole.CUSTOMER) {
    return (
      <main className="mx-auto max-w-xl px-6 py-12">
        <div className="rounded-xl border border-red-200 bg-red-50 p-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-red-700">
            HTTP 403 · Collector Role Required
          </p>
          <h1 className="mt-2 text-xl font-semibold text-red-900">My Gallery is for Collectors</h1>
          <p className="mt-2 text-sm text-red-800">
            Your active role is <strong>{user.role}</strong>. Artists can manage listings in the{' '}
            <Link href="/artist/dashboard" className="underline">
              Artist Dashboard
            </Link>
            .
          </p>
        </div>
      </main>
    );
  }

  const activeGallery = galleries.find((g) => g.galleryId === selectedId) ?? null;

  const handleCreateGallery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    try {
      const created = await apiRequest<CustomerGalleryResponse>('/api/galleries', {
        method: 'POST',
        accessToken,
        body: JSON.stringify({
          galleryName: newName.trim(),
          description: newDescription.trim() || undefined,
          visibility: newVisibility,
        }),
      });
      setGalleries((prev) => [created, ...prev]);
      setSelectedId(created.galleryId);
      setNewName('');
      setNewDescription('');
      setStatusMessage(`Created gallery "${created.galleryName}".`);
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.details.join(' ') : 'Could not create gallery.',
      );
    }
  };

  const toggleVisibility = async (gallery: CustomerGalleryResponse) => {
    const nextVisibility =
      gallery.visibility === GalleryVisibility.SHARED
        ? GalleryVisibility.PRIVATE
        : GalleryVisibility.SHARED;
    setError(null);
    setStatusMessage(null);
    try {
      const updated = await apiRequest<CustomerGalleryResponse>(
        `/api/galleries/${gallery.galleryId}`,
        {
          method: 'PATCH',
          accessToken,
          body: JSON.stringify({ visibility: nextVisibility }),
        },
      );
      setGalleries((prev) => prev.map((g) => (g.galleryId === updated.galleryId ? updated : g)));
      setStatusMessage(`Gallery visibility set to ${updated.visibility}.`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Update failed.');
    }
  };

  const moveItem = async (gallery: CustomerGalleryResponse, index: number, delta: -1 | 1) => {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= gallery.items.length) return;
    const ids = gallery.items.map((i) => i.artworkId);
    const swapped = [...ids];
    const current = swapped[index]!;
    swapped[index] = swapped[nextIndex]!;
    swapped[nextIndex] = current;

    try {
      const updated = await apiRequest<CustomerGalleryResponse>(
        `/api/galleries/${gallery.galleryId}/reorder`,
        {
          method: 'PATCH',
          accessToken,
          body: JSON.stringify({ artworkIds: swapped }),
        },
      );
      setGalleries((prev) => prev.map((g) => (g.galleryId === updated.galleryId ? updated : g)));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Reorder failed.');
    }
  };

  const removeItem = async (galleryId: string, artworkId: string) => {
    try {
      const updated = await apiRequest<CustomerGalleryResponse>(
        `/api/galleries/${galleryId}/items/${artworkId}`,
        { method: 'DELETE', accessToken },
      );
      setGalleries((prev) => prev.map((g) => (g.galleryId === updated.galleryId ? updated : g)));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Remove failed.');
    }
  };

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-6 py-10">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-gallery-border pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gallery-accent">
            Personal Collector Curation
          </p>
          <h1 className="mt-1 text-3xl font-semibold text-gallery-ink">My Gallery</h1>
          <p className="mt-1 text-sm text-gallery-muted">
            Organize themed shortlists, reorder favorite artworks, and share read-only links.
          </p>
        </div>
        <Link
          href="/catalog"
          className="rounded-lg bg-gallery-ink px-4 py-2 text-xs font-semibold text-white"
        >
          Browse Catalog to Add Works
        </Link>
      </header>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {statusMessage && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {statusMessage}
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-[300px_1fr]">
        <aside className="space-y-6">
          <form
            onSubmit={(e) => void handleCreateGallery(e)}
            className="space-y-3 rounded-xl border border-gallery-border bg-white p-5 shadow-sm"
          >
            <h2 className="text-sm font-semibold text-gallery-ink">Create New Gallery</h2>
            <input
              type="text"
              required
              minLength={2}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g., Living Room Studies"
              className="w-full rounded-lg border border-gallery-border px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Optional curation note"
              className="w-full rounded-lg border border-gallery-border px-3 py-2 text-xs"
            />
            <select
              value={newVisibility}
              onChange={(e) => setNewVisibility(e.target.value as GalleryVisibility)}
              className="w-full rounded-lg border border-gallery-border px-3 py-1.5 text-xs"
            >
              <option value={GalleryVisibility.PRIVATE}>PRIVATE (Only You)</option>
              <option value={GalleryVisibility.SHARED}>SHARED (Read-Only Link)</option>
            </select>
            <button
              type="submit"
              className="w-full rounded-lg bg-gallery-ink px-4 py-2 text-xs font-semibold text-white"
            >
              Create Gallery
            </button>
          </form>

          <div className="space-y-2 rounded-xl border border-gallery-border bg-white p-4 shadow-sm">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-gallery-muted">
              Your Galleries ({galleries.length})
            </h2>
            {loadingList ? (
              <p className="text-xs text-gallery-muted">Loading...</p>
            ) : galleries.length === 0 ? (
              <p className="text-xs text-gallery-muted">No galleries yet.</p>
            ) : (
              galleries.map((g) => (
                <button
                  key={g.galleryId}
                  type="button"
                  onClick={() => setSelectedId(g.galleryId)}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs ${
                    activeGallery?.galleryId === g.galleryId
                      ? 'bg-gallery-ink font-semibold text-white'
                      : 'hover:bg-stone-100 text-gallery-ink'
                  }`}
                >
                  <span className="truncate">{g.galleryName}</span>
                  <span className="opacity-80">
                    {g.itemCount} · {g.visibility}
                  </span>
                </button>
              ))
            )}
          </div>
        </aside>

        <section>
          {!activeGallery ? (
            <div className="rounded-xl border border-gallery-border bg-white p-10 text-center text-sm text-gallery-muted">
              Select or create a gallery to start curating artworks.
            </div>
          ) : (
            <div className="space-y-5 rounded-xl border border-gallery-border bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-gallery-border pb-4">
                <div>
                  <h2 className="text-xl font-semibold text-gallery-ink">
                    {activeGallery.galleryName}
                  </h2>
                  {activeGallery.description && (
                    <p className="mt-1 text-sm text-gallery-muted">{activeGallery.description}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void toggleVisibility(activeGallery)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      activeGallery.visibility === GalleryVisibility.SHARED
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-stone-100 text-gallery-ink'
                    }`}
                  >
                    {activeGallery.visibility === GalleryVisibility.SHARED
                      ? 'SHARED · Click to Make Private'
                      : 'PRIVATE · Click to Share'}
                  </button>
                </div>
              </div>

              {activeGallery.visibility === GalleryVisibility.SHARED && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs">
                  <span className="text-emerald-900">
                    Public Read-Only Share Link (opens without login):{' '}
                    <code className="font-semibold">
                      /galleries/shared/{activeGallery.shareToken}
                    </code>
                  </span>
                  <Link
                    href={`/galleries/shared/${activeGallery.shareToken}`}
                    className="font-semibold text-emerald-800 underline"
                  >
                    Open Shared View →
                  </Link>
                </div>
              )}

              {activeGallery.items.length === 0 ? (
                <p className="py-8 text-center text-sm text-gallery-muted">
                  This gallery is empty. Use &ldquo;Save to Gallery&rdquo; on any artwork in the{' '}
                  <Link href="/catalog" className="text-gallery-accent underline">
                    Catalog
                  </Link>
                  .
                </p>
              ) : (
                <div className="space-y-3">
                  {activeGallery.items.map((item, idx) => (
                    <div
                      key={item.galleryItemId}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-gallery-border p-4"
                    >
                      <div className="flex items-center gap-4">
                        <div className="h-16 w-20 overflow-hidden rounded bg-stone-100">
                          {item.artwork.media.thumbnailWebpUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.artwork.media.thumbnailWebpUrl}
                              alt={item.artwork.title}
                              draggable={false}
                              className="h-full w-full object-cover select-none"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-[10px] text-gallery-muted">
                              #{idx + 1}
                            </div>
                          )}
                        </div>
                        <div>
                          <Link
                            href={`/artworks/${item.artwork.slug}`}
                            className="font-semibold text-gallery-ink hover:text-gallery-accent"
                          >
                            {item.artwork.title}
                          </Link>
                          <p className="text-xs text-gallery-muted">
                            by {item.artwork.artistName} · $
                            {item.artwork.basePrice.toLocaleString()} {item.artwork.currency}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => void moveItem(activeGallery, idx, -1)}
                          className="rounded border border-gallery-border px-2.5 py-1 disabled:opacity-40"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={idx === activeGallery.items.length - 1}
                          onClick={() => void moveItem(activeGallery, idx, 1)}
                          className="rounded border border-gallery-border px-2.5 py-1 disabled:opacity-40"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeItem(activeGallery.galleryId, item.artworkId)}
                          className="rounded border border-red-200 px-2.5 py-1 text-red-700 hover:bg-red-50"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
