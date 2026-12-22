"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ImageIcon, LockKeyhole, LogOut, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { AvatarPicker } from "@/components/profile/avatar-picker";
import { checkHandle, HANDLE_COOLDOWN_DAYS } from "@/lib/profiles/handle";
import { creatorHref } from "@/lib/profiles/links";
import { formatDate } from "@/lib/profiles/dates";
import type { OwnProfile } from "@/lib/server/profiles";
import { authClient } from "@/lib/auth/client";
import { useDemo } from "@/components/providers/demo-provider";

type SessionRow = {
  token: string;
  userAgent?: string | null;
  ipAddress?: string | null;
  updatedAt: Date | string;
};

export function SettingsPage({
  email,
  profile: initial,
  googleEnabled,
  githubEnabled,
}: {
  email: string;
  profile: OwnProfile;
  googleEnabled: boolean;
  githubEnabled: boolean;
}) {
  const router = useRouter();
  const { signOut, refreshProfile } = useDemo();
  const { data: current } = authClient.useSession();
  const [displayName, setDisplayName] = useState(initial.displayName);
  const [bio, setBio] = useState(initial.bio);
  const [handle, setHandle] = useState(initial.handle);
  const [savedHandle, setSavedHandle] = useState(initial.handle);
  const [handleLockedUntil, setHandleLockedUntil] = useState(initial.handleLockedUntil);
  const [saving, setSaving] = useState(false);
  // The lock is derived from its deadline and ends by itself, without a reload.
  const [now, setNow] = useState(() => Date.now());
  const lockEndsAt = handleLockedUntil ? new Date(handleLockedUntil).getTime() : 0;
  const handleLocked = lockEndsAt > now;
  useEffect(() => {
    if (!handleLocked) return;
    // setTimeout caps at about 24.8 days; a later tick re-arms the timer.
    const wait = Math.min(lockEndsAt - Date.now() + 50, 2_000_000_000);
    const timer = setTimeout(() => setNow(Date.now()), Math.max(wait, 0));
    return () => clearTimeout(timer);
  }, [handleLocked, lockEndsAt, now]);
  const handleCheck = checkHandle(handle, { official: initial.official });
  const handleChanged = handle.trim().toLowerCase() !== savedHandle.toLowerCase();
  const [profileMsg, setProfileMsg] = useState("");
  const [profileErr, setProfileErr] = useState("");
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [accounts, setAccounts] = useState<string[]>([]);
  const [msg, setMsg] = useState("");

  const load = async () => {
    const [list, linked] = await Promise.all([
      authClient.listSessions(),
      authClient.listAccounts(),
    ]);
    setSessions((list.data ?? []) as SessionRow[]);
    setAccounts((linked.data ?? []).map((account) => account.providerId));
  };
  useEffect(() => {
    void load();
  }, []);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    // One save at a time, so an older response can never overwrite a newer one.
    if (saving) return;
    setProfileMsg("");
    setProfileErr("");
    if (handleChanged && !handleCheck.ok) return setProfileErr(handleCheck.reason);
    const payload: Record<string, string> = { displayName: displayName.trim(), bio: bio.trim() };
    if (handleChanged && handleCheck.ok) payload.handle = handleCheck.handle;
    setSaving(true);
    try {
      const response = await fetch("/api/me/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).catch(() => null);
      const body = (await response?.json().catch(() => null)) as { profile?: OwnProfile; error?: string } | null;
      if (response?.ok && body?.profile) {
        setSavedHandle(body.profile.handle);
        setHandle(body.profile.handle);
        setHandleLockedUntil(body.profile.handleLockedUntil);
        setProfileMsg("Profile saved.");
        void refreshProfile();
        router.refresh();
      } else setProfileErr(body?.error ?? "Could not save your profile.");
    } finally {
      setSaving(false);
    }
  }

  async function leave() {
    await signOut();
    router.replace("/");
    router.refresh();
  }

  async function revoke(token: string) {
    await authClient.revokeSession({ token });
    setMsg("Session signed out.");
    await load();
  }

  async function revokeOthers() {
    await authClient.revokeOtherSessions();
    setMsg("Signed out of all other devices.");
    await load();
  }

  return (
    <main className="site-shell standard-page settings-page">
      <div className="page-heading compact">
        <span className="eyebrow">YOUR ACCOUNT</span>
        <h1>
          Account settings<em>.</em>
        </h1>
        <p>Signed in as {email}.</p>
      </div>
      <div className="settings-grid">
        <section className="form-card">
          <UserRound size={24} />
          <h2>Public profile</h2>
          <p>
            Shown on prompts you publish and on <Link href={creatorHref(savedHandle)} className="inline-link">your profile</Link>.
            Your email is never shown.
          </p>
          <form className="auth-form" onSubmit={saveProfile} style={{ marginTop: 0 }}>
            <label>
              Username
              <input
                value={handle}
                maxLength={31}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                disabled={handleLocked || saving}
                aria-describedby="handle-hint"
                aria-invalid={handleChanged && !handleCheck.ok}
                onChange={(event) => setHandle(event.target.value)}
              />
            </label>
            <p id="handle-hint" className="field-hint">
              {handleLocked && handleLockedUntil
                ? `You can change your username again on ${formatDate(handleLockedUntil, "longDay")}.`
                : handleChanged && !handleCheck.ok
                  ? handleCheck.reason
                  : `Your profile is /creator/${handleCheck.ok ? handleCheck.handle : savedHandle}. You can change it once every ${HANDLE_COOLDOWN_DAYS} days; old links stop working.`}
            </p>
            <label>
              Display name
              <input
                value={displayName}
                maxLength={60}
                required
                onChange={(event) => setDisplayName(event.target.value)}
              />
            </label>
            <label>
              About
              <textarea value={bio} maxLength={280} rows={4} onChange={(event) => setBio(event.target.value)} />
            </label>
            {profileErr && (
              <p role="alert" className="form-error">
                {profileErr}
              </p>
            )}
            {profileMsg && (
              <p role="status" className="success-text">
                {profileMsg}
              </p>
            )}
            <button type="submit" className="button button-dark" disabled={saving} aria-busy={saving}>
              {saving ? "Saving…" : "Save profile"}
            </button>
          </form>
        </section>
        <section className="form-card">
          <ImageIcon size={24} />
          <h2>Avatar</h2>
          <p>Everyone starts with a generated voxel avatar that stays the same until you change it.</p>
          <AvatarPicker name={displayName || initial.displayName} initial={initial.avatar} uploadEnabled={initial.uploadEnabled} onChange={() => void refreshProfile()} />
        </section>
        <section className="form-card">
          <LockKeyhole size={24} />
          <h2>Security</h2>
          <p>
            Sign-in methods: {accounts.length ? accounts.map((id) => ({ credential: "email and password", google: "Google", github: "GitHub" })[id] ?? id).join(", ") : "…"}.
          </p>
          {googleEnabled && !accounts.includes("google") && (
            <button
              type="button"
              className="button button-outline"
              onClick={() =>
                void authClient.linkSocial({ provider: "google", callbackURL: "/settings" })
              }
            >
              Link Google account
            </button>
          )}
          {githubEnabled && !accounts.includes("github") && (
            <button
              type="button"
              className="button button-outline"
              onClick={() =>
                void authClient.linkSocial({ provider: "github", callbackURL: "/settings" })
              }
            >
              Link GitHub account
            </button>
          )}
          <h3 style={{ margin: "8px 0 0", fontSize: 14 }}>Active sessions</h3>
          {msg && (
            <p role="status" className="success-text">
              {msg}
            </p>
          )}
          <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 8 }}>
            {sessions.map((item) => (
              <li key={item.token} style={{ fontSize: 12, display: "flex", justifyContent: "space-between", gap: 10 }}>
                <span>
                  {(item.userAgent ?? "Unknown device").slice(0, 60)}
                  {item.token === current?.session.token && " (this device)"}
                </span>
                {item.token !== current?.session.token && (
                  <button type="button" className="text-link" onClick={() => void revoke(item.token)}>
                    Sign out
                  </button>
                )}
              </li>
            ))}
          </ul>
          {sessions.length > 1 && (
            <button type="button" className="button button-outline" onClick={() => void revokeOthers()}>
              Sign out other devices
            </button>
          )}
          <button type="button" className="button button-dark" onClick={() => void leave()}>
            <LogOut size={16} /> Sign out
          </button>
        </section>
      </div>
    </main>
  );
}
