"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { authClient } from "@/lib/auth-client";
import type { LocalPrompt, PublicationStatus } from "@/lib/domain";
import {
  isLocalPrompt,
  isLocalReport,
  isString,
  readArray,
  storageKeysForUser,
  writeDemo,
  type LocalReport,
} from "@/lib/demo-storage";

type DemoContextValue = {
  ready: boolean;
  signedIn: boolean;
  stars: string[];
  prompts: LocalPrompt[];
  reports: LocalReport[];
  signOut: () => Promise<boolean>;
  toggleStar: (id: string) => boolean;
  savePrompt: (prompt: LocalPrompt) => boolean;
  deletePrompt: (id: string) => void;
  setPromptStatus: (id: string, status: PublicationStatus) => void;
  addReport: (report: LocalReport) => void;
  resolveReport: (id: string) => void;
};

const DemoContext = createContext<DemoContextValue | null>(null);

export function DemoProvider({ children }: { children: React.ReactNode }) {
  const { data: session, isPending } = authClient.useSession();
  const [storageReady, setStorageReady] = useState(false);
  const [storageUserId, setStorageUserId] = useState<string | null>(null);
  const [stars, setStars] = useState<string[]>([]);
  const [prompts, setPrompts] = useState<LocalPrompt[]>([]);
  const [reports, setReports] = useState<LocalReport[]>([]);
  const userId = session?.user.id ?? null;
  const signedIn = Boolean(session?.user);
  const ready =
    storageReady && storageUserId === userId && !isPending;

  useEffect(() => {
    setStorageReady(false);
    if (!userId) {
      setStars([]);
      setPrompts([]);
      setReports([]);
      setStorageUserId(null);
      setStorageReady(true);
      return;
    }

    const keys = storageKeysForUser(userId);
    setStars(readArray(keys.stars, isString));
    setPrompts(readArray(keys.prompts, isLocalPrompt));
    setReports(readArray(keys.reports, isLocalReport));
    setStorageUserId(userId);
    setStorageReady(true);
  }, [userId]);

  const signOut = useCallback(async () => {
    try {
      const result = await authClient.signOut();
      return !result.error;
    } catch {
      return false;
    }
  }, []);

  const toggleStar = useCallback(
    (id: string) => {
      if (!signedIn || !userId) return false;
      const keys = storageKeysForUser(userId);
      setStars((current) => {
        const next = current.includes(id)
          ? current.filter((item) => item !== id)
          : [...current, id];
        writeDemo(keys.stars, next);
        return next;
      });
      return true;
    },
    [signedIn, userId],
  );

  const savePrompt = useCallback(
    (prompt: LocalPrompt) => {
      if (!signedIn || !userId) return false;
      const next = [prompt, ...prompts.filter((item) => item.id !== prompt.id)];
      if (!writeDemo(storageKeysForUser(userId).prompts, next)) return false;
      setPrompts(next);
      return true;
    },
    [signedIn, userId, prompts],
  );

  const deletePrompt = useCallback(
    (id: string) => {
      if (!signedIn || !userId) return;
      setPrompts((current) => {
        const next = current.filter((item) => item.id !== id);
        writeDemo(storageKeysForUser(userId).prompts, next);
        return next;
      });
    },
    [signedIn, userId],
  );

  const setPromptStatus = useCallback(
    (id: string, status: PublicationStatus) => {
      if (!signedIn || !userId) return;
      setPrompts((current) => {
        const next = current.map((item) =>
          item.id === id
            ? { ...item, status, updatedAt: new Date().toISOString() }
            : item,
        );
        writeDemo(storageKeysForUser(userId).prompts, next);
        return next;
      });
    },
    [signedIn, userId],
  );

  const addReport = useCallback(
    (report: LocalReport) => {
      if (!userId) return;
      setReports((current) => {
        const next = [report, ...current];
        writeDemo(storageKeysForUser(userId).reports, next);
        return next;
      });
    },
    [userId],
  );

  const resolveReport = useCallback(
    (id: string) => {
      if (!userId) return;
      setReports((current) => {
        const next = current.map((item) =>
          item.id === id ? { ...item, status: "resolved" as const } : item,
        );
        writeDemo(storageKeysForUser(userId).reports, next);
        return next;
      });
    },
    [userId],
  );

  const value = useMemo(
    () => ({
      ready,
      signedIn,
      stars,
      prompts,
      reports,
      signOut,
      toggleStar,
      savePrompt,
      deletePrompt,
      setPromptStatus,
      addReport,
      resolveReport,
    }),
    [
      ready,
      signedIn,
      stars,
      prompts,
      reports,
      signOut,
      toggleStar,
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
