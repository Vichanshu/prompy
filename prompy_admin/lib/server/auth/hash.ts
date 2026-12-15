import { createHash, randomBytes } from "node:crypto";

export const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

/** A single-use link token: 32 random bytes, URL-safe. Only its hash is stored. */
export const newToken = (): string => randomBytes(32).toString("base64url");

export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
