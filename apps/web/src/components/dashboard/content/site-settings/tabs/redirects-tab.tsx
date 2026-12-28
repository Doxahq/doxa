import { useState } from "react"
import { Plus, Search, Trash2 } from "lucide-react"
import { SITE_REDIRECT_LIMITS, type DocsRedirect } from "@doxahq/site-config"

import { Button } from "~/components/ui/button"
import { SettingsSection, TextInput } from "~/components/dashboard/content/site-settings/fields/controls"
import {
  FieldMessages,
  ValidatedField,
} from "~/components/dashboard/content/site-settings/fields/validated-field"
import { useSiteSettingsContext } from "~/components/dashboard/content/site-settings/site-settings-context"
import { removeItem, replaceItem, withRedirects } from "~/lib/dashboard/site-settings-edits"
import { issuesAt } from "~/lib/dashboard/site-settings-issues"

const POINTER = "/redirects"
const SEARCH_THRESHOLD = 10
/** Each row has two inputs, and a list can hold 1,000 rows. */
const ROWS_PER_STEP = 50

interface RedirectSearch {
  query: string
  /** The rows that matched when the person typed the query. A row stays while it is edited. */
  indexes: number[]
}

/** The redirects of the site, newest first. */
export function RedirectsTab() {
  const { state } = useSiteSettingsContext()
  const redirects = state.config.redirects ?? []
  const [search, setSearch] = useState<RedirectSearch | null>(null)
  const [rowLimit, setRowLimit] = useState(ROWS_PER_STEP)
  const [addedIndex, setAddedIndex] = useState<number | null>(null)

  const listIssues = issuesAt(state.issues, POINTER).filter(state.isIssueVisible)
  const matching = [...(search?.indexes ?? redirects.keys())].reverse()
  const invalid = invalidRows(state.issues)
  // A row with an error always shows, so the issue summary can lead to it.
  const rows = matching.filter((index, position) => position < rowLimit || invalid.has(index))

  const save = (next: DocsRedirect[]) => state.update((current) => withRedirects(current, next))

  function find(query: string) {
    setRowLimit(ROWS_PER_STEP)
    setSearch(query.trim() ? { query, indexes: matchingRows(redirects, query) } : null)
  }

  function add() {
    setSearch(null)
    setAddedIndex(redirects.length)
    save([...redirects, { from: "", to: "" }])
  }

  function remove(index: number) {
    setAddedIndex(null)
    setSearch((current) =>
      current && {
        ...current,
        indexes: current.indexes.filter((row) => row !== index).map((row) => (row > index ? row - 1 : row)),
      },
    )
    save(removeItem(redirects, index))
  }

  return (
    <SettingsSection
      title="Redirects"
      description="When you rename or move a published page, Doxa adds its redirect here. A page always wins over a redirect from the same path. End both paths with /* to move everything below a path."
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          disabled={redirects.length >= SITE_REDIRECT_LIMITS.entries}
          onClick={add}
        >
          <Plus aria-hidden="true" />
          Add redirect
        </Button>
      }
    >
      <FieldMessages issues={listIssues} />
      {redirects.length > SEARCH_THRESHOLD ? (
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <TextInput
            type="search"
            aria-label="Search redirects"
            placeholder="Search redirects…"
            value={search?.query ?? ""}
            onValueChange={find}
            className="pl-9"
          />
        </div>
      ) : null}
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
          {search ? "No redirect matches." : "No redirects yet."}
        </p>
      ) : (
        <ul className="overflow-hidden rounded-lg border border-border">
          {rows.map((index) => (
            <RedirectRow
              key={index}
              pointer={`${POINTER}/${index}`}
              redirect={redirects[index]}
              autoFocus={index === addedIndex}
              onChange={(next) => save(replaceItem(redirects, index, next))}
              onRemove={() => remove(index)}
            />
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-[10px] tracking-[0.12em] text-label uppercase">
          {redirects.length} of {SITE_REDIRECT_LIMITS.entries}
        </span>
        {rows.length < matching.length ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRowLimit((limit) => limit + ROWS_PER_STEP)}
          >
            Show more
          </Button>
        ) : null}
      </div>
    </SettingsSection>
  )
}

function RedirectRow({
  pointer,
  redirect,
  autoFocus,
  onChange,
  onRemove,
}: {
  pointer: string
  redirect: DocsRedirect
  autoFocus: boolean
  onChange: (redirect: DocsRedirect) => void
  onRemove: () => void
}) {
  const name = redirect.from ? `Redirect from ${redirect.from}` : "New redirect"
  return (
    <li
      aria-label={name}
      className="grid gap-3 border-t border-border p-3 first:border-t-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
    >
      <ValidatedField pointer={`${pointer}/from`} label="From">
        {(control) => (
          <TextInput
            {...control}
            value={redirect.from}
            onValueChange={(from) => onChange({ ...redirect, from })}
            placeholder="/old-page"
            className="font-mono text-xs"
            spellCheck={false}
            autoFocus={autoFocus}
          />
        )}
      </ValidatedField>
      <ValidatedField pointer={`${pointer}/to`} label="To">
        {(control) => (
          <TextInput
            {...control}
            value={redirect.to}
            onValueChange={(to) => onChange({ ...redirect, to })}
            placeholder="/new-page"
            className="font-mono text-xs"
            spellCheck={false}
          />
        )}
      </ValidatedField>
      {/* The label height above the inputs, so the button lines up with them. */}
      <div className="flex items-start sm:pt-[26px]">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-9 hover:text-destructive"
          onClick={onRemove}
          aria-label={`Remove ${name.toLowerCase()}`}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
    </li>
  )
}

function matchingRows(redirects: readonly DocsRedirect[], query: string): number[] {
  const text = query.trim().toLowerCase()
  return redirects.flatMap(({ from, to }, index) =>
    from.toLowerCase().includes(text) || to.toLowerCase().includes(text) ? [index] : [],
  )
}

function invalidRows(issues: readonly { path: string; severity: string }[]): Set<number> {
  return new Set(
    issues.flatMap(({ path, severity }) => {
      const row = severity === "error" ? /^\/redirects\/(\d+)\//.exec(path)?.[1] : undefined
      return row === undefined ? [] : [Number(row)]
    }),
  )
}
