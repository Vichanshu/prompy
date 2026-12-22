import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getViewerId } from "@/lib/auth/session";
import { promptJsonLd, promptMetadata } from "@/lib/prompt-detail/metadata";
import { getPromptDetail } from "@/lib/server/prompt-detail";
import { TrackView } from "@/components/analytics/track-page";
import { JsonLdScript } from "@/components/seo/json-ld";
import { PromptDetailView } from "@/components/prompt-detail/prompt-detail-view";

type Props = { params: Promise<{ slug: string }> };

/**
 * Rendered for each request and viewer, never prerendered or cached: what the
 * page holds depends on who is signed in and what they bought.
 */
async function load(slug: string) {
  await connection();
  // An unverified account reads as a guest, so it cannot see more than one.
  return getPromptDetail(slug, await getViewerId());
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const detail = await load((await params).slug);
  return detail ? promptMetadata(detail) : {};
}

export default async function PromptPage({ params }: Props) {
  const detail = await load((await params).slug);
  if (!detail) notFound();
  const listed = detail.status === "published" && detail.visibility === "public";
  return (
    <>
      {listed && <JsonLdScript data={promptJsonLd(detail)} />}
      <TrackView promptId={listed ? detail.id : undefined} />
      <PromptDetailView detail={detail} />
    </>
  );
}
