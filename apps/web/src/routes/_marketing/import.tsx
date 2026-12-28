import { createFileRoute } from "@tanstack/react-router"
import { ImportPage } from "~/components/marketing/import/import-page"
import { marketingHead } from "~/lib/marketing/seo"

export const Route = createFileRoute("/_marketing/import")({
  head: () =>
    marketingHead({
      path: "/import",
      title: "Import GitBook or Mintlify docs — Doxa",
      description:
        "Paste the address of your GitBook or Mintlify docs and see them as a Doxa site. No export, no GitHub, no account needed. The preview is free and lasts 24 hours.",
    }),
  component: ImportPage,
})
