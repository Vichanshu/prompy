/** The webhook log page: filters and fixed wording. Pure. */
export const WEBHOOK_PAGE_SIZE = 50;
export const WEBHOOK_STATUSES = ["failed", "ignored", "processed", "received"] as const;
export type WebhookStatus = (typeof WEBHOOK_STATUSES)[number];
export const WEBHOOK_STATUS_LABEL: Record<WebhookStatus, string> = {
  failed: "Failed", ignored: "Ignored", processed: "Processed", received: "Received",
};

export function parseWebhookStatus(value: string | string[] | undefined): WebhookStatus | null {
  const text = Array.isArray(value) ? value[0] : value;
  return (WEBHOOK_STATUSES as readonly string[]).includes(text ?? "") ? (text as WebhookStatus) : null;
}
