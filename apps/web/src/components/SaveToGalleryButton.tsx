'use client';

import Link from 'next/link';
import React, { useState } from 'react';
import type { CustomerGalleryResponse } from '@art-gallery/shared';
import { UserRole } from '@art-gallery/shared';
import { useAuth } from '@/components/AuthProvider';
import { ApiRequestError, apiRequest } from '@/lib/api-client';

interface SaveToGalleryButtonProps {
  artworkId: string;
}

export function SaveToGalleryButton({ artworkId }: SaveToGalleryButtonProps) {
  const { user, accessToken } = useAuth();
  const [open, setOpen] = useState(false);
  const [galleries, setGalleries] = useState<CustomerGalleryResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [newGalleryName, setNewGalleryName] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (user && user.role !== UserRole.CUSTOMER) {
    return null;
  }

  const loadGalleries = async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<CustomerGalleryResponse[]>('/api/galleries', {
        accessToken,
      });
      setGalleries(data);
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.details.join(' ') : 'Could not load galleries.',
      );
    } finally {
      setLoading(false);
    }
  };

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next && accessToken) {
      void loadGalleries();
    }
  };

  const toggleItemInGallery = async (gallery: CustomerGalleryResponse) => {
    if (!accessToken) return;
    const isSaved = gallery.items.some((item) => item.artworkId === artworkId);
    setError(null);
    try {
      const updated = isSaved
        ? await apiRequest<CustomerGalleryResponse>(
            `/api/galleries/${gallery.galleryId}/items/${artworkId}`,
            { method: 'DELETE', accessToken },
          )
        : await apiRequest<CustomerGalleryResponse>(`/api/galleries/${gallery.galleryId}/items`, {
            method: 'POST',
            accessToken,
            body: JSON.stringify({ artworkId }),
          });

      setGalleries((prev) => prev.map((g) => (g.galleryId === updated.galleryId ? updated : g)));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Action failed.');
    }
  };

  const createAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || newGalleryName.trim().length < 2) return;
    setError(null);
    try {
      const created = await apiRequest<CustomerGalleryResponse>('/api/galleries', {
        method: 'POST',
        accessToken,
        body: JSON.stringify({ galleryName: newGalleryName.trim() }),
      });
      const withItem = await apiRequest<CustomerGalleryResponse>(
        `/api/galleries/${created.galleryId}/items`,
        {
          method: 'POST',
          accessToken,
          body: JSON.stringify({ artworkId }),
        },
      );
      setGalleries((prev) => [withItem, ...prev]);
      setNewGalleryName('');
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.details.join(' ') : 'Could not create gallery.',
      );
    }
  };

  const savedCount = galleries.filter((g) =>
    g.items.some((item) => item.artworkId === artworkId),
  ).length;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={toggleOpen}
        className="rounded-md border border-gallery-border px-2.5 py-1 text-xs font-medium text-gallery-ink hover:bg-stone-100"
      >
        {savedCount > 0 ? `Saved (${savedCount})` : 'Save to Gallery'}
      </button>

      {open && (
        <div className="absolute right-0 z-30 mt-2 w-64 rounded-xl border border-gallery-border bg-white p-3 text-xs shadow-lg">
          {!user ? (
            <div className="space-y-2">
              <p className="text-gallery-muted">
                Sign in with a Collector account to save artworks to personal galleries.
              </p>
              <Link
                href="/login"
                className="inline-block rounded bg-gallery-ink px-3 py-1.5 font-semibold text-white"
              >
                Sign In
              </Link>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between border-b border-gallery-border pb-1.5">
                <span className="font-semibold text-gallery-ink">My Galleries</span>
                <Link href="/my-gallery" className="text-gallery-accent hover:underline">
                  Manage
                </Link>
              </div>

              {error && <p className="text-red-600">{error}</p>}

              {loading ? (
                <p className="text-gallery-muted">Loading...</p>
              ) : galleries.length === 0 ? (
                <p className="text-gallery-muted">No galleries yet. Create one below.</p>
              ) : (
                <div className="max-h-36 space-y-1 overflow-y-auto">
                  {galleries.map((g) => {
                    const checked = g.items.some((i) => i.artworkId === artworkId);
                    return (
                      <button
                        key={g.galleryId}
                        type="button"
                        onClick={() => void toggleItemInGallery(g)}
                        className="flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-stone-100"
                      >
                        <span className="truncate font-medium text-gallery-ink">
                          {g.galleryName}
                        </span>
                        <span className={checked ? 'font-bold text-emerald-700' : 'text-stone-400'}>
                          {checked ? '✓ Saved' : '+ Add'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <form onSubmit={(e) => void createAndSave(e)} className="flex gap-1.5 pt-1">
                <input
                  type="text"
                  value={newGalleryName}
                  onChange={(e) => setNewGalleryName(e.target.value)}
                  placeholder="New gallery name..."
                  className="w-full rounded border border-gallery-border px-2 py-1 text-xs"
                />
                <button
                  type="submit"
                  className="rounded bg-gallery-ink px-2.5 py-1 font-semibold text-white"
                >
                  Create
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
