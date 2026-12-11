export const siteConfig = {
  name: "Prompy",
  description: "Useful prompts for real work, study, and life.",
  currency: "INR",
  demoMode: false,
  semanticSearchReady: false,
  paymentsReady: false,
} as const;

export const formatPrice = (minor: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: siteConfig.currency,
    maximumFractionDigits: 0,
  }).format(minor / 100);
