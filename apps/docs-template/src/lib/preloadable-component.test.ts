import { createElement, Suspense, type ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";

import { preloadableComponent } from "./preloadable-component";

interface PanelProps {
  label: string;
}

function Panel({ label }: PanelProps) {
  return createElement("p", null, `panel: ${label}`);
}

/** Draws the component once, in a Suspense with a visible fallback. */
function draw(Component: ComponentType<PanelProps>): string {
  return renderToString(
    createElement(
      Suspense,
      { fallback: createElement("span", null, "loading") },
      createElement(Component, { label: "chat" })
    )
  );
}

describe("preloadable component", () => {
  test("suspends while its code has not loaded", () => {
    // A download that never ends.
    const load = vi.fn(
      () => new Promise<ComponentType<PanelProps>>(() => undefined)
    );
    const panel = preloadableComponent(load);

    const html = draw(panel.Component);

    expect(html).toContain("loading");
    expect(html).not.toContain("panel: chat");
    expect(load).toHaveBeenCalledOnce();
  });

  // React holds a Suspense reveal for up to 300 ms, so a click must not suspend.
  test("draws at once after a preload, with no fallback", async () => {
    const panel = preloadableComponent(async () => Panel);

    await panel.preload();
    const html = draw(panel.Component);

    expect(html).toContain("panel: chat");
    expect(html).not.toContain("loading");
  });

  test("loads its code once for every preload and draw", async () => {
    const load = vi.fn(async () => Panel);
    const panel = preloadableComponent(load);

    await Promise.all([panel.preload(), panel.preload()]);
    draw(panel.Component);

    expect(load).toHaveBeenCalledOnce();
  });

  test("a failed preload does not reject, and the next preload loads again", async () => {
    const load = vi
      .fn<() => Promise<ComponentType<PanelProps>>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(Panel);
    const panel = preloadableComponent(load);

    await expect(panel.preload()).resolves.toBeUndefined();
    await panel.preload();

    expect(load).toHaveBeenCalledTimes(2);
    expect(draw(panel.Component)).toContain("panel: chat");
  });
});
