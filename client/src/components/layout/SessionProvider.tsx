'use client';
/**
 * Who is using the site: a signed-in user or a guest (no login wall — SRS CR-01).
 * Reads GET /auth/me once; a 401 simply means "guest".
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { useTheme } from './ThemeProvider';
import type { User } from '@/lib/types';

interface Session {
  user: User | null;
  loading: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
  setUser: (user: User | null) => void;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const { setPreference } = useTheme();

  /** Sets the user; a signed-in user's saved appearance follows them to this device. */
  const setUser = useCallback(
    (next: User | null) => {
      setUserState(next);
      if (next?.themePreference) setPreference(next.themePreference);
    },
    [setPreference]
  );

  const refresh = useCallback(async () => {
    try {
      setUser((await api.me()).user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [setUser]);

  useEffect(() => {
    let live = true;
    api
      .me()
      .then(
        ({ user: current }) => live && setUser(current),
        () => live && setUser(null)
      )
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [setUser]);

  const signOut = useCallback(async () => {
    await api.logout().catch(() => {});
    setUser(null);
  }, [setUser]);

  return (
    <SessionContext.Provider value={{ user, loading, refresh, signOut, setUser }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession must be used inside <SessionProvider>');
  return context;
}
