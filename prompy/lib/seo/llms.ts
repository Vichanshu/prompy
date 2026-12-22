import { absoluteUrl } from "./site";

type Env = Record<string, string | undefined>;

/** What the llms.txt file says: what Prompy is and where the public pages are. No prompt text. */
export function llmsText(env: Env): string {
  const at = (path: string) => absoluteUrl(env, path);
  return [
    "# Prompy",
    "",
    "> Prompy is a hub for useful AI prompts, skills and workflows for study, coding, work and everyday life. People browse and search it freely, save prompts to their own library, and share their own. Every prompt shows example output so you can see what it produces before you use it.",
    "",
    "Free prompts show their opening half to visitors; signing up (free) shows the whole prompt. Paid prompts show a public preview and example output only.",
    "",
    "## Browse",
    `- [Explore all prompts](${at("/explore")}): search and filter the whole library`,
    `- [Skills hub](${at("/skills")}): reusable skills for AI assistants and coding agents`,
    `- [Workflows](${at("/workflows")}): step by step prompt workflows`,
    `- [Hubs](${at("/hubs")}): prompts grouped by subject`,
    `- [Tags](${at("/tags")}): prompts by topic and AI tool`,
    `- [Creators](${at("/creators")}): who publishes on Prompy`,
    "",
    "## Policies",
    `- [Privacy](${at("/privacy")})`,
    "",
  ].join("\n");
}
