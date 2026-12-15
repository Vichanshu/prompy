import { PASSWORD } from "./policy";

const COMMON = new Set(
  [
    "password1234",
    "passwordpassword",
    "123456789012",
    "qwertyuiop12",
    "letmein12345",
    "administrator",
    "adminadmin12",
    "welcome12345",
    "iloveyou1234",
    "prompyprompy",
  ].map((value) => value.toLowerCase()),
);

/**
 * Checks a new staff password. Returns a message for the person, or null when
 * it is acceptable. Length matters most; there are no composition rules.
 */
export function validateNewPassword(password: string, confirm: string, email: string): string | null {
  if (password.length < PASSWORD.min) return `Use at least ${PASSWORD.min} characters.`;
  if (password.length > PASSWORD.max) return `Use at most ${PASSWORD.max} characters.`;
  if (password !== confirm) return "The two passwords do not match.";
  const lower = password.toLowerCase();
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  if (lower === email.toLowerCase() || (local.length >= 4 && lower.includes(local))) {
    return "Do not use your email address in your password.";
  }
  if (/^(.)\1+$/.test(password) || COMMON.has(lower)) return "Choose a less common password.";
  return null;
}
