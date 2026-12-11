"use client";

import Link from "next/link";
import { ArrowRight, LockKeyhole, UserRound } from "lucide-react";
import { useDemo } from "@/components/providers/demo-provider";

export function SettingsPage() {
  const { ready, signedIn, signOut } = useDemo();
  return (
    <main className="site-shell standard-page settings-page">
      <div className="page-heading compact">
        <span className="eyebrow">YOUR ACCOUNT / PROTOTYPE</span>
        <h1>
          Account settings<em>.</em>
        </h1>
        <p>
          Your Prompy identity is managed by Better Auth. Saved prompts and
          drafts are still stored locally in this prototype.
        </p>
      </div>
      <div className="settings-grid">
        <section className="form-card">
          <UserRound size={24} />
          <h2>Profile</h2>
          <p>
            {!ready
              ? "Loading…"
              : signedIn
                ? "You are signed in. Public author attribution and synchronized prompt storage are not connected yet."
                : "You are browsing as a visitor."}
          </p>
          {signedIn ? (
            <button
              type="button"
              className="button button-outline"
              onClick={signOut}
            >
              Sign out
            </button>
          ) : (
            <Link href="/auth" className="button button-dark">
              Sign in <ArrowRight size={16} />
            </Link>
          )}
        </section>
        <section className="form-card">
          <LockKeyhole size={24} />
          <h2>Privacy & access</h2>
          <p>
            Private prompts, stars, and draft submissions currently live in this
            browser only. They are not synchronized, backed up, or protected by
            a real account. Paid prompts remain locked because payments and
            entitlements are not connected.
          </p>
          <p>Do not enter confidential information in this prototype.</p>
        </section>
      </div>
    </main>
  );
}
