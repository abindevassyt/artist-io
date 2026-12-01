'use client';

import React, { useState } from 'react';

interface ArtworkZoomViewerProps {
  src: string | null;
  title: string;
  medium: string;
  dimensionsCm: string;
}

export function ArtworkZoomViewer({ src, title, medium, dimensionsCm }: ArtworkZoomViewerProps) {
  const [zoom, setZoom] = useState<number>(1);
  const [origin, setOrigin] = useState<{ x: number; y: number }>({ x: 50, y: 50 });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (zoom <= 1) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    setOrigin({ x, y });
  };

  return (
    <div className="space-y-3">
      <div
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        onMouseMove={handleMouseMove}
        style={{ WebkitTouchCallout: 'none', userSelect: 'none' }}
        className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-gallery-border bg-stone-950 select-none"
      >
        {src ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={`${title} — watermarked high-zoom preview`}
              draggable={false}
              style={{
                transform: `scale(${zoom})`,
                transformOrigin: `${origin.x}% ${origin.y}%`,
              }}
              className="pointer-events-none h-full w-full object-contain transition-transform duration-150 select-none"
            />
            {/* Transparent protective overlay prevents direct right-click Save Image As */}
            <div
              onContextMenu={(e) => e.preventDefault()}
              onDragStart={(e) => e.preventDefault()}
              aria-hidden="true"
              className="absolute inset-0 z-20 cursor-crosshair"
            />
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center text-sm text-stone-300">
            <p className="font-semibold">{title}</p>
            <p className="mt-1 text-xs text-stone-400">
              {medium} · {dimensionsCm}
            </p>
          </div>
        )}

        <span className="pointer-events-none absolute bottom-3 left-3 z-30 rounded bg-black/70 px-2.5 py-1 text-[11px] font-medium text-white">
          Watermarked Signed Preview · Raw Saving Disabled
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gallery-border bg-white px-4 py-2.5 text-xs">
        <span className="font-medium text-gallery-muted">
          High-Zoom Inspection: <strong className="text-gallery-ink">{zoom.toFixed(1)}x</strong>
        </span>
        <div className="flex items-center gap-2">
          {[1, 1.5, 2.25, 3.5].map((level) => (
            <button
              key={level}
              type="button"
              onClick={() => setZoom(level)}
              className={`rounded border px-2.5 py-1 font-semibold ${
                zoom === level
                  ? 'border-gallery-ink bg-gallery-ink text-white'
                  : 'border-gallery-border text-gallery-muted hover:text-gallery-ink'
              }`}
            >
              {level}x
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
