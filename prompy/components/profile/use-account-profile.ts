"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { OwnProfile } from "@/lib/server/profiles";

/** The header uses the same saved identity as the dashboard, never the OAuth image. */
export function useAccountProfile(userId: string | null) {
  const [saved, setSaved] = useState<{ userId: string; profile: OwnProfile } | null>(null);
  const pending = useRef<AbortController | null>(null);
  const currentUserId = useRef(userId);

  // Update on commit, before a previous account's async save can resume.
  useLayoutEffect(() => {
    currentUserId.current = userId;
  }, [userId]);

  const refreshProfile = useCallback(async () => {
    if (currentUserId.current !== userId) return;
    pending.current?.abort();
    if (!userId) {
      setSaved(null);
      return;
    }
    const request = new AbortController();
    pending.current = request;
    const isCurrent = () =>
      !request.signal.aborted && pending.current === request && currentUserId.current === userId;
    try {
      const response = await fetch("/api/me/profile", { cache: "no-store", signal: request.signal });
      if (!response.ok) {
        if (isCurrent()) setSaved(null);
        return;
      }
      const body = (await response.json()) as { userId?: string; profile?: OwnProfile };
      // A newer refresh or an account change may have happened while reading JSON.
      // The cookie's account may also differ from the cached client session.
      if (isCurrent()) setSaved(body.userId === userId && body.profile ? { userId, profile: body.profile } : null);
    } catch {
      // Profile loading must not prevent opening the menu or signing out.
      if (isCurrent()) setSaved(null);
    }
  }, [userId]);

  useEffect(() => {
    void refreshProfile();
    window.addEventListener("focus", refreshProfile);
    return () => {
      pending.current?.abort();
      window.removeEventListener("focus", refreshProfile);
    };
  }, [refreshProfile]);

  // Hide another account's saved identity immediately, before effect cleanup runs.
  const profile = userId && saved?.userId === userId ? saved.profile : null;
  return { profile, refreshProfile };
}
