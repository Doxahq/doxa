import { useEffect } from "react"
import { useNavigate } from "@tanstack/react-router"
import type { ClaimDocsImportInput } from "@doxahq/contracts/docs-import"

import { claimNextStep, keepSiteSignUpUrl } from "~/lib/docs-import/claim"
import { clearPendingImport, readPendingImport, writePendingImport } from "~/lib/docs-import/pending-import"
import type { useImportPreview } from "~/lib/docs-import/use-import-preview"

/**
 * "Keep this site": a visitor signs up first, a repository without the GitHub
 * App needs the app first, and then the site moves into the account. A site
 * import needs the ownership box, which the page checks before it calls
 * `keepSite`.
 *
 * Both ways return to this page. The marker in this browser says that the
 * person already clicked, and whether they ticked the box, so the claim goes
 * on. A link alone never claims a site, because a page load must not change
 * an account.
 */
export function useKeepSite({
  token,
  isSignedIn,
  isReady,
  claim,
}: {
  token: string
  isSignedIn: boolean
  isReady: boolean
  claim: ReturnType<typeof useImportPreview>["claim"]
}) {
  const navigate = useNavigate()
  const { mutate } = claim

  function startClaim(input: ClaimDocsImportInput) {
    mutate(input, {
      onSuccess: (projectId) =>
        void navigate({ to: "/dashboard/projects/$projectId/import", params: { projectId }, replace: true }),
      onError: (error) => {
        if (claimNextStep(error) === "sign_in") openSignUp(token, input)
      },
    })
  }

  useEffect(() => {
    if (!isSignedIn || !isReady) return
    const pending = readPendingImport()
    if (pending?.kind !== "claim" || pending.token !== token) return
    clearPendingImport()
    startClaim(claimInput(pending.confirmOwnership === true))
    // Runs once per visit: the marker is gone after the first run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSignedIn, isReady, token])

  return {
    /** `confirmOwnership`: the person ticked the ownership box of a site import. */
    keepSite: (confirmOwnership: boolean) => {
      const input = claimInput(confirmOwnership)
      if (isSignedIn) startClaim(input)
      else openSignUp(token, input)
    },
    /** For the install link: GitHub returns to `/dashboard`, which opens this page again. */
    rememberSite: () => writePendingImport({ kind: "claim", token }),
  }
}

function claimInput(confirmOwnership: boolean): ClaimDocsImportInput {
  return confirmOwnership ? { confirmOwnership: true } : {}
}

function openSignUp(token: string, input: ClaimDocsImportInput): void {
  writePendingImport({ kind: "claim", token, ...(input.confirmOwnership ? { confirmOwnership: true } : {}) })
  // A full page load: the sign-up page checks the session on the server.
  window.location.assign(keepSiteSignUpUrl(token))
}
