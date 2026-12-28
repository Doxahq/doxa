import { useNavigate } from "@tanstack/react-router"
import type { DocsImportDto } from "@doxahq/contracts/docs-import"
import { Github } from "lucide-react"

import { ImportNotice } from "~/components/docs-import/import-notice"
import { Button } from "~/components/ui/button"
import { importLinkOf } from "~/lib/docs-import/import-link"
import type { ImportFailureView } from "~/lib/docs-import/import-model"
import { writePendingImport } from "~/lib/docs-import/pending-import"
import { getApiUrl } from "~/lib/platform-api"

/** Why a first import failed. The next step always goes on from the same link. */
export function ImportFailure({ failure, failed }: { failure: ImportFailureView; failed: DocsImportDto }) {
  const navigate = useNavigate()
  const keepLink = () => writePendingImport({ kind: "new", link: importLinkOf(failed), name: "" })

  return (
    <ImportNotice
      tone="danger"
      title={failure.title}
      action={
        failure.action === "none" ? null : failure.action === "install_app" ? (
          <Button size="sm" asChild>
            <a href={getApiUrl("/github/install")} onClick={keepLink}>
              <Github aria-hidden="true" />
              Install the GitHub App
            </a>
          </Button>
        ) : (
          <Button
            size="sm"
            onClick={() => {
              keepLink()
              void navigate({ to: "/dashboard/projects/new", search: { start: "import" } })
            }}
          >
            {failure.action === "try_again" ? "Import again" : "Change the link"}
          </Button>
        )
      }
    >
      <span className="font-mono text-xs text-body">{failed.repository}</span>
      <br />
      {failure.description} Doxa did not keep the empty project.
    </ImportNotice>
  )
}
