import type { PageSeo } from "./metadata";

/**
 * Titles and descriptions for the pages with a fixed address, written around
 * what people search for: a prompt hub, a skills hub, a prompt library, prompt
 * storage, and how to do something with AI. Every claim is true of the site
 * today. Titles stay near 60 characters, descriptions near 155.
 */
export const HOME_SEO: PageSeo = {
  title: "Prompy: AI prompt hub and skills marketplace",
  description:
    "Find, save and share useful AI prompts and skills for study, coding and work. See example output first, then use them in ChatGPT, Claude or Gemini.",
  path: "/",
  keywords: [
    "prompt hub",
    "AI prompt library",
    "prompt marketplace",
    "skills hub",
    "skills marketplace",
    "ChatGPT prompts",
    "Claude prompts",
    "save prompts",
  ],
};

export const EXPLORE_SEO: PageSeo = {
  title: "Explore AI prompts: search the Prompy prompt library",
  description:
    "Search AI prompts by task, subject, tool or language. Every prompt shows example output so you can pick one that works before you copy it.",
  path: "/explore",
};

export const SKILLS_SEO: PageSeo = {
  title: "AI skills hub: reusable skills for AI assistants | Prompy",
  description:
    "Browse reusable skills for AI assistants and coding agents. Each skill lists what it needs, what it does and example output, free to read.",
  path: "/skills",
  keywords: ["skills hub", "skills marketplace", "AI agent skills", "Claude skills"],
};

export const WORKFLOWS_SEO: PageSeo = {
  title: "AI workflows: step-by-step prompt workflows | Prompy",
  description:
    "Multi-step AI workflows that chain prompts into a finished result, with example output at each step. Browse them free on Prompy.",
  path: "/workflows",
};

export const HUBS_SEO: PageSeo = {
  title: "Prompt hubs by subject: study, coding, work | Prompy",
  description:
    "Prompts grouped by the work you need to do. Pick a hub such as study, coding or productivity and browse useful, reviewed prompts.",
  path: "/hubs",
  keywords: ["prompts hub", "prompt categories"],
};

export const TAGS_SEO: PageSeo = {
  title: "Prompt tags and AI tools: find prompts by topic | Prompy",
  description:
    "Browse prompts by topic and by the AI tool they work with, from ChatGPT and Claude to Gemini and more.",
  path: "/tags",
};

export const CREATORS_SEO: PageSeo = {
  title: "Prompt creators on Prompy: who writes the prompts",
  description:
    "Meet the people publishing prompts and skills on Prompy. Follow creators whose work you use and see everything they have shared.",
  path: "/creators",
};

export const PRIVACY_SEO: PageSeo = {
  title: "Privacy on Prompy: what we collect and why",
  description: "What Prompy collects about visitors, what it does not, and how long anything is kept.",
  path: "/privacy",
};
