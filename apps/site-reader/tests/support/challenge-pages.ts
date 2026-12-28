/** Small copies of real challenge pages, and docs pages that must not count as one. */

export const cloudflareChallenge = `<!DOCTYPE html><html lang="en-US"><head><title>Just a moment...</title>
<meta http-equiv="refresh" content="390"></head><body><div class="main-wrapper" role="main">
<noscript><div class="h2"><span id="challenge-error-text">Enable JavaScript and cookies to continue</span></div></noscript></div>
<script>(function(){window._cf_chl_opt={cvId: '3',cZone: "docs.acme.com",cType: 'managed'};
var cpo=document.createElement('script');cpo.src='/cdn-cgi/challenge-platform/h/g/orchestrate/chl_page/v1?ray=8f';
document.getElementsByTagName('head')[0].appendChild(cpo);}());</script></body></html>`;

export const cloudflareBlock = `<!DOCTYPE html><html><head><title>Attention Required! | Cloudflare</title></head>
<body><div id="cf-wrapper"><h1>Sorry, you have been blocked</h1></div></body></html>`;

export const vercelCheckpoint = `<!doctype html><html><head><title>Vercel Security Checkpoint</title></head>
<body><p>We're verifying your browser</p></body></html>`;

export const captchaWall = `<html><head><title>Please wait</title>
<script src="https://www.google.com/recaptcha/api.js" async defer></script></head>
<body><form><div class="g-recaptcha" data-sitekey="abc"></div></form></body></html>`;

export const turnstileWall = `<html><head><title>One more step</title></head><body>
<div class="cf-turnstile" data-sitekey="x"></div>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script></body></html>`;

/** A real docs page: it talks about captchas, shows the widget code, and Cloudflare injects its detection script. */
export function docsPageAboutCaptcha(): string {
  const prose = Array.from(
    { length: 40 },
    (_, index) => `<p>Step ${index}: configure the form. A captcha protects the sign-up page from bots, so add your site key.</p>`,
  ).join("\n");
  return `<!DOCTYPE html><html><head><title>Add a captcha to your sign-up form | Acme Docs</title></head><body>
<main><h1>Add a captcha</h1>${prose}
<pre><code>&lt;script src="https://www.google.com/recaptcha/api.js"&gt;&lt;/script&gt;
&lt;div class="g-recaptcha" data-sitekey="your key"&gt;&lt;/div&gt;</code></pre>
<p>Cloudflare pages that show "Just a moment" use window._cf_chl_opt, as described in <code>window._cf_chl_opt</code>.</p>
</main>
<script>(function(){window.__CF$cv$params={r:'8f',t:'MTc'};var a=document.createElement('script');a.src='/cdn-cgi/challenge-platform/scripts/jsd/main.js';document.head.appendChild(a);})();</script>
</body></html>`;
}

/** A docs page with a feedback widget that loads reCAPTCHA. */
export function docsPageWithFeedbackWidget(): string {
  const prose = Array.from({ length: 60 }, (_, index) => `<p>Paragraph ${index} explains how to call the API with a token.</p>`).join("\n");
  return `<html><head><title>Authentication | Acme Docs</title>
<script src="https://www.google.com/recaptcha/api.js"></script></head><body>${prose}
<form class="feedback"><div class="g-recaptcha" data-sitekey="k"></div></form></body></html>`;
}
