// Copy of the import page and the migrate pages. A claim here must be true for
// the importer (`packages/docs-import`): change both together.

import type { DocsImportTool } from "@doxahq/contracts/docs-import"

/** Sign-up, then the import dialog of the dashboard. A private repository starts there. */
export function signUpToImportUrl(): string {
  return `/signup?redirect=${encodeURIComponent("/dashboard/projects/new?start=import")}`
}

export interface BlockRow {
  /** The block in the old docs. */
  from: string
  /** What it is on Doxa. */
  to: string
}

/** A price on another company's site. It can change, so the page shows when we read it. */
export interface OtherToolPrice {
  plan: string
  price: string
  unit: string
  readOn: string
}

export interface MigrateTool {
  tool: DocsImportTool
  name: string
  /** The file that Doxa looks for. */
  configFile: string
  blocks: readonly BlockRow[]
  /** What the import leaves out. */
  leftOut: readonly string[]
  price: OtherToolPrice
}

const PRICES_READ_ON = "24 December 2026"

export const MIGRATE_TOOLS: Record<DocsImportTool, MigrateTool> = {
  gitbook: {
    tool: "gitbook",
    name: "GitBook",
    configFile: "SUMMARY.md",
    blocks: [
      { from: "Pages in SUMMARY.md", to: "The same navigation, with its groups" },
      { from: "{% hint %}", to: "Note, with its type" },
      { from: "{% tabs %}", to: "Tabs" },
      { from: "{% stepper %}", to: "Steps" },
      { from: "Card tables", to: "Cards" },
      { from: "Expandable sections", to: "Accordion" },
      { from: "Figures and images", to: "Images with their captions, stored on Doxa" },
      { from: "{% openapi-operation %}, {% swagger %}", to: "API reference, when the spec is in the repository" },
      { from: "{% include %}", to: "The text, inside each page that uses it" },
      { from: "Redirects in .gitbook.yaml", to: "Redirects" },
    ],
    leftOut: [
      "Colors and logo",
      "Menu links to other sites",
      "Attached files that are not images",
      "Comments and change requests",
    ],
    price: { plan: "GitBook Premium", price: "$125", unit: "per site each month, billed yearly", readOn: PRICES_READ_ON },
  },
  mintlify: {
    tool: "mintlify",
    name: "Mintlify",
    configFile: "docs.json",
    blocks: [
      { from: "Navigation in docs.json or mint.json", to: "The same navigation, with its groups" },
      { from: "<Note>, <Tip>, <Warning>", to: "Note, with its type" },
      { from: "<Tabs> and <CodeGroup>", to: "Tabs" },
      { from: "<Steps>", to: "Steps" },
      { from: "<Card> and <CardGroup>", to: "Cards" },
      { from: "<Accordion>", to: "Accordion" },
      { from: "<Frame>", to: "Images with their captions, stored on Doxa" },
      { from: "<ParamField>, <ResponseField>", to: "API parameters" },
      { from: "OpenAPI pages", to: "API reference, when the spec is in the repository" },
      { from: "Snippets", to: "The text, inside each page that uses it" },
      { from: "Colors, logo and favicon", to: "Site settings" },
      { from: "Redirects in docs.json", to: "Redirects" },
    ],
    leftOut: [
      "Other languages",
      "The version menu",
      "Your own React components",
      "Custom CSS and scripts",
      "Menu links to other sites",
    ],
    price: { plan: "Mintlify Pro", price: "$450", unit: "each month, billed yearly", readOn: PRICES_READ_ON },
  },
}

export interface ImportStep {
  title: string
  text: string
}

/** From the paste box to the new domain. The old docs stay live until the last step. */
export const SWITCH_STEPS: readonly ImportStep[] = [
  {
    title: "Preview your docs",
    text: "Paste the address of your published docs, or the GitHub link of their repository. Doxa makes a site and a report of what to check.",
  },
  {
    title: "Keep the site",
    text: "Create a free account, and confirm that you own the docs. For a GitHub repository, install the Doxa GitHub App on it.",
  },
  {
    title: "Check every old URL",
    text: "Doxa opens each old URL on the new site and lists the ones that open nothing. Add a redirect for those.",
  },
  {
    title: "Get the certificate first",
    text: "Add your domain and the DNS records that prove you own it. Your old docs do not notice.",
  },
  {
    title: "Change one DNS record",
    text: "Your domain now opens Doxa. To go back, change the record back.",
  },
]

export interface Question {
  question: string
  answer: string
}

export function migrateQuestions(tool: MigrateTool): Question[] {
  return [
    {
      question: "Does Doxa sync with Git?",
      answer:
        "Not today. The import reads your published docs, or your repository when you paste its GitHub link. When you change the docs, click Sync again and Doxa brings the changes over. A page that you edited in Doxa stays as it is. An edit in Doxa does not go back to Git.",
    },
    {
      question: tool.tool === "mintlify" ? "What about my own React components?" : "What about blocks that Doxa does not have?",
      answer:
        tool.tool === "mintlify"
          ? "Doxa does not run them. The text inside a component stays on the page, and the report lists each page to check."
          : "The text inside the block stays on the page, and the report lists each page to check.",
    },
    {
      question: "Do languages and versions move?",
      answer:
        tool.tool === "mintlify"
          ? "Doxa sites have one language and one menu. The default language comes over. Pages of other versions keep their URLs, but the menu shows only the default version. The report lists what it left out."
          : "Doxa sites have one language and one menu. When a repository holds more than one GitBook menu, Doxa imports one and the report lists the others. You can import each other folder as its own project.",
    },
    {
      question: "Do I need GitHub?",
      answer: `No. Doxa reads your published ${tool.name} site, so there is nothing to export and no repository to connect. If your docs are in a GitHub repository, you can paste its link instead.`,
    },
    {
      question: "Can I import a private repository?",
      answer:
        "Yes, with an account. Sign up, install the Doxa GitHub App on the repository, and import it from the dashboard. The preview without an account works for published sites and public repositories only.",
    },
    {
      question: "How do I know that nothing is missing?",
      answer:
        "Paste the address of your live docs. After the import, Doxa compares each page with the live one: headings, text, code, links and images. It lists each difference, with a link to both pages. A preview compares up to 200 pages, and a project compares all of them.",
    },
    {
      question: `What does Doxa read, GitHub or ${tool.name}?`,
      answer: `Your published ${tool.name} site: each page as your readers see it, with its images and its URL. Before you keep the site, you confirm that you own the docs or have the right to copy them. If you paste a GitHub link instead, Doxa reads the repository.`,
    },
    {
      question: "Will search engines find my docs twice?",
      answer:
        "No. Doxa hides the new address from search engines while your old docs are live. Your own domain is visible as soon as you move it.",
    },
    {
      question: "What if I want to go back?",
      answer: `The import only reads your docs, so your docs on ${tool.name} do not change. Point the DNS record back and your old site is live again. You can also export your Doxa pages as files.`,
    },
    {
      question: "Does the import use AI?",
      answer:
        "No. It converts your files by fixed rules, so your words do not change. Doxabot, our writing agent, does not work on an imported site yet.",
    },
  ]
}
