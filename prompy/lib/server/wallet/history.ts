import "server-only";
import { db } from "@/lib/db";

const RECENT = 20;

/** The signed-in user's latest wallet entries, newest first. */
export async function recentEntries(userId: string) {
  return db.walletEntry.findMany({
    where: { wallet: { userId } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: RECENT,
    select: { id: true, kind: true, amountMinor: true, createdAt: true },
  });
}
