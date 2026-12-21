/** Member-site identity. Keep shared brand copy consistent across surfaces. */
export const BRAND = {
  sloganLead: "Stop Guessing.",
  sloganEnd: "Start Prompting.",
  loadingMessage: "Every Token Counts—Start with a Proven Prompt.",
  logo: "/brand/prompy-toucan.webp",
} as const;

export const BRAND_SLOGAN = `${BRAND.sloganLead} ${BRAND.sloganEnd}`;
