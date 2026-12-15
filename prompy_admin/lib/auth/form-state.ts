/** What a staff form returns to the page: a message, or an error. */
export type FormState = { error?: string; message?: string; sent?: boolean };

/** A trimmed text field of a submitted form, cut to `max` characters. */
export function field(data: FormData, name: string, max = 200): string {
  const value = data.get(name);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** A password field is never trimmed (spaces may be part of it), only length-capped so a huge body cannot be hashed. */
export function secret(data: FormData, name: string, max = 200): string {
  const value = data.get(name);
  return typeof value === "string" ? value.slice(0, max) : "";
}

export const EMAIL_PATTERN = /^[^\s@]{1,64}@[^\s@]{1,255}$/;
export const isEmailLike = (value: string): boolean => value.length <= 254 && EMAIL_PATTERN.test(value);
export const CODE_PATTERN = /^\d{6}$/;
