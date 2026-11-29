/**
 * A docs page path in one form: absolute, no trailing slash, no query, no
 * fragment, no scheme or host. Null when the value is not a page path on this
 * site, so a model or a reader cannot point the chat at another host.
 */
export function normalizePagePath(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  if (/[?#\s\\]/.test(trimmed) || trimmed.length > 512) return null;
  if (trimmed.split("/").some((segment) => segment === "..")) return null;
  const withoutTrailing = trimmed.replace(/\/+$/, "");
  return withoutTrailing || "/";
}
