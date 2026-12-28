/**
 * Cloudflare "Email Address Obfuscation" rewrites each email address of a
 * page, also inside the JSON of the Mintlify templates, where its quotes break
 * the JSON. The address is only XOR-coded with the first byte, so this puts
 * it back. A decoded value that could break the JSON stays hidden.
 */
const ELEMENT = /<a href="\/cdn-cgi\/l\/email-protection" class="__cf_email__" data-cfemail="([\da-f]{2,400})">[^<]{0,100}<\/a>/gi;
const LINK = /\/cdn-cgi\/l\/email-protection#([\da-f]{2,400})/gi;
const SAFE_ADDRESS = /^[^\s"'\\<>`{}$]{1,200}$/;
const HIDDEN = "[email protected]";

export function restoreCloudflareEmails(text: string): string {
  if (!text.includes("/cdn-cgi/l/email-protection")) return text;
  return text.replace(ELEMENT, (_match, hex: string) => decode(hex) ?? HIDDEN).replace(LINK, (match, hex: string) => {
    const address = decode(hex);
    return address === null ? match : `mailto:${address}`;
  });
}

function decode(hex: string): string | null {
  if (hex.length % 2 !== 0) return null;
  const key = Number.parseInt(hex.slice(0, 2), 16);
  const bytes = new Uint8Array(hex.length / 2 - 1);
  for (let at = 2; at < hex.length; at += 2) bytes[at / 2 - 1] = Number.parseInt(hex.slice(at, at + 2), 16) ^ key;
  try {
    const address = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return SAFE_ADDRESS.test(address) ? address : null;
  } catch {
    return null;
  }
}
