/** Curated themes with automatic membership. Match topic tags on the published
 * revision only. Keep slugs stable; see docs/collections.md before changing rules.
 */
export type CollectionDefinition = {
  slug: string;
  title: string;
  description: string;
  outcome: string;
  topicTags: readonly string[];
};

export const collections: readonly CollectionDefinition[] = [
  {
    slug: "exam-week",
    title: "Exam week, simplified",
    description: "Turn notes into a study plan, test what you know, and find the gaps before exam day.",
    outcome: "Learn, practise, remember",
    topicTags: ["study", "active-recall", "pdf-notes"],
  },
  {
    slug: "clearer-workdays",
    title: "Clearer workdays",
    description: "Make sense of messy notes, organise your day, and turn the next step into something you can act on.",
    outcome: "From loose ends to next steps",
    topicTags: ["productivity", "action-list", "todo", "schedule", "time-blocking", "runbook", "notes-synthesis", "decision-brief", "client-work", "meetings", "message-editing"],
  },
  {
    slug: "build-with-care",
    title: "Build with care",
    description: "Explore web interfaces and review code changes with a clearer brief and a sharper eye.",
    outcome: "Design, build, review",
    topicTags: ["web-development", "frontend-design", "code-review"],
  },
  {
    slug: "create-with-purpose",
    title: "Create with purpose",
    description: "Shape an article, a product story, or a visual campaign around what you want to communicate.",
    outcome: "From an idea to a useful draft",
    topicTags: ["content-planning", "article-outline", "product-messaging", "product-photography", "image-generation", "video-creation", "positioning", "product-validation"],
  },
  {
    slug: "money-in-perspective",
    title: "Money in perspective",
    description: "Structure your financial research, compare assumptions, and prepare better questions before making a decision.",
    outcome: "Research before deciding",
    topicTags: ["finance", "mutual-funds", "investing", "reconciliation"],
  },
  {
    slug: "your-next-opportunity",
    title: "Your next opportunity",
    description: "Practise an interview, strengthen a résumé with real evidence, or try a new skill in a small experiment.",
    outcome: "Prepare for your next move",
    topicTags: ["career", "interviews", "job-application", "resume-bullets", "career-editing", "career-experiment", "skill-exploration"],
  },
];

export const findCollection = (slug: string) => collections.find((collection) => collection.slug === slug);
export const promptCountLabel = (count: number) => `${count.toLocaleString("en-IN")} ${count === 1 ? "prompt" : "prompts"}`;
