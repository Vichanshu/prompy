/**
 * Questions people ask about a prompt hub, answered in plain words on the
 * landing page. Each answer is true of the site today: change one when the
 * product changes (for example when purchases open).
 */
export type Faq = { question: string; answer: string };

export const HOME_FAQ: readonly Faq[] = [
  {
    question: "What is Prompy?",
    answer:
      "Prompy is a prompt hub and skills hub: a library of useful AI prompts, skills and workflows for study, coding, work and everyday life. Every listing shows example output, so you can judge a prompt before you use it.",
  },
  {
    question: "Is Prompy free to use?",
    answer:
      "Browsing and searching are free, and you do not need an account for either. Free prompts show their first half to visitors; a free account shows the whole prompt and lets you copy it. Creators can also list paid prompts, but purchases are not open yet.",
  },
  {
    question: "Can I save my prompts in one place?",
    answer:
      "Yes. Star a prompt to keep it in your dashboard, and keep your own drafts and private prompts there too, so your prompts are stored and easy to find again.",
  },
  {
    question: "Which AI tools do the prompts work with?",
    answer:
      "Prompts are tagged with the AI tools they were written for, such as ChatGPT, Claude and Gemini. Open any prompt to see the model versions it lists and an example of what it produces.",
  },
  {
    question: "Is there a skills marketplace?",
    answer:
      "The skills hub lists reusable skills for AI assistants and coding agents, free to read. Creators can publish skills and prompts, and paid listings are built in for when purchases open.",
  },
  {
    question: "How do I share my own prompt?",
    answer:
      "Create a free account, choose Share a prompt, and add the prompt, an example output and a short description. A reviewer checks it before it appears for everyone.",
  },
];
