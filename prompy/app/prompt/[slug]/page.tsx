import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getSession } from "@/lib/auth/session";
import { promptMetadata } from "@/lib/prompt-detail/metadata";
import { getPromptDetail } from "@/lib/server/prompt-detail";
import { TrackView } from "@/components/analytics/track-page";
import { PromptDetailView } from "@/components/prompt-detail/prompt-detail-view";

type Props = { params: Promise<{ slug: string }> };

/**
 * Rendered for each request and viewer, never prerendered or cached: what the
 * page holds depends on who is signed in and what they bought.
 */
async function load(slug: string) {
  await connection();
  const session = await getSession();
  return getPromptDetail(slug, session?.user.id ?? null);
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
      <TrackView promptId={listed ? detail.id : undefined} />
      <PromptDetailView detail={detail} />
    </>
  );
}
