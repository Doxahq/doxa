import { createFileRoute } from "@tanstack/react-router"
import { MigratePage } from "~/components/marketing/import/migrate-page"
import { marketingHead } from "~/lib/marketing/seo"

export const Route = createFileRoute("/_marketing/migrate/gitbook")({
  head: () =>
    marketingHead({
      path: "/migrate/gitbook",
      title: "Move your docs from GitBook — Doxa",
      description:
        "Turn your published GitBook docs into a Doxa site, with no export and no GitHub step. Pages, images and navigation move, every old URL is checked, and your old docs stay live until you switch.",
    }),
  component: () => <MigratePage tool="gitbook" />,
})
