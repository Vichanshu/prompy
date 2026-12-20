import { indexable } from "@/lib/seo";
import type { Metadata } from "next";
import { connection } from "next/server";
import { collectionOn } from "@/lib/server/analytics/settings";

export const metadata: Metadata = {
  title: "Privacy — Prompy",
  alternates: { canonical: "/privacy" },
  robots: indexable(process.env) ? { index: true, follow: true } : { index: false, follow: false },
};

/** What visit counting collects (issue #108). Keep in step with docs/analytics.md: this is the public promise. */
export default async function PrivacyPage() {
  await connection();
  const on = collectionOn(process.env);
  const contact = process.env.PRIVACY_CONTACT_EMAIL?.trim();
  return (
    <main className="site-shell standard-page privacy-page">
      <div className="page-heading compact">
        <span className="eyebrow">PRIVACY</span>
        <h1>How Prompy counts visits<em>.</em></h1>
        <p>
          Visit counting is {on ? "on" : "off"}. Prompy uses it to see which pages and prompts are useful, and counts in
          its own database. No outside analytics or advertising service receives it.
        </p>
      </div>

      <h2>What is counted</h2>
      <ul>
        <li>Pages shown, as a pattern such as <code>/prompt/[slug]</code>, and which public prompt or hub it was.</li>
        <li>The website or campaign tag a visit came from, the kind of device, browser and system, and the country.</li>
        <li>For signed-in members: searches (not the words you typed), copies, stars, sign-ins, submissions and actions in your private library (not which prompt).</li>
        <li>For each account: the days it was used, where it first came from, and whether it copied someone else&apos;s prompt in its first week.</li>
      </ul>

      <h2>What is never stored</h2>
      <p>IP addresses, full web addresses, search words, prompt text or titles, private prompt ids, email addresses, passwords and payment details.</p>
      <p>
        No analytics cookie is set and nothing is saved in your browser. Your IP address and browser name are turned into a
        code with a random value that changes every day and is deleted the next night, after which the code cannot be
        traced back.
      </p>

      <h2>How long it is kept</h2>
      <ul>
        <li>Individual events: 30 days. A day is kept longer only if adding up its totals failed, until that succeeds.</li>
        <li>The days an account was used: 400 days.</li>
        <li>Where an account came from: as long as the account exists.</li>
        <li>Daily totals, which hold no code or account: without a time limit.</li>
      </ul>

      <h2>How to say no</h2>
      <p>
        Turn on “Do Not Track” or “Global Privacy Control” in your browser and Prompy does not count you. Every page
        still works the same.
      </p>

      <h2>Questions</h2>
      {contact ? <p>Write to <a href={`mailto:${contact}`}>{contact}</a> to ask what is held about your account or to have it deleted.</p>
        : <p>A contact address will be added here before visit counting starts.</p>}
    </main>
  );
}
