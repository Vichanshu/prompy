import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { readAddress } from "@/lib/analytics/client-info";
import { serverEnv } from "@/lib/server/env";

/**
 * An anonymous key for the search rate limit of a visitor without an account:
 * a keyed hash of their address, so the stored counter holds no address.
 */
export async function guestSearchKey(): Promise<string> {
  const address = readAddress(await headers());
  const digest = createHmac("sha256", serverEnv.authSecret ?? "guest-search").update(`search\n${address}`).digest("hex");
  return `guest:${digest.slice(0, 24)}`;
}
