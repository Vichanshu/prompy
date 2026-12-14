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
import type { LocalPrompt, PublicationStatus } from "@/lib/domain";
import {
  isLocalPrompt,
  isLocalReport,
  readArray,
  storageKeys,
  writeDemo,
  type LocalReport,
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
 * Prompts and reports are still browser-local demo data until their server
 * APIs land; they are kept per browser, not per account. Stars are real now
 * (PUT/DELETE /api/me/stars/:promptId); the old browser-only list is deleted.
 */
type DemoContextValue = {
  ready: boolean;
  /** Signed in with a verified email. */
  signedIn: boolean;
  user: AccountUser | null;
  prompts: LocalPrompt[];
  reports: LocalReport[];
  signOut: () => Promise<void>;
  savePrompt: (prompt: LocalPrompt) => boolean;
  deletePrompt: (id: string) => void;
  setPromptStatus: (id: string, status: PublicationStatus) => void;
  addReport: (report: LocalReport) => void;
  resolveReport: (id: string) => void;
};

const DemoContext = createContext<DemoContextValue | null>(null);

export function DemoProvider({ children }: { children: React.ReactNode }) {
  const [storageReady, setStorageReady] = useState(false);
  const { data: session, isPending } = authClient.useSession();
  const user = (session?.user as AccountUser | undefined) ?? null;
  const signedIn = Boolean(user?.emailVerified);
  const ready = storageReady && !isPending;
  const [prompts, setPrompts] = useState<LocalPrompt[]>([]);
  const [reports, setReports] = useState<LocalReport[]>([]);

  useEffect(() => {
    try {
      // The old demo "signed in" flag is no longer used.
      localStorage.removeItem(storageKeys.account);
      // Browser-only demo stars were never real stars; they are not imported.
      localStorage.removeItem(storageKeys.legacyStars);
    } catch {
      // storage unavailable
    }
    setPrompts(readArray(storageKeys.prompts, isLocalPrompt));
    setReports(readArray(storageKeys.reports, isLocalReport));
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

  const addReport = useCallback((report: LocalReport) => {
    setReports((current) => {
      const next = [report, ...current];
      writeDemo(storageKeys.reports, next);
      return next;
    });
  }, []);

  const resolveReport = useCallback((id: string) => {
    setReports((current) => {
      const next = current.map((item) =>
        item.id === id ? { ...item, status: "resolved" as const } : item,
      );
      writeDemo(storageKeys.reports, next);
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({
      ready,
      signedIn,
      user,
      prompts,
      reports,
      signOut,
      savePrompt,
      deletePrompt,
      setPromptStatus,
      addReport,
      resolveReport,
    }),
    [
      ready,
      signedIn,
      user,
      prompts,
      reports,
      signOut,
      savePrompt,
      deletePrompt,
      setPromptStatus,
      addReport,
      resolveReport,
    ],
  );

  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}

export function useDemo() {
  const context = useContext(DemoContext);
  if (!context) throw new Error("useDemo must be used within DemoProvider");
  return context;
}
