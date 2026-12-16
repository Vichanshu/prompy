import "server-only";

/**
 * What may be logged about an unexpected error: its class, a Prisma error
 * code and the constraint or column it names, and where it was thrown.
 * Never the message: Prisma validation errors print the whole query,
 * arguments included, which can hold a draft's prompt text or an email.
 */
export type SafeErrorSummary = {
  name: string;
  code?: string;
  target?: string;
  at?: string;
};

const IDENTIFIER = /^[\w."-]{1,120}$/;

export function summariseError(error: unknown): SafeErrorSummary {
  if (!(error instanceof Error)) return { name: typeof error };
  const summary: SafeErrorSummary = { name: error.name };
  const record = error as Error & { code?: unknown; meta?: { target?: unknown; modelName?: unknown } };
  if (typeof record.code === "string" && IDENTIFIER.test(record.code)) summary.code = record.code;
  const target = record.meta?.target;
  const names = Array.isArray(target) ? target : [target];
  const safe = names.filter((name): name is string => typeof name === "string" && IDENTIFIER.test(name));
  if (safe.length) summary.target = safe.join(",");
  // The first stack frame says where, without the message line above it.
  const frame = error.stack?.split("\n").find((line) => line.trimStart().startsWith("at "));
  if (frame) summary.at = frame.trim().slice(0, 200);
  return summary;
}

/** Logs an unexpected server error without its message or data. */
export function logServerError(label: string, error: unknown): void {
  console.error(`[prompy] ${label}:`, JSON.stringify(summariseError(error)));
}
