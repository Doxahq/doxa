/**
 * True when `id` is an anchor that Mintlify made from `text`, such as `step-1`,
 * `step-1-2` or `param-name`. Mintlify builds differ in how they treat
 * punctuation (`need-help%3F`, `create-claude-md`, `deprecated-&-maintenance`),
 * so only the letters and digits are compared.
 */
export function isGeneratedId(id: string, text: string, prefix = ""): boolean {
  const own = letters(`${prefix}${text}`);
  const anchor = letters(decoded(id));
  if (anchor === own) return true;
  const counted = /^(.*)-\d+$/.exec(decoded(id));
  return counted !== null && letters(counted[1]!) === own;
}

function letters(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

function decoded(id: string): string {
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}
