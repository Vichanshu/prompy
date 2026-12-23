/** Field limits shared by the form, the API and the database checks. */
export const LIMITS = {
  title: 120, // prompt_revision_title_length
  summary: 300,
  body: 20000, // prompt_revision_body_length
  longText: 2000, // usage instructions, requirements, limitations
  attribution: 300,
  preview: 1000, // prompt_revision_locked_preview_length
  example: 8000,
  exampleModel: 60,
  exampleUrl: 2048, // example_output_image_url_https / example_output_url_https
  tags: 8,
  tagLength: 40,
  aiTools: 8,
  languageCode: 12,
  priceRupeesMax: 100000,
  /** Draft prompts one account may hold, to stop runaway creation. */
  draftsPerUser: 100,
} as const;

/** Largest JSON request the draft API reads. */
export const MAX_REQUEST_BYTES = 150_000;
