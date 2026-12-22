"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { authClient } from "@/lib/auth/client";
import { useAccountProfile } from "@/components/profile/use-account-profile";
import type { LocalPrompt, PublicationStatus } from "@/lib/domain";
import {
  isLocalPrompt,
  readArray,
  storageKeys,
  writeDemo,
} from "@/lib/demo-storage";

export type AccountUser = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
  role?: string | null;
};

/**
 * Account state comes from the real Better Auth session (HTTP-only cookie).
 * Stars and reports are real now (stored in Postgres); their old browser-only
 * lists are deleted on mount.
 */
type DemoContextValue = {
  ready: boolean;
  /** Signed in with a verified email. */
  signedIn: boolean;
  user: AccountUser | null;
  profile: ReturnType<typeof useAccountProfile>["profile"];
  refreshProfile: () => Promise<void>;
  prompts: LocalPrompt[];
  signOut: () => Promise<void>;
  savePrompt: (prompt: LocalPrompt) => boolean;
  deletePrompt: (id: string) => void;
  setPromptStatus: (id: string, status: PublicationStatus) => void;
};

const DemoContext = createContext<DemoContextValue | null>(null);

export function DemoProvider({ children }: { children: React.ReactNode }) {
  const [storageReady, setStorageReady] = useState(false);
  const { data: session, isPending } = authClient.useSession();
  const user = (session?.user as AccountUser | undefined) ?? null;
  const signedIn = Boolean(user?.emailVerified);
  const { profile, refreshProfile } = useAccountProfile(signedIn && user ? user.id : null);
  const ready = storageReady && !isPending;
  const [prompts, setPrompts] = useState<LocalPrompt[]>([]);

  useEffect(() => {
    try {
      // The old demo "signed in" flag is no longer used.
      localStorage.removeItem(storageKeys.account);
      // Browser-only demo stars and reports were never real; they are not imported.
      localStorage.removeItem(storageKeys.legacyStars);
      localStorage.removeItem(storageKeys.legacyReports);
    } catch {
      // storage unavailable
    }
    setPrompts(readArray(storageKeys.prompts, isLocalPrompt));
    setStorageReady(true);
  }, []);

  const signOut = useCallback(async () => {
    await authClient.signOut();
  }, []);

  const savePrompt = useCallback(
    (prompt: LocalPrompt) => {
      if (!signedIn) return false;
      const next = [prompt, ...prompts.filter((item) => item.id !== prompt.id)];
      if (!writeDemo(storageKeys.prompts, next)) return false;
      setPrompts(next);
      return true;
    },
    [signedIn, prompts],
  );

  const deletePrompt = useCallback((id: string) => {
    setPrompts((current) => {
      const next = current.filter((item) => item.id !== id);
      writeDemo(storageKeys.prompts, next);
      return next;
    });
  }, []);

  const setPromptStatus = useCallback(
    (id: string, status: PublicationStatus) => {
      setPrompts((current) => {
        const next = current.map((item) =>
          item.id === id
            ? { ...item, status, updatedAt: new Date().toISOString() }
            : item,
        );
        writeDemo(storageKeys.prompts, next);
        return next;
      });
    },
    [],
  );

  const value = useMemo(
    () => ({
      ready,
      signedIn,
      user,
      profile,
      refreshProfile,
      prompts,
      signOut,
      savePrompt,
      deletePrompt,
      setPromptStatus,
    }),
    [
      ready,
      signedIn,
      user,
      profile,
      refreshProfile,
      prompts,
      signOut,
      savePrompt,
      deletePrompt,
      setPromptStatus,
    ],
  );

  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}

export function useDemo() {
  const context = useContext(DemoContext);
  if (!context) throw new Error("useDemo must be used within DemoProvider");
  return context;
}
