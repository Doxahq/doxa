import { ApiRequestError } from "~/lib/api-errors"

/** The sign-up page, which returns to the preview. The token stays in the URL of the return path. */
export function keepSiteSignUpUrl(token: string): string {
  return `/signup?redirect=${encodeURIComponent(importPreviewPath(token))}`
}

export function importPreviewPath(token: string): string {
  return `/import/${encodeURIComponent(token)}`
}

/** What a refused claim needs next. */
export type ClaimNextStep = "sign_in" | "install_app" | "show_error"

export function claimNextStep(error: unknown): ClaimNextStep {
  if (!(error instanceof ApiRequestError)) return "show_error"
  if (error.status === 401) return "sign_in"
  return error.code === "repository_app_required" ? "install_app" : "show_error"
}
