import { useEffect, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import type { DocsImportLookupDto } from "@doxahq/contracts/docs-import"

import { importLinkKind } from "~/lib/docs-import/import-link"
import { importErrorView } from "~/lib/docs-import/import-model"
import { importLookupQueryOptions } from "~/lib/queries/docs-import"

/** How long the field waits after the last key before it asks. A paste asks at once. */
export const LOOKUP_DELAY_MS = 400

export type ImportLookupState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "found"; lookup: DocsImportLookupDto }
  | { status: "failed"; error: Error }

/**
 * What the pasted link points to, before the import starts: the docs tool and
 * the page count of a site, or the repository. It asks only for a link that
 * the API takes, after a pause in typing, and a newer link cancels the older
 * request (the query reads the abort signal).
 */
export function useImportLookup(link: string): { state: ImportLookupState; onPaste: () => void } {
  const candidate = importLinkKind(link) === null ? null : link.trim()
  // A link that is already in the field when the form opens asks at once.
  const [settled, setSettled] = useState<string | null>(candidate)
  const pasted = useRef(false)

  useEffect(() => {
    const delay = pasted.current ? 0 : LOOKUP_DELAY_MS
    pasted.current = false
    if (candidate === null) return
    const timer = setTimeout(() => setSettled(candidate), delay)
    return () => clearTimeout(timer)
  }, [candidate])

  const isCurrent = candidate !== null && settled === candidate
  const query = useQuery({ ...importLookupQueryOptions(candidate ?? ""), enabled: isCurrent })

  return {
    state: isCurrent ? lookupState(query) : { status: "idle" },
    onPaste: () => {
      pasted.current = true
    },
  }
}

function lookupState(query: { data: DocsImportLookupDto | undefined; error: Error | null }): ImportLookupState {
  if (query.data) return { status: "found", lookup: query.data }
  return query.error ? { status: "failed", error: query.error } : { status: "loading" }
}

/**
 * True when the answer lets the import start: Doxa found the docs, or the
 * lookup failed for a reason that the import itself can get past (Doxa did
 * not answer, a limit of the lookup). A link that points to no docs that Doxa
 * can read needs another link first.
 */
export function lookupAllowsImport(state: ImportLookupState): boolean {
  if (state.status === "found") return true
  return state.status === "failed" && importErrorView(state.error).action !== "other_link"
}
