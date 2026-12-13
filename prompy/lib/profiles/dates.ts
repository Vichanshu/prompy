/**
 * Date labels for profile pages. A fixed time zone keeps server-rendered and
 * browser-rendered text identical (no hydration mismatch). Prompy's audience
 * and prices are Indian, so dates read in India time.
 */
const TIME_ZONE = "Asia/Kolkata";

const formatters = {
  day: new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: TIME_ZONE }),
  longDay: new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: TIME_ZONE }),
  month: new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: TIME_ZONE }),
};

export const formatDate = (iso: string | Date, style: keyof typeof formatters = "day") =>
  formatters[style].format(typeof iso === "string" ? new Date(iso) : iso);
