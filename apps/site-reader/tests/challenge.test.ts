import { describe, expect, test } from "vitest";

import { hasChallengeHeader, isChallengePage, mayBeHtml } from "../src/challenge";
import {
  captchaWall,
  cloudflareBlock,
  cloudflareChallenge,
  docsPageAboutCaptcha,
  docsPageWithFeedbackWidget,
  turnstileWall,
  vercelCheckpoint,
} from "./support/challenge-pages";

describe("isChallengePage", () => {
  test.each([
    ["the Cloudflare managed challenge", cloudflareChallenge],
    ["the Cloudflare block page", cloudflareBlock],
    ["the Vercel Security Checkpoint", vercelCheckpoint],
    ["a reCAPTCHA wall", captchaWall],
    ["a Turnstile wall", turnstileWall],
  ])("finds %s", (_name, page) => {
    expect(isChallengePage(page)).toBe(true);
  });

  test("does not count a docs page that only talks about captchas and challenges", () => {
    expect(isChallengePage(docsPageAboutCaptcha())).toBe(false);
  });

  test("does not count a docs page with a captcha in a feedback form", () => {
    expect(isChallengePage(docsPageWithFeedbackWidget())).toBe(false);
  });

  test("does not count a page whose title only starts like a challenge title", () => {
    expect(isChallengePage("<html><head><title>Access denied errors | Acme Docs</title></head><body>x</body></html>")).toBe(false);
  });
});

describe("challenge headers and types", () => {
  test("cf-mitigated and x-vercel-mitigated mark a challenge", () => {
    expect(hasChallengeHeader(new Headers({ "cf-mitigated": "challenge" }))).toBe(true);
    expect(hasChallengeHeader(new Headers({ "x-vercel-mitigated": "challenge" }))).toBe(true);
    expect(hasChallengeHeader(new Headers({ server: "cloudflare" }))).toBe(false);
  });

  test("counts HTML and a missing type as HTML", () => {
    expect(mayBeHtml("text/html; charset=utf-8")).toBe(true);
    expect(mayBeHtml(null)).toBe(true);
    expect(mayBeHtml("text/markdown")).toBe(false);
    expect(mayBeHtml("image/png")).toBe(false);
  });
});
