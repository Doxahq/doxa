/** Headers that a bot wall sets on a challenge answer. */
const CHALLENGE_HEADERS = ["cf-mitigated", "x-vercel-mitigated"] as const;

/** Titles of challenge pages. Generic ones must be the whole title. */
const CHALLENGE_TITLES = [
  /^just a moment/i,
  /^attention required!? \| cloudflare/i,
  /vercel security checkpoint/i,
  /^(?:security checkpoint|human verification|access denied|are you a robot\??|ddos-guard|verifying you are human\.?|please verify you are a human\.?)$/i,
];

/** Parts of a challenge page's scripts and tags that no docs page has. */
const CHALLENGE_MARKUP = [
  /window\._cf_chl_opt\b/,
  /\/cdn-cgi\/challenge-platform\/h\//,
  /\bcf-chl-[a-z]/i,
  /__cf_chl_(?:tk|f_tk|rt_tk|captcha_tk|jschl_tk)__/,
];

/**
 * Captcha widgets. A docs page can hold one, for example a feedback form,
 * so they count only on a page with almost no text.
 */
const CAPTCHA_MARKUP = [
  /<(?:script|iframe)\b[^>]{0,2000}?\bsrc=["']?[^"'\s>]{0,2000}?(?:google\.com\/recaptcha|recaptcha\.net\/recaptcha|hcaptcha\.com\/1\/api|challenges\.cloudflare\.com\/turnstile|captcha-delivery\.com|arkoselabs\.com)/i,
  /<div\b[^>]{0,2000}?\b(?:class|id)=["'][^"']{0,2000}?\b(?:g-recaptcha|h-captcha|cf-turnstile|px-captcha)\b/i,
];
const CAPTCHA_PAGE_TEXT = 2_000;

/** Blocks whose text is page content, even when it looks like markup. */
const CONTENT_BLOCKS = /<(pre|code|template|textarea|xmp)\b[^>]{0,2000}>[\s\S]*?<\/\1\s*>/gi;
const COMMENTS = /<!--[\s\S]*?-->/g;

export function hasChallengeHeader(headers: Headers): boolean {
  return CHALLENGE_HEADERS.some((name) => headers.has(name));
}

/** A missing type counts as HTML, because challenge pages sometimes send none. */
export function mayBeHtml(contentType: string | null): boolean {
  return contentType === null || /html/i.test(contentType);
}

/**
 * Whether a small HTML answer is a bot challenge or a captcha wall. Words in
 * the text, such as "captcha", and code samples never count.
 */
export function isChallengePage(html: string): boolean {
  const markup = html.replace(COMMENTS, "").replace(CONTENT_BLOCKS, "");
  const title = /<title\b[^>]{0,500}>([^<]{0,300})<\/title>/i.exec(markup)?.[1]?.trim() ?? "";
  if (title && CHALLENGE_TITLES.some((pattern) => pattern.test(title))) return true;
  const code = scriptsAndTags(markup);
  if (CHALLENGE_MARKUP.some((pattern) => pattern.test(code))) return true;
  return CAPTCHA_MARKUP.some((pattern) => pattern.test(markup)) && visibleText(markup).length < CAPTCHA_PAGE_TEXT;
}

/** The page without its text: what a challenge marker must be part of. */
function scriptsAndTags(markup: string): string {
  const scripts = [...markup.matchAll(/<script\b[^>]{0,2000}>([\s\S]*?)<\/script\s*>/gi)].map((match) => match[1]);
  const tags = markup.match(/<[a-z][^>]{0,4000}>/gi) ?? [];
  return [...scripts, ...tags].join("\n");
}

function visibleText(markup: string): string {
  return markup
    .replace(/<(script|style|noscript)\b[^>]{0,2000}>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]{0,4000}>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
