import { createElement, type ComponentProps } from "react";
import {
  resolveSiteConfig,
  toClientSiteConfig,
  type SiteConfigInput,
} from "@doxahq/site-config";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { SiteConfigProvider } from "../../site-config/site-config-context";
import { Logo } from "./logo";

vi.mock("../../lib/transition", () => ({
  Link: (props: ComponentProps<"a">) => createElement("a", props),
}));

const LIGHT = `asset:${"a".repeat(64)}`;
const DARK = `asset:${"b".repeat(64)}`;

function renderLogo(input: SiteConfigInput) {
  return renderToStaticMarkup(
    createElement(SiteConfigProvider, {
      config: toClientSiteConfig(resolveSiteConfig({ name: "Acme", ...input })),
      children: createElement(Logo),
    })
  );
}

describe("site logo in the header", () => {
  it("shows the Doxa mark and the site name for a site without a logo", () => {
    const html = renderLogo({});
    expect(html).toContain("doxa-logo-new-dark.svg");
    expect(html).toContain(">Acme</span>");
  });

  it("draws a site logo at a fixed height and its own width, never in a box of fixed shape", () => {
    const html = renderLogo({ branding: { logo: { light: LIGHT, dark: DARK } } });
    expect(html).not.toContain("doxa-logo-new");
    expect(html.match(/<img [^>]*>/g)).toHaveLength(2);
    expect(html).toContain("height:24px;width:auto;max-width:200px");
    expect(html).not.toMatch(/width:16px/);
    // A config without the field keeps the name next to the logo.
    expect(html).toContain(">Acme</span>");
  });

  it("shows a wordmark alone and taller, and keeps the site name for screen readers", () => {
    const html = renderLogo({
      branding: { logo: { light: LIGHT, dark: DARK, showName: false } },
    });
    expect(html).not.toContain(">Acme</span>");
    expect(html).toContain('aria-label="Acme home"');
    expect(html).toContain("height:28px;width:auto;max-width:200px");
  });

  it("shows the site name when the logo is removed, whatever the setting says", () => {
    const html = renderLogo({ branding: { logo: { showName: false } } });
    expect(html).toContain(">Acme</span>");
  });
});
