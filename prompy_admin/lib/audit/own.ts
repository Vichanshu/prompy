/** True when an audit entry records that the actor acted on a prompt they own (the database marks it). */
export function isOwnPromptEntry(data: unknown): boolean {
  return typeof data === "object" && data !== null && (data as Record<string, unknown>).ownPrompt === true;
}
