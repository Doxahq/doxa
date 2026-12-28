import { sha256Hex } from "@doxahq/docs-engine";

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** The secret part of a private preview link. Only its hash is stored. */
export function newPreviewToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(TOKEN_BYTES));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function isPreviewToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

export function hashPreviewToken(token: string): Promise<string> {
  return sha256Hex(new TextEncoder().encode(token));
}
