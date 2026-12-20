import type { Instrumentation } from "next";

/**
 * Server errors the app did not catch itself, counted once (issue #104): API errors are caught and
 * counted by `withAuth`, so they never reach this hook. Only the page pattern and kind are kept,
 * never the message, digest, stack or address.
 */
export const onRequestError: Instrumentation.onRequestError = async (_error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs" || context.routeType === "proxy") return;
  const { countRequestError } = await import("@/lib/server/analytics/errors");
  await countRequestError(request.headers, context.routePath, context.routeType);
};
