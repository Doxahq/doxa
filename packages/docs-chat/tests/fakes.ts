import type { DocsChatStreamEvent } from "@doxahq/contracts/docs-chat";

import type { DocsChatContent, DocsChatPage, DocsChatSearchHit, DocsChatSite } from "../src";

export { scriptedProvider, type ScriptedTurn } from "../src/testing";

export const PAGES: Record<string, DocsChatPage> = {
  "/guides/install": {
    href: "/guides/install",
    title: "Install",
    content: "---\ntitle: Install\n---\n\n# Install\n\nRun the installer.\n\n## Requirements\n\nNode 24 or later.\n\n## Upgrade\n\nRun upgrade.\n",
    headings: [
      { id: "install", text: "Install" },
      { id: "requirements", text: "Requirements" },
      { id: "upgrade", text: "Upgrade" },
    ],
  },
  "/reference/client": {
    href: "/reference/client",
    title: "Client",
    content: "---\ntitle: Client\n---\n\n# Client\n\n```ts\ncreateClient({ retries: 3 })\n```\n",
    headings: [{ id: "client", text: "Client" }],
  },
};

export const INSTALL_HIT: DocsChatSearchHit = { href: "/guides/install", title: "Install", snippet: "Node 24 or later.", anchor: "requirements" };

export function fakeContent(hits: DocsChatSearchHit[] = [INSTALL_HIT]) {
  const searches: string[] = [];
  const reads: string[] = [];
  const content: DocsChatContent = {
    async search(query) {
      searches.push(query);
      return hits;
    },
    async readPage(href) {
      reads.push(href);
      return PAGES[href] ?? null;
    },
  };
  return { content, searches, reads };
}

export const SITE: DocsChatSite = {
  name: "Acme",
  pages: [
    { href: "/guides/install", title: "Install" },
    { href: "/reference/client", title: "Client" },
  ],
  support: { url: "https://acme.dev/support", label: "Contact support" },
};

export function collectEvents() {
  const events: DocsChatStreamEvent[] = [];
  return { events, emit: (event: DocsChatStreamEvent) => events.push(event) };
}

/** A fixed id maker, so the event list is stable. */
export function sequentialIds() {
  let next = 0;
  return () => `id-${++next}`;
}
