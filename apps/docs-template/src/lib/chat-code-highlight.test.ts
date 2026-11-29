import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import { describe, expect, test } from "vitest";

import { CHAT_REHYPE_PLUGINS } from "./chat-code-highlight";

function renderFence(language: string, code: string): string {
  return renderToStaticMarkup(
    createElement(
      Markdown,
      { rehypePlugins: CHAT_REHYPE_PLUGINS },
      `\`\`\`${language}\n${code}\n\`\`\``
    )
  );
}

describe("chat code colors", () => {
  test.each([
    ["typescript", "const ready: boolean = true;"],
    ["python", "def ready():\n    return True"],
    ["bash", "pnpm install --frozen-lockfile"],
    ["sh", "export PORT=3000"],
    ["yaml", "port: 3000"],
  ])("colors %s from the common set", (language, code) => {
    expect(renderFence(language, code)).toContain('class="token');
  });

  test.each([
    ["tsx", "export const App = () => <Widget size={2} />;"],
    ["jsx", "const app = <Widget />;"],
    ["toml", '[server]\nport = 3000\nname = "api"'],
    ["dockerfile", "FROM node:24\nRUN pnpm install"],
    ["graphql", "query { site { name } }"],
    ["http", "GET /v1/sites HTTP/1.1\nHost: api.example.com"],
    ["powershell", "Get-ChildItem -Path ."],
    ["shell-session", "$ pnpm dev\nready on port 3000"],
    ["protobuf", 'syntax = "proto3";\nmessage Site { string name = 1; }'],
    ["hcl", 'resource "aws_s3_bucket" "docs" {\n  bucket = "docs"\n}'],
  ])("colors %s, which docs often use", (language, code) => {
    expect(renderFence(language, code)).toContain('class="token');
  });

  test("shows a language outside the set as plain code", () => {
    const html = renderFence("cobol", "DISPLAY 'READY'.");

    expect(html).toContain("DISPLAY &#x27;READY&#x27;.");
    expect(html).not.toContain('class="token');
  });
});
