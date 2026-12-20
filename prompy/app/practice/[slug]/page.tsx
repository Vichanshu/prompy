import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPrompt } from "@/lib/catalog";
import { PracticePage } from "@/components/practice-page";
import { TrackView } from "@/components/analytics/track-page";

export const metadata: Metadata = { title: "Practice · Prompy" };

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const prompt = getPrompt(slug);
  if (!prompt || prompt.access !== "free") notFound();
  return (
    <>
      <TrackView />
      <PracticePage prompt={prompt} />
    </>
  );
}
