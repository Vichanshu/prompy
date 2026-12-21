import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getSession } from "@/lib/auth/session";
import { copyTarget } from "@/lib/prompt-detail/copy-target";
import { getPromptDetail } from "@/lib/server/prompt-detail";
import { PracticePage, type PracticeVersion } from "@/components/practice-page";
import { TrackView } from "@/components/analytics/track-page";

/**
 * Fill in a prompt's placeholders. Rendered per request and viewer: the prompt
 * comes from getPromptDetail, which decides access before reading any text, so
 * a locked paid prompt has no text here and answers 404.
 */
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  await connection();
  const session = await getSession();
  const detail = await getPromptDetail(slug, session?.user.id ?? null);
  if (!detail || detail.locked) notFound();

  const versions: PracticeVersion[] = detail.versions.flatMap((version) =>
    version.locked
      ? []
      : [
          {
            key: version.key,
            modelName: version.modelName,
            text: version.text,
            // Counts like a copy on the prompt page: by id when listed, as a library copy for the owner.
            target: copyTarget(detail, version.key === "main" ? "main" : "variant"),
          },
        ],
  );
  if (!versions.length) notFound();

  const listed = detail.status === "published" && detail.visibility === "public";
  return (
    <>
      <TrackView promptId={listed ? detail.id : undefined} />
      <PracticePage slug={detail.slug} title={detail.title} versions={versions} />
    </>
  );
}
