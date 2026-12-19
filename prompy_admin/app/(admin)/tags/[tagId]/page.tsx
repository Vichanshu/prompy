import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { messageFor } from "@/lib/review/decision";
import { requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { getTag } from "@/lib/server/taxonomy";
import { renameTagAction } from "../actions";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Tag", referrer: "no-referrer" };

const ID = /^[0-9a-f-]{36}$/i;

export default async function TagPage({ params, searchParams }: { params: Promise<{ tagId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "taxonomy.manage")) notFound();
  const { tagId } = await params;
  if (!ID.test(tagId)) notFound();
  const tag = await getTag(tagId);
  if (!tag) notFound();
  const error = messageFor((await searchParams).error, STAFF_ERRORS);
  const hashed = /^u-[0-9a-f]{8}$/.test(tag.slug);

  return (
    <section className="page">
      <p><Link href="/tags" className="link-button">Back to tags</Link></p>
      <span className="eyebrow">TAG</span>
      <h1>{tag.name}</h1>
      <p className="muted">/tags/{tag.slug} · {tag.kind} · {tag.publishedPrompts} published prompt{tag.publishedPrompts === 1 ? "" : "s"}, {tag.revisions} version{tag.revisions === 1 ? "" : "s"}</p>
      {error ? <p role="alert" className="form-error">{error}</p> : null}

      <h2>Fix the display name</h2>
      <p className="muted">
        {hashed ? "This name has no Latin letters, so only capital letters can change." : "Only capital letters, spacing and accents can change (for example Javascript to JavaScript). A different word would make a second tag."}
      </p>
      <form action={renameTagAction} className="form">
        <input type="hidden" name="id" value={tag.tagId} />
        <input type="hidden" name="expected" value={tag.name} />
        <label className="field">
          <span>Name (1 to 40 characters)</span>
          <input type="text" name="name" maxLength={40} defaultValue={tag.name} required />
        </label>
        <SubmitButton>Save name</SubmitButton>
      </form>

      <h2>Delete</h2>
      {tag.revisions === 0 ? (
        <p><Link href={`/tags/${tag.tagId}/delete`} className="link-button">Delete this tag…</Link></p>
      ) : (
        <p className="muted">{tag.revisions} prompt version{tag.revisions === 1 ? " uses" : "s use"} this tag, so it cannot be deleted.</p>
      )}
    </section>
  );
}
