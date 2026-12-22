"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { OwnProfile } from "@/lib/server/profiles";

/** The header uses the same saved identity as the dashboard, never the OAuth image. */
export function useAccountProfile(userId: string | null) {
  const [saved, setSaved] = useState<{ userId: string; profile: OwnProfile } | null>(null);
  const pending = useRef<AbortController | null>(null);

  const refreshProfile = useCallback(async () => {
    pending.current?.abort();
    if (!userId) {
      setSaved(null);
      return;
    }
    const request = new AbortController();
    pending.current = request;
    try {
      const response = await fetch("/api/me/profile", { cache: "no-store", signal: request.signal });
      if (!response.ok) return;
      const body = (await response.json()) as { profile?: OwnProfile };
      // A newer refresh or an account change may have happened while reading JSON.
      if (!request.signal.aborted && body.profile) setSaved({ userId, profile: body.profile });
    } catch {
      // Profile loading must not prevent opening the menu or signing out.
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
