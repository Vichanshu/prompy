/** What each number on the Analytics page means, shown beside it. Keep in step with `context/analytics-plan.md`. */
export const DEFINITIONS = {
  signups: "Accounts created in the range. An account that was deleted later is not counted.",
  verified: "Of the accounts created in the range, those whose email address is confirmed today.",
  methods: "How the accounts created in the range can sign in today. An account with two methods counts in both.",
  published: "Prompts whose first approval was in the range. A later update does not count again.",
  newCreators: "Members whose first prompt ever was published in the range.",
  access: "The prompts published in the range, by whether they are free or paid today.",
  reviews: "Decisions staff made in the range, on new prompts and on updates.",
  reviewTime: "From submission to decision. A decision is left out when its version was submitted again later, because the earlier submission time is not kept.",
  stars: "Stars members added in the range and have not removed since.",
} as const;
