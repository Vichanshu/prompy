import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { getPromptDetail } from "@/lib/server/prompt-detail";
import { PromptDetailView } from "@/components/prompt-detail/prompt-detail-view";

type Props = { params: Promise<{ slug: string }> };

async function load(slug: string) {
  const session = await getSession();
  return getPromptDetail(slug, session?.user.id ?? null);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const detail = await load((await params).slug);
  // Title and summary are public metadata; prompt text never goes into metadata.
  return detail ? { title: `${detail.title} · Prompy`, description: detail.summary } : {};
}

export default async function PromptPage({ params }: Props) {
  const detail = await load((await params).slug);
  if (!detail) notFound();
  return <PromptDetailView detail={detail} />;
}
