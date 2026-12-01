'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { UserRole } from '@art-gallery/shared';
import { ArtistIoLogo } from './ArtistIoLogo';
import { useAuth } from './AuthProvider';

export function Navbar() {
  const { user, logout, isLoading } = useAuth();
  const router = useRouter();

  const handleLogout = async () => {
    await logout();
    router.push('/login');
  };

  return (
    <nav className="border-b border-gallery-border bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
        <Link href="/" className="flex items-center">
          <ArtistIoLogo />
        </Link>

        <div className="flex flex-wrap items-center gap-4 text-sm">
          <Link href="/catalog" className="font-medium text-gallery-ink hover:text-gallery-accent">
            Catalog
          </Link>
          {!isLoading && user ? (
            <>
              <Link
                href="/account"
                className="font-medium text-gallery-ink hover:text-gallery-accent"
              >
                Account ({user.role})
              </Link>
              {user.role === UserRole.CUSTOMER && (
                <>
                  <Link
                    href="/my-gallery"
                    className="font-medium text-gallery-ink hover:text-gallery-accent"
                  >
                    My Gallery
                  </Link>
                  <Link
                    href="/cart"
                    className="font-medium text-gallery-ink hover:text-gallery-accent"
                  >
                    Cart
                  </Link>
                  <Link
                    href="/orders"
                    className="font-medium text-gallery-ink hover:text-gallery-accent"
                  >
                    Orders
                  </Link>
                </>
              )}
              {user.role === UserRole.ARTIST && (
                <>
                  <Link
                    href="/artist/dashboard"
                    className="font-medium text-gallery-ink hover:text-gallery-accent"
                  >
                    Dashboard
                  </Link>
                  <Link
                    href="/artist/upload"
                    className="font-medium text-gallery-ink hover:text-gallery-accent"
                  >
                    Upload Artwork
                  </Link>
                  <Link
                    href="/artist/onboarding"
                    className="font-medium text-gallery-ink hover:text-gallery-accent"
                  >
                    Artist Onboarding
                  </Link>
                  <Link
                    href="/artist/escrow"
                    className="font-medium text-gallery-ink hover:text-gallery-accent"
                  >
                    Escrow Ledger
                  </Link>
                  <Link
                    href="/artist/shipping"
                    className="font-medium text-gallery-ink hover:text-gallery-accent"
                  >
                    Shipping
                  </Link>
                </>
              )}
              {user.role === UserRole.ADMIN && (
                <Link
                  href="/admin"
                  className="font-medium text-gallery-ink hover:text-gallery-accent"
                >
                  Admin Portal
                </Link>
              )}
              <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-gallery-muted">
                KYC: {user.kycStatus}
              </span>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="rounded-md border border-gallery-border px-3 py-1.5 text-xs font-medium text-gallery-ink hover:bg-stone-100"
              >
                Sign Out
              </button>
            </>
          ) : (
            <>
              <Link
                href="/register/customer"
                className="font-medium text-gallery-muted hover:text-gallery-ink"
              >
                Collector Sign Up
              </Link>
              <Link
                href="/register/artist"
                className="font-medium text-gallery-muted hover:text-gallery-ink"
              >
                Artist Membership
              </Link>
              <Link
                href="/login"
                className="rounded-md bg-gallery-ink px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-stone-800"
              >
                Sign In
              </Link>
            </>
          )}
        </div>
      </div>
    </nav>
  );
}
