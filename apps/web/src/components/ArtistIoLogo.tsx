import React from 'react';

export function ArtistIoLogo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg
        width="32"
        height="32"
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="2" y="2" width="44" height="44" rx="11" fill="#1C1917" />
        <rect
          x="7"
          y="7"
          width="34"
          height="34"
          rx="7"
          stroke="#D97706"
          strokeWidth="1.5"
          strokeOpacity="0.75"
        />
        <path
          d="M16 35L24 13L32 35"
          stroke="#FAF8F5"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M18.8 28H29.2" stroke="#D97706" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="34.5" cy="13.5" r="2.7" fill="#D97706" />
      </svg>
      <span className="font-serif text-xl font-bold tracking-tight text-gallery-ink">
        Artist<span className="text-amber-700">.io</span>
      </span>
    </span>
  );
}
