import { AlertCircle } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert"

/** Shown in an environment that has no CNAME target, such as local development. */
export function DnsTargetUnavailable() {
  return (
    <Alert variant="destructive">
      <AlertCircle aria-hidden="true" />
      <AlertTitle>DNS configuration unavailable</AlertTitle>
      <AlertDescription>
        Doxa cannot provide the CNAME target for this environment.
      </AlertDescription>
    </Alert>
  )
}
