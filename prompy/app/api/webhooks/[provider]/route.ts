import { getProviderByName } from "@/lib/payments/registry";
import { isAllowedIp, parseIpAllowlist } from "@/lib/payments/ip-allowlist";
import { WebhookRejectedError, type VerifiedWebhook } from "@/lib/payments/types";
import { HttpError } from "@/lib/server/http-error";
import { logServerError } from "@/lib/server/log";
import { processWebhook } from "@/lib/server/payments/webhook";
import { readBody } from "@/lib/server/read-json";

type Context = { params: Promise<{ provider: string }> };

const MAX_BODY_BYTES = 256 * 1024;
const answer = (status: number) =>
  new Response(null, { status, headers: { "Cache-Control": "private, no-store, max-age=0" } });

/**
 * POST /api/webhooks/<provider>: payment events from the gateway.
 *
 * Outside the sign-in gate (the gateway is not a user); the signature is the
 * gate. Order of work: optional IP allowlist, read the raw bytes (capped),
 * verify the signature on those exact bytes, only then parse, store and
 * handle. A wrong signature is a 400 and writes nothing. An unexpected error is
 * a 500 so the gateway retries; a refusal a retry cannot fix is a 200 and is
 * recorded for staff. Responses never include a body.
 */
export async function POST(request: Request, context: Context) {
  const { provider: name } = await context.params;
  const provider = getProviderByName(name);
  if (!provider) return answer(404);

  const allowlist = parseIpAllowlist(process.env.PAYMENT_WEBHOOK_ALLOWED_IPS);
  if (allowlist) {
    const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    if (!isAllowedIp(allowlist, ip)) return answer(403);
  }

  let rawBody: Uint8Array;
  try {
    rawBody = await readBody(request, MAX_BODY_BYTES, { tooLarge: "too large", missing: "missing body" });
  } catch (error) {
    return answer(error instanceof HttpError ? error.status : 400);
  }

  let verified: VerifiedWebhook;
  try {
    verified = provider.verifyAndParseWebhook(request.headers, rawBody);
  } catch (error) {
    if (error instanceof WebhookRejectedError && error.reason === "malformed") {
      // Correctly signed but not a payload we understand: a retry will not fix it.
      logServerError("webhook malformed", error);
      return answer(200);
    }
    return answer(400);
  }

  try {
    await processWebhook(provider, verified);
    return answer(200);
  } catch (error) {
    logServerError("webhook processing error", error);
    return answer(500);
  }
}
