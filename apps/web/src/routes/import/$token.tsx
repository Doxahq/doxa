import { createFileRoute } from "@tanstack/react-router"

import { ImportPreviewPage } from "~/components/docs-import/import-preview-page"
import { hasDashboardSignIn } from "~/server/dashboard-session"

/** "Keep this site" moves the site into an account, so no site may frame it. */
const IMPORT_PREVIEW_HEADERS = {
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  // The token is a secret: never send it on in a Referer header.
  "Referrer-Policy": "no-referrer",
}

export const Route = createFileRoute("/import/$token")({
  headers: () => IMPORT_PREVIEW_HEADERS,
  // Everybody with the link can read the page. Only "Keep this site" needs an account.
  loader: async () => ({ isSignedIn: await hasDashboardSignIn() }),
  head: () => ({ meta: [{ title: "Docs preview — Doxa" }] }),
  component: ImportPreviewRoute,
})

function ImportPreviewRoute() {
  const { token } = Route.useParams()
  const { isSignedIn } = Route.useLoaderData()
  // A new token is a new page: nothing of the last preview may stay.
  return <ImportPreviewPage key={token} token={token} isSignedIn={isSignedIn} />
}
