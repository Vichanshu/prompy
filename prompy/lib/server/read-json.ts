import { HttpError } from "./http-error";

/**
 * Reads a request body without ever holding more than `maxBytes` of it.
 * The declared Content-Length is only a shortcut: the body is read in chunks
 * and the read is cancelled as soon as the limit is passed, so a missing or
 * false length cannot make the server buffer a huge body.
 */
export async function readBody(
  request: Request,
  maxBytes: number,
  messages: { tooLarge?: string; missing?: string } = {},
): Promise<Uint8Array> {
  const tooLarge = messages.tooLarge ?? "That request is too large.";
  const missing = messages.missing ?? "Request body must be JSON.";
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new HttpError(413, tooLarge);
  if (!request.body) throw new HttpError(400, missing);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new HttpError(413, tooLarge);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, missing);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Reads a JSON request body of at most `maxBytes` (see readBody). */
export async function readJson(request: Request, maxBytes = 100_000): Promise<unknown> {
  const bytes = await readBody(request, maxBytes);
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new HttpError(400, "Request body must be JSON.");
  }
}
