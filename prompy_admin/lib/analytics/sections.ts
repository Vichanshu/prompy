/** The metrics each analytics page reads, which is also what its CSV export holds (issue #107). */
export const SECTIONS = {
  overview: ["page_views", "visitors", "searches", "prompt_copies", "submissions"],
  acquisition: ["page_views", "visitors", "sessions", "timed_sessions", "timed_session_seconds"],
  engagement: ["sign_ins", "signups", "active_members_1", "active_members_7", "active_members_30", "returning_members",
    "activation_members", "activated_members", "retention_members", "retained_members"],
  discovery: ["searches", "text_searches", "text_searches_empty", "searches_opened", "hub_views", "prompt_views"],
  prompts: ["prompt_views", "prompt_copies", "stars_added", "stars_removed", "prompt_viewers", "prompt_viewers_copied",
    "prompt_viewers_starred", "library_actions"],
  health: ["client_errors", "server_errors", "vital_p75", "vital_samples"],
} as const satisfies Record<string, readonly string[]>;

export type Section = keyof typeof SECTIONS;
export const SECTION_NAMES = Object.keys(SECTIONS) as [Section, ...Section[]];

export const VITALS = [
  { key: "lcp", name: "Largest paint (LCP)" }, { key: "inp", name: "Response to input (INP)" },
  { key: "cls", name: "Layout shift (CLS)" }, { key: "fcp", name: "First paint (FCP)" }, { key: "ttfb", name: "First byte (TTFB)" },
] as const;
