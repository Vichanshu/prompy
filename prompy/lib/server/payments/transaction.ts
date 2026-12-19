/**
 * Prisma's default interactive transaction allows 5 seconds. Recording a payment
 * takes several locked queries, and losing it to a slow moment would only mean a
 * retry, but a longer allowance avoids needless retries. Shared by every payment
 * transaction so the limit is set in one place.
 */
export const PAYMENT_TX = { maxWait: 10_000, timeout: 30_000 } as const;
