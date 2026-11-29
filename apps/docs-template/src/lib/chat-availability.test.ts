import { describe, expect, it } from "vitest";

import { isChatAvailable } from "./chat-availability";

describe("isChatAvailable", () => {
  it("offers chat when the site turns it on", () => {
    expect(isChatAvailable({ ai: { chat: true } })).toBe(true);
  });

  it("hides chat when the site turns it off", () => {
    expect(isChatAvailable({ ai: { chat: false } })).toBe(false);
  });
});
