const UNRESERVED = /^[A-Za-z0-9\-._~]$/;
const HEX_PAIR = /^[0-9A-Fa-f]{2}$/;
// The path percent-encode set of the URL standard, without `?` and `#`.
const NEEDS_ENCODING = /[\u0000-\u0020\u007f"<>`{}]|[^\u0000-\u007f]/u;

/**
 * One form for the paths of rules and of addresses (RFC 9309, 2.2.2):
 * `%xx` in upper case, an encoded unreserved character decoded, and other
 * characters that a URL encodes encoded as UTF-8. `*` and `$` in an address
 * become `%2A` and `%24`, so that a rule matches them only as `%2A` and `%24`
 * (RFC 9309, 2.2.3).
 */
export function normalizePath(text: string): string {
  let out = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    const pair = text.slice(index + 1, index + 3);
    if (char === "%" && HEX_PAIR.test(pair)) {
      const decoded = String.fromCharCode(Number.parseInt(pair, 16));
      out += UNRESERVED.test(decoded) ? decoded : `%${pair.toUpperCase()}`;
      index += 2;
    } else if (char === "*") {
      out += "%2A";
    } else if (char === "$") {
      out += "%24";
    } else {
      const point = text.codePointAt(index)!;
      const whole = String.fromCodePoint(point);
      if (NEEDS_ENCODING.test(whole)) out += encodeUtf8(whole);
      else out += whole;
      index += whole.length - 1;
    }
  }
  return out;
}

function encodeUtf8(char: string): string {
  let out = "";
  for (const byte of new TextEncoder().encode(char)) out += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  return out;
}
