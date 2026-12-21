import { BRAND_SLOGAN } from "./brand";

export const siteConfig = {
  name: "Prompy",
  description: "Useful prompts for real work, study, and life.",
  slogan: BRAND_SLOGAN,
  currency: "INR",
  demoMode: true,
  paymentsReady: false,
} as const;

export const formatPrice = (
  minor: number,
  currency: string = siteConfig.currency,
) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    // Whole amounts print without decimals (₹499); paise are kept (₹19.99).
    minimumFractionDigits: minor % 100 === 0 ? 0 : 2,
    maximumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
