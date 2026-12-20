import type { Creator, Hub, PublicPrompt } from "./domain";

export const hubs: Hub[] = [
  {
    slug: "students",
    name: "Students & education",
    description: "Make hard material easier to understand and remember.",
    image: "/images/hub-students.webp",
  },
  {
    slug: "accounting",
    name: "Accounting & CA",
    description:
      "Structure analysis, reconciliation, and client communication.",
    image: "/images/hub-accounting.webp",
  },
  {
    slug: "work",
    name: "Work & productivity",
    description: "Turn busy days into clear next steps.",
    image: "/images/hub-work.webp",
  },
  {
    slug: "writing",
    name: "Writing & communication",
    description: "Write with purpose and a voice of your own.",
    image: "/images/hub-writing.webp",
  },
  {
    slug: "careers",
    name: "Careers & interviews",
    description: "Prepare for the next opportunity with confidence.",
    image: "/images/hub-careers.webp",
  },
  {
    slug: "business",
    name: "Business & marketing",
    description: "Explore ideas, customers, positioning, and campaigns.",
    image: "/images/hub-business.webp",
  },
  {
    slug: "coding",
    name: "Coding & technology",
    description: "Plan, build, debug, and review software.",
    image: "/images/hub-coding.webp",
  },
  {
    slug: "everyday",
    name: "Everyday life",
    description: "Get practical help for the little things that add up.",
    image: "/images/hub-everyday.webp",
  },
];

export const creators: Creator[] = [
  {
    id: "prompy-studio",
    name: "Prompy Studio",
    handle: "@prompy",
    bio: "Prompts and examples made by the Prompy team for the demo catalog.",
    initials: "P",
    official: true,
  },
  {
    id: "maya-shah",
    name: "Maya Shah",
    handle: "@mayamakes",
    bio: "A fictional creator profile showing how community authorship will appear.",
    initials: "MS",
    official: false,
  },
  {
    id: "arjun-lee",
    name: "Arjun Lee",
    handle: "@arjunbuilds",
    bio: "A fictional creator profile for coding and work examples.",
    initials: "AL",
    official: false,
  },
];

const shared = {
  language: "English",
  review: "unreviewed" as const,
  revision: 1,
  exampleRevision: 1,
  requirements: "An AI assistant and your own non-sensitive input.",
  usageInstructions:
    "Replace the text in braces with your details, then paste the prompt into your AI tool.",
  limitations: "Review the result for accuracy and adapt it to your situation.",
};

// Entire catalog is synthetic. No public usage, review, purchase, or star metrics
// are claimed. Paid entries contain only approved public preview fields.
export const catalog: PublicPrompt[] = [
  {
    ...shared,
    id: "study-revision-map",
    slug: "study-revision-map",
    type: "prompt",
    title: "Turn long notes into a revision map",
    description:
      "Find the most testable ideas in a chapter and build a practical revision plan.",
    hub: "students",
    tags: ["revision", "PDF notes", "active recall"],
    models: ["ChatGPT", "Claude", "Gemini"],
    creatorId: "prompy-studio",
    access: "free",
    intendedUse: "Preparing for an exam from lengthy notes.",
    image: "/images/categories.webp",
    promptText:
      "You are a patient study coach. I will paste my own notes on {topic}. Identify the core ideas, group them into a one-page revision map, then create 8 active-recall questions with concise answer keys. Mark anything the notes do not establish instead of guessing. My exam is in {days} days. Notes:\n{notes}",
    sampleInput:
      "Synthetic notes: Photosynthesis converts light energy into chemical energy. Chlorophyll absorbs light. Carbon dioxide and water are inputs; glucose and oxygen are outputs.",
    exampleOutput:
      "Revision map: Inputs → light, CO₂, water. Process → chlorophyll absorbs light; energy is converted. Outputs → glucose, oxygen. Recall question 1: What are the two material inputs? Answer: carbon dioxide and water. Study plan: Day 1, explain the process aloud; Day 2, answer the recall questions without notes.",
    exampleModel: "Illustrative example",
    exampleDate: "2026-12-10",
  },
  {
    ...shared,
    id: "ca-reconciliation",
    slug: "ca-reconciliation",
    type: "prompt",
    title: "Explain a bank reconciliation clearly",
    description:
      "Turn a list of differences into a structured explanation for review.",
    hub: "accounting",
    tags: ["reconciliation", "CA", "finance"],
    models: ["ChatGPT", "Claude"],
    creatorId: "prompy-studio",
    access: "free",
    intendedUse: "Drafting an explanation of reconciliation differences.",
    image: "/images/resource-plates.webp",
    promptText:
      "Act as an accounting writing assistant. Using the synthetic or authorized figures I provide, summarize the bank reconciliation for {period}. Separate timing differences from items requiring investigation. Show each adjustment and the arithmetic. Do not invent missing transactions or give an audit conclusion. Data:\n{reconciliation_data}",
    sampleInput:
      "Synthetic figures: ledger balance ₹10,000; unpresented cheque ₹1,500; deposit in transit ₹2,000; bank charge ₹100.",
    exampleOutput:
      "Ledger balance: ₹10,000. Less bank charge: ₹100 → adjusted ledger ₹9,900. Timing items: deposit in transit ₹2,000 and unpresented cheque ₹1,500. Confirm these against the bank statement and supporting records before concluding.",
    exampleModel: "Illustrative example",
    exampleDate: "2026-12-10",
  },
  {
    ...shared,
    id: "meeting-to-actions",
    slug: "meeting-to-actions",
    type: "prompt",
    title: "Turn meeting notes into clear actions",
    description:
      "Extract decisions, owners, due dates, and open questions from rough notes.",
    hub: "work",
    tags: ["meetings", "action list", "productivity"],
    models: ["ChatGPT", "Gemini"],
    creatorId: "arjun-lee",
    access: "free",
    intendedUse: "Summarizing a work meeting without losing accountability.",
    image: "/images/observatory.webp",
    promptText:
      "Turn the following authorized meeting notes into: (1) decisions, (2) action items with owner and due date if explicitly stated, and (3) unresolved questions. Do not infer an owner or deadline where none was given. Notes:\n{meeting_notes}",
    sampleInput:
      "Synthetic notes: Launch page approved. Maya will draft the FAQ by Friday. Team still needs to choose a support inbox.",
    exampleOutput:
      "Decision: Launch page approved. Action: Draft FAQ — Maya — Friday. Open question: Which support inbox should the team use?",
    exampleModel: "Illustrative example",
    exampleDate: "2026-12-10",
  },
  {
    ...shared,
    id: "email-with-purpose",
    slug: "email-with-purpose",
    type: "prompt",
    title: "Write a clear, considerate email",
    description:
      "Draft a concise message with the right tone and a specific next step.",
    hub: "writing",
    tags: ["email", "communication", "tone"],
    models: ["ChatGPT", "Claude"],
    creatorId: "maya-shah",
    access: "free",
    intendedUse: "Writing a professional email from a short brief.",
    image: "/images/categories.webp",
    promptText:
      "Draft an email to {recipient_type} about {purpose}. Use a {tone} tone, keep it under {word_limit} words, and end with one clear request or next step. Avoid inventing facts. Facts to include:\n{facts}",
    sampleInput:
      "Synthetic brief: email a project partner; ask to move Tuesday's review to Wednesday; reason is a scheduling conflict; warm tone; 100 words.",
    exampleOutput:
      "Subject: Could we move our review to Wednesday?\nHi, I have a scheduling conflict on Tuesday. Would Wednesday work for our review instead? I can adjust to a time that suits you. Thanks for your flexibility.",
    exampleModel: "Illustrative example",
    exampleDate: "2026-12-10",
  },
  {
    ...shared,
    id: "interview-story-builder",
    slug: "interview-story-builder",
    type: "prompt",
    title: "Shape an interview story from experience",
    description:
      "Turn real work into a concise situation, action, and result answer.",
    hub: "careers",
    tags: ["interviews", "career", "STAR"],
    models: ["ChatGPT", "Gemini"],
    creatorId: "maya-shah",
    access: "free",
    intendedUse: "Practicing a behavioral interview answer.",
    image: "/images/creator-portraits.webp",
    promptText:
      "Help me turn a real experience into a STAR interview answer for {question}. Ask me to clarify any missing facts. Use only the experience below; do not exaggerate impact. Then offer one shorter spoken version. Experience:\n{experience}",
    sampleInput:
      "Synthetic experience: Coordinated a volunteer event with 12 people, changed the schedule after rain, and completed all planned activities.",
    exampleOutput:
      "Situation: Rain disrupted our volunteer event. Task: Keep the 12-person team on track. Action: I rearranged the schedule and communicated the change. Result: We completed the planned activities. Short version: I adapted the plan quickly while keeping everyone informed.",
    exampleModel: "Illustrative example",
    exampleDate: "2026-12-10",
  },
  {
    ...shared,
    id: "positioning-snapshot",
    slug: "positioning-snapshot",
    type: "prompt",
    title: "Find a sharper product position",
    description:
      "Compare audience needs, alternatives, and a credible reason to choose you.",
    hub: "business",
    tags: ["marketing", "positioning", "strategy"],
    models: ["ChatGPT", "Claude"],
    creatorId: "prompy-studio",
    access: "paid",
    priceMinor: 90000,
    intendedUse: "Early-stage product positioning workshop.",
    image: "/images/resource-plates.webp",
    lockedPreview:
      "The full workshop prompt becomes available after a verified purchase.",
    requirements: "Your product description and a list of known alternatives.",
    usageInstructions:
      "Use the unlocked prompt with your own authorized market information.",
    sampleInput:
      "Synthetic brief: a refillable notebook for students who want less paper waste.",
    exampleOutput:
      "Audience: students who rewrite notes often. Alternative: disposable notebooks. Positioning direction: a durable notebook that supports repeated study cycles while reducing paper use. Validation question: Will students accept the extra setup required to erase and reuse pages?",
    exampleModel: "Illustrative example",
    exampleDate: "2026-12-10",
  },
  {
    ...shared,
    id: "code-review-compass",
    slug: "code-review-compass",
    type: "workflow",
    title: "Review a code change with a clear checklist",
    description:
      "Work through correctness, failure cases, security, and maintainability.",
    hub: "coding",
    tags: ["code review", "quality", "workflow"],
    models: ["ChatGPT", "Claude", "Cursor"],
    creatorId: "arjun-lee",
    access: "free",
    intendedUse: "Reviewing a pull request before it is merged.",
    image: "/images/observatory.webp",
    promptText:
      "Review this authorized code change for {intended_behavior}. First summarize what changed. Then inspect correctness, edge cases, security, accessibility, and tests. Give only actionable findings with file and line references. If evidence is missing, say so. Diff:\n{diff}",
    sampleInput:
      "Synthetic diff: a form now validates email format before submission.",
    exampleOutput:
      "Summary: Email validation moved into the submit path. Finding: Empty strings pass the current condition; add a required-field check. Test: Verify empty, malformed, and valid addresses.",
    exampleModel: "Illustrative example",
    exampleDate: "2026-12-10",
  },
  {
    ...shared,
    id: "meal-plan-helper",
    slug: "meal-plan-helper",
    type: "prompt",
    title: "Plan simple meals for a busy week",
    description:
      "Create a practical menu and shopping list around your preferences.",
    hub: "everyday",
    tags: ["meal planning", "shopping", "routine"],
    models: ["ChatGPT", "Gemini"],
    creatorId: "prompy-studio",
    access: "free",
    intendedUse: "Planning everyday meals.",
    image: "/images/categories.webp",
    promptText:
      "Create a simple {days}-day meal plan for {people} people using these preferences: {preferences}. Keep preparation practical. Provide a consolidated shopping list and note where ingredients are reused. Do not assume medical or dietary restrictions that I have not supplied.",
    sampleInput:
      "Synthetic brief: 3 days, 2 people, vegetarian, 30-minute dinners, lentils and rice already in the pantry.",
    exampleOutput:
      "Day 1: lentil rice bowls with cucumber. Day 2: vegetable stir-fry and rice. Day 3: lentil soup with toast. Shopping list: cucumber, carrots, peppers, onions, tomatoes, bread. Reused: rice and lentils.",
    exampleModel: "Illustrative example",
    exampleDate: "2026-12-10",
  },
  {
    ...shared,
    id: "client-brief-decoder",
    slug: "client-brief-decoder",
    type: "skill",
    title: "Decode a client brief into useful questions",
    description:
      "See what's clear, what's missing, and what to ask before work begins.",
    hub: "work",
    tags: ["brief", "client work", "planning"],
    models: ["ChatGPT", "Claude"],
    creatorId: "maya-shah",
    access: "paid",
    priceMinor: 60000,
    intendedUse: "Clarifying an ambiguous project brief.",
    image: "/images/creator-portraits.webp",
    lockedPreview:
      "The complete reusable instructions are reserved for entitled buyers.",
    requirements:
      "A client brief you are authorized to share with your AI tool.",
    usageInstructions:
      "Review the generated questions before sending any to a client.",
    sampleInput:
      "Synthetic brief: Create a launch campaign for a new café next month.",
    exampleOutput:
      "Known: a café launch is planned next month. Missing: location, audience, budget, channels, and success measure. Questions: Who is the primary audience? What is the launch date? Which channels are in scope?",
    exampleModel: "Illustrative example",
    exampleDate: "2026-12-10",
  },
  {
    ...shared,
    id: "active-recall-tutor",
    slug: "active-recall-tutor",
    type: "prompt",
    title: "Quiz me from my own notes",
    description:
      "Practice recall one question at a time using material you already have.",
    hub: "students",
    tags: ["active recall", "study", "practice"],
    models: ["ChatGPT", "Claude"],
    creatorId: "prompy-studio",
    access: "free",
    intendedUse: "Self-testing before an exam.",
    image: "/images/categories.webp",
    promptText:
      "Act as an active-recall tutor for {subject}. Use only the notes I paste. Ask one question at a time, wait for my answer, then give concise feedback and cite the relevant part of my notes. After {question_count} questions, summarize weak areas. Notes:\n{notes}",
    sampleInput:
      "Synthetic notes: The water cycle includes evaporation, condensation, precipitation, and collection.",
    exampleOutput:
      "Question 1: What happens during condensation? [Wait for learner response.] Feedback after an answer: Water vapor cools and forms liquid droplets. This comes from the condensation stage in the supplied notes.",
    exampleModel: "Illustrative example",
    exampleDate: "2026-12-10",
  },
];

export const getHub = (slug: string) => hubs.find((hub) => hub.slug === slug);
export const getPrompt = (slug: string) =>
  catalog.find((prompt) => prompt.slug === slug);
export const getCreator = (id: string) =>
  creators.find((creator) => creator.id === id);

export const collections = [
  {
    slug: "exam-week",
    title: "Exam week, simplified",
    description: "Start with revision, then switch to active recall.",
    ids: ["study-revision-map", "active-recall-tutor"],
  },
  {
    slug: "clearer-workdays",
    title: "Clearer workdays",
    description: "Turn notes and briefs into focused next steps.",
    ids: ["meeting-to-actions", "client-brief-decoder"],
  },
  {
    slug: "build-with-care",
    title: "Build with care",
    description: "A small toolkit for reviewing software work.",
    ids: ["code-review-compass"],
  },
];
