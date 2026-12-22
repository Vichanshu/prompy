import { connection } from "next/server";
import { llmsText } from "@/lib/seo/llms";
import { indexable } from "@/lib/seo/site";

/** A plain-text summary of the site for AI assistants and crawlers. */
export async function GET() {
  await connection();
  const body = indexable(process.env) ? llmsText(process.env) : "# Prompy\n\nThis deployment is not public.\n";
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
