import { describe, expect, it } from "vitest";

import { mergeUnchangedBlocks } from "../src/block-merge";

/** An imported page in the old site's own style: `*` lists, extra spaces, single-quoted props. */
const IMPORTED = [
  "Intro  text with   spaces.",
  "* first item\n* second item",
  "<Card title='Setup' href='/setup'>\n  Read the setup guide.\n</Card>",
  "Run `acme start --port 3000` to start.",
  "```bash\nacme start\n```",
].join("\n\n") + "\n";

/** The same page as a writer returns it: Doxa style, one sentence changed. */
const EDITED = [
  "Intro text with spaces.",
  "- first item\n- second item",
  '<Card title="Setup" href="/setup">\n  Read the setup guide.\n</Card>',
  "Run `acme start --port 8080` to start.",
  "```bash\nacme start\n```",
].join("\n\n") + "\n";

describe("mergeUnchangedBlocks", () => {
  it("keeps the old bytes of every block that the edit did not change", () => {
    const { content, changedShare } = mergeUnchangedBlocks(IMPORTED, EDITED);
    expect(content).toBe(IMPORTED.replace("--port 3000", "--port 8080"));
    expect(changedShare).toBeCloseTo(0.2);
  });

  it("gives back the old page byte for byte when nothing changed", () => {
    expect(mergeUnchangedBlocks(IMPORTED, EDITED.replace("8080", "3000"))).toEqual({ content: IMPORTED, changedShare: 0 });
  });

  it("keeps the writer's text for new blocks, and counts them as changed", () => {
    const next = `${EDITED.replace("8080", "3000")}\n## Flags\n\nUse \`--port\` to pick a port.\n`;
    const { content, changedShare } = mergeUnchangedBlocks(IMPORTED, next);
    expect(content.startsWith(IMPORTED.trimEnd())).toBe(true);
    expect(content).toContain("## Flags\n\nUse `--port` to pick a port.");
    expect(changedShare).toBeCloseTo(2 / 7);
  });

  it("counts a removed block as a change", () => {
    const next = EDITED.replace("8080", "3000").replace("\n\n```bash\nacme start\n```", "");
    const { content, changedShare } = mergeUnchangedBlocks(IMPORTED, next);
    expect(content).not.toContain("```bash");
    expect(changedShare).toBeCloseTo(0.2);
  });

  it("returns the new body as a whole change when a version does not parse", () => {
    const broken = "<Card title='open'>\n\nno closing tag {";
    expect(mergeUnchangedBlocks(broken, EDITED)).toEqual({ content: EDITED, changedShare: 1 });
    expect(mergeUnchangedBlocks(IMPORTED, broken)).toEqual({ content: broken, changedShare: 1 });
  });

  it("returns the new body as a whole change when the old page is empty", () => {
    expect(mergeUnchangedBlocks("", EDITED)).toEqual({ content: EDITED, changedShare: 1 });
  });
});
