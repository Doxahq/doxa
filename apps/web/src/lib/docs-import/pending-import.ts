import { z } from "zod"

const STORAGE_KEY = "doxa:pending-import"
const MAX_AGE_MS = 60 * 60 * 1000

/**
 * An import that waits for a sign-up or for the GitHub App. `claim` is a
 * public preview that the person wants to keep, with the ownership box that
 * the person ticked for a site. `new` is the dialog of the new project page,
 * with what the person typed.
 */
const pendingImportSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("claim"), token: z.string().min(1), confirmOwnership: z.literal(true).optional() }),
  z.object({ kind: z.literal("new"), link: z.string(), name: z.string() }),
])
export type PendingImport = z.infer<typeof pendingImportSchema>

const storedSchema = z.object({ savedAt: z.number(), pending: pendingImportSchema })

/**
 * GitHub returns to `/dashboard?github=connected` after the app install, and a
 * verification email can open in a new tab. This remembers where to go on, so
 * it is in `localStorage`, for one hour.
 */
export function writePendingImport(pending: PendingImport, now: number = Date.now()): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ savedAt: now, pending }))
  } catch {
    // Storage can be unavailable in private or restricted browser contexts.
  }
}

export function readPendingImport(now: number = Date.now()): PendingImport | null {
  try {
    const stored = storedSchema.safeParse(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"))
    return stored.success && now - stored.data.savedAt < MAX_AGE_MS ? stored.data.pending : null
  } catch {
    return null
  }
}

export function clearPendingImport(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage can be unavailable in private or restricted browser contexts.
  }
}
