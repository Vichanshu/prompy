/** Shared display helpers. Money is minor units end to end (paise, cents) until shown. */
export function formatMoney(minor: number | null | undefined, currency: string | null | undefined): string {
  if (minor == null || !currency) return "-";
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}

export const formatDateTime = (value: Date | null | undefined): string =>
  value ? `${value.toISOString().slice(0, 16).replace("T", " ")} UTC` : "-";
