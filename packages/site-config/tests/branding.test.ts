import { describe, expect, it } from "vitest";
import {
  isWordmarkLogo,
  parseSiteConfigStrict,
  resolveSiteConfig,
  showsSiteName,
} from "../src";

const LOGO = `asset:${"a".repeat(64)}`;

describe("site name next to the logo", () => {
  it("is absent unless a config sets it, so older configs keep the name next to their logo", () => {
    const config = resolveSiteConfig({ branding: { logo: { light: LOGO } } });
    expect("showName" in config.branding.logo).toBe(false);
    expect(showsSiteName(config)).toBe(true);
  });

  it("hides the name next to a logo when the config turns it off", () => {
    const config = resolveSiteConfig({ branding: { logo: { light: LOGO, showName: false } } });
    expect(showsSiteName(config)).toBe(false);
  });

  it("always shows the name without a logo of the site's own", () => {
    expect(showsSiteName(resolveSiteConfig({ branding: { logo: { showName: false } } }))).toBe(true);
  });

  it("accepts only a boolean", () => {
    const result = parseSiteConfigStrict({ branding: { logo: { showName: "no" } } });
    expect(result.ok).toBe(false);
  });
});

describe("wordmark logos", () => {
  it("is a logo at least twice as wide as it is tall", () => {
    expect(isWordmarkLogo(300, 80)).toBe(true);
    expect(isWordmarkLogo(200, 100)).toBe(true);
    expect(isWordmarkLogo(64, 64)).toBe(false);
    expect(isWordmarkLogo(160, 193)).toBe(false);
  });

  it("is never a logo of unknown size", () => {
    expect(isWordmarkLogo(0, 0)).toBe(false);
    expect(isWordmarkLogo(300, 0)).toBe(false);
  });
});
