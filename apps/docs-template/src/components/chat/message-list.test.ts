import { describe, expect, it } from "vitest";

import type { MessagePart } from "./index";
import { agentActivityStatus, isSameSiteHref } from "./message-list";
import type { ToolCallStep } from "./tool-call-display";

describe("isSameSiteHref", () => {
  it("routes paths on this docs site", () => {
    expect(isSameSiteHref("/guides/install")).toBe(true);
    expect(isSameSiteHref("/guides/install#requirements")).toBe(true);
  });

  // SECURITY: a browser reads these as other hosts; they must never go through the router.
  it.each(["//evil.example/x", "/\\evil.example/x", "https://evil.example", "javascript:alert(1)", undefined])(
    "treats %s as not on this site",
    (href) => {
      expect(isSameSiteHref(href)).toBe(false);
    }
  );
});

describe("agentActivityStatus", () => {
  const tool = (status: ToolCallStep["status"]): MessagePart => ({
    type: "tool",
    id: "t1",
    step: { id: "t1", name: "search_docs", args: "", status },
  });
  const text = (content: string): MessagePart => ({ type: "text", id: "x1", content });

  it("shows Thinking before the first event and between a tool and the text", () => {
    expect(agentActivityStatus(undefined)).toBe("Thinking…");
    expect(agentActivityStatus([])).toBe("Thinking…");
    expect(agentActivityStatus([tool("completed")])).toBe("Thinking…");
    expect(agentActivityStatus([tool("completed"), text("")])).toBe("Thinking…");
  });

  // One loading state at a time: the running tool's card already has a spinner.
  it.each(["calling", "executing"] as const)("shows nothing while a tool is %s", (status) => {
    expect(agentActivityStatus([tool(status)])).toBeNull();
    expect(agentActivityStatus([text("Let me look."), tool(status)])).toBeNull();
  });

  it("shows nothing while text streams, because the cursor shows it", () => {
    expect(agentActivityStatus([tool("completed"), text("Install it with")])).toBeNull();
  });
});
