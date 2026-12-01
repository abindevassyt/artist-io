'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type {
  AuthenticatedUser,
  AuthResponse,
  LoginInput,
  RegisterArtistInput,
  RegisterCustomerInput,
  UpdateArtistOnboardingInput,
} from '@art-gallery/shared';
import { apiRequest } from '@/lib/api-client';

interface AuthContextValue {
  user: AuthenticatedUser | null;
  accessToken: string | null;
  isLoading: boolean;
  login: (input: LoginInput) => Promise<AuthResponse>;
  registerCustomer: (input: RegisterCustomerInput) => Promise<AuthResponse>;
  registerArtist: (input: RegisterArtistInput) => Promise<AuthResponse>;
  updateArtistOnboarding: (input: UpdateArtistOnboardingInput) => Promise<AuthenticatedUser>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<AuthResponse | null>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const applySession = useCallback((session: AuthResponse) => {
    setAccessToken(session.accessToken);
    setUser(session.user);
  }, []);

  const refreshSession = useCallback(async (): Promise<AuthResponse | null> => {
    try {
      const session = await apiRequest<AuthResponse>('/api/auth/refresh', {
        method: 'POST',
      });
      applySession(session);
      return session;
    } catch {
      setAccessToken(null);
      setUser(null);
      return null;
    }
  }, [applySession]);

  useEffect(() => {
    let active = true;
    (async () => {
      await refreshSession();
      if (active) setIsLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [refreshSession]);

  const login = useCallback(
    async (input: LoginInput): Promise<AuthResponse> => {
      const session = await apiRequest<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      applySession(session);
      return session;
    },
    [applySession],
  );

  const registerCustomer = useCallback(
    async (input: RegisterCustomerInput): Promise<AuthResponse> => {
      const session = await apiRequest<AuthResponse>('/api/auth/register/customer', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      applySession(session);
      return session;
    },
    [applySession],
  );

  const registerArtist = useCallback(
    async (input: RegisterArtistInput): Promise<AuthResponse> => {
      const session = await apiRequest<AuthResponse>('/api/auth/register/artist', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      applySession(session);
      return session;
    },
    [applySession],
  );

  const updateArtistOnboarding = useCallback(
    async (input: UpdateArtistOnboardingInput): Promise<AuthenticatedUser> => {
      const updated = await apiRequest<AuthenticatedUser>('/api/auth/artist/onboarding', {
        method: 'PATCH',
        accessToken,
        body: JSON.stringify(input),
      });
      setUser(updated);
      return updated;
    },
    [accessToken],
  );

  const logout = useCallback(async (): Promise<void> => {
    try {
      if (accessToken) {
        await apiRequest('/api/auth/logout', {
          method: 'POST',
          accessToken,
        });
      }
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }, [accessToken]);

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        isLoading,
        login,
        registerCustomer,
        registerArtist,
        updateArtistOnboarding,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
