import { useState } from "react"
import { AlertCircle, Loader2, Trash2 } from "lucide-react"
import type { DocsDomainKind } from "@doxahq/contracts"

import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert"
import { Button } from "~/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog"

interface DocsDomainDeleteDialogProps {
  /** `docs.example.com` or `example.com/docs`. */
  address: string
  kind: DocsDomainKind
  disabled: boolean
  isDeleting: boolean
  onDelete: () => Promise<string | null>
}

export function DocsDomainDeleteDialog({
  address,
  kind,
  disabled,
  isDeleting,
  onDelete,
}: DocsDomainDeleteDialogProps) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function handleOpenChange(nextOpen: boolean): void {
    if (!nextOpen && isDeleting) return
    if (nextOpen) setError(null)
    setOpen(nextOpen)
  }

  async function confirmDelete(): Promise<void> {
    if (isDeleting) return

    setError(null)
    const next = getDeleteDialogState(await onDelete())
    setError(next.error)
    setOpen(next.open)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
        >
          <Trash2 aria-hidden="true" />
          Delete
        </Button>
      </DialogTrigger>
      <DialogContent
        className="shadow-none"
        onEscapeKeyDown={(event) => {
          if (isDeleting) event.preventDefault()
        }}
        onPointerDownOutside={(event) => {
          if (isDeleting) event.preventDefault()
        }}
      >
        <DocsDomainDeleteContent
          address={address}
          kind={kind}
          error={error}
          isDeleting={isDeleting}
          onDelete={() => void confirmDelete()}
        />
      </DialogContent>
    </Dialog>
  )
}

export function getDeleteDialogState(error: string | null): {
  open: boolean
  error: string | null
} {
  return { open: error !== null, error }
}

/** What a delete does, and what stays for the customer to remove. */
const DELETE_EFFECTS: Record<"hostname" | "subpath", { effect: string; leftover: string }> = {
  hostname: {
    effect: "This permanently removes the custom hostname from Doxa and Cloudflare. Your documentation remains available on its Doxa domain. You can connect this hostname to another project.",
    leftover: "Doxa does not remove the CNAME from your DNS provider.",
  },
  subpath: {
    effect: "Doxa stops serving your documentation at this address. Your documentation remains available on its Doxa domain.",
    leftover: "Doxa cannot remove the proxy rule from your site.",
  },
}

export function DocsDomainDeleteContent({
  address,
  kind,
  error,
  isDeleting,
  onDelete,
}: {
  address: string
  kind: DocsDomainKind
  error: string | null
  isDeleting: boolean
  onDelete: () => void
}) {
  const { effect, leftover } = DELETE_EFFECTS[kind === "subpath" ? "subpath" : "hostname"]

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-balance">Delete domain?</DialogTitle>
        <DialogDescription className="break-all text-pretty">
          {address}
        </DialogDescription>
      </DialogHeader>

      <DialogBody className="space-y-4">
        <p className="text-sm leading-6 text-muted-foreground">
          {effect}
        </p>
        <p className="text-sm leading-6 text-foreground">
          Links to this address stop working, because Doxa cannot redirect them. {leftover}
        </p>

        {error ? (
          <Alert variant="destructive" aria-live="polite">
            <AlertCircle aria-hidden="true" />
            <AlertTitle>Could not delete domain</AlertTitle>
            <AlertDescription className="break-words">{error}</AlertDescription>
          </Alert>
        ) : null}
      </DialogBody>

      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline" size="sm" disabled={isDeleting}>
            Keep domain
          </Button>
        </DialogClose>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          disabled={isDeleting}
          onClick={onDelete}
        >
          {isDeleting ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : (
            <Trash2 aria-hidden="true" />
          )}
          {isDeleting ? "Deleting…" : "Delete domain"}
        </Button>
      </DialogFooter>
    </>
  )
}
