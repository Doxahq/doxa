import type { ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { Check } from "lucide-react"
import {
  certificateRenewalRecordName,
  docsDomainPreparationRecords,
  docsDomainPreparationStage,
  type DocsDomainDto,
  type DocsDomainPreparationRecord,
} from "@doxahq/contracts"

import { DomainPill } from "~/components/dashboard/dashboard-status"
import { DnsRecordFields } from "~/components/dashboard/dns-record-fields"
import { DnsSetupGuide } from "~/components/dashboard/dns-setup-guide"
import { DnsTargetUnavailable } from "~/components/dashboard/dns-target-unavailable"
import { ImportDomainLockNotice } from "~/components/dashboard/import-domain-lock-notice"
import { getDnsRecordNameValue } from "~/lib/dashboard/dns-setup-guides"
import { docsDomainDnsHostQueryOptions } from "~/lib/queries/dashboard"
import { cn } from "~/lib/utils"

type StepState = "done" | "current" | "later"

/**
 * The steps that move a live site without a certificate error. The CNAME
 * record shows only in step 3, so nobody changes it too early.
 */
export function PreparedDomainSteps({ domain }: { domain: DocsDomainDto }) {
  const stage = docsDomainPreparationStage(domain)
  const records = docsDomainPreparationRecords(domain)
  const hasCertificate = domain.providerSslStatus === "active"
  const canChangeDns = stage === "ready_for_dns" || stage === "switched"
  const hasAllRecords = records.length > 0 && records.every((record) => record.isFound)

  return (
    <ol aria-label="Steps to move your live site" className="flex flex-col gap-5">
      <Step
        number={1}
        title="Add these DNS records"
        state={hasCertificate || hasAllRecords ? "done" : "current"}
      >
        <PreparationRecords domain={domain} records={records} />
      </Step>
      <Step
        number={2}
        title={hasCertificate ? "Certificate ready" : "Doxa gets the certificate"}
        state={hasCertificate ? "done" : hasAllRecords ? "current" : "later"}
      >
        {hasCertificate ? null : (
          <StepText>This takes a few minutes after your DNS host publishes the records. Your live site does not change.</StepText>
        )}
      </Step>
      <Step number={3} title="Change the CNAME record" state={hasCertificate ? "current" : "later"}>
        {stage === "locked" ? <ImportDomainLockNotice projectId={domain.projectId} /> : null}
        {canChangeDns ? <CnameChange domain={domain} /> : null}
        {!hasCertificate ? (
          <StepText>Doxa shows the new record when the certificate is ready. Do not change the current record yet.</StepText>
        ) : null}
      </Step>
      <Step number={4} title="Live on Doxa" state="later">
        <StepText>Doxa checks the address every few minutes, and sends an email when your docs are live there.</StepText>
      </Step>
    </ol>
  )
}

/** What must stay after the move. Without the record, the certificate cannot renew by itself through DNS. */
export function CertificateRenewalHint({ domain }: { domain: DocsDomainDto }) {
  const name = certificateRenewalRecordName(domain)
  if (!name) return null

  return (
    <StepText>
      Keep the CNAME record <span className="font-mono break-all text-foreground">{name}</span>. It renews the certificate.
    </StepText>
  )
}

function Step({
  number,
  title,
  state,
  children,
}: {
  number: number
  title: string
  state: StepState
  children?: ReactNode
}) {
  return (
    <li className="flex items-start gap-3" aria-current={state === "current" ? "step" : undefined}>
      <span
        aria-hidden="true"
        className={cn(
          "flex size-6 shrink-0 items-center justify-center rounded-sm border font-mono text-xs",
          state === "done" && "border-success/50 bg-success/10 text-success",
          state === "current" && "border-primary/50 bg-primary/10 text-foreground",
          state === "later" && "border-border text-muted-foreground",
        )}
      >
        {state === "done" ? <Check className="size-3.5" /> : number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <h3 className={cn("text-sm leading-6 font-medium", state === "later" ? "text-muted-foreground" : "text-foreground")}>
          <span className="sr-only">{`Step ${number}${state === "done" ? ", done" : ""}: `}</span>
          {title}
        </h3>
        {children}
      </div>
    </li>
  )
}

function StepText({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-5 text-muted-foreground">{children}</p>
}

function PreparationRecords({
  domain,
  records,
}: {
  domain: DocsDomainDto
  records: readonly DocsDomainPreparationRecord[]
}) {
  // The CNAME guide of step 3 reads the same lookup, so both show names in one form.
  const zone = useQuery(docsDomainDnsHostQueryOptions(domain.projectId, domain.id)).data?.zone ?? null

  if (records.length === 0) {
    return domain.providerSslStatus === "active" ? null : (
      <StepText>Doxa is creating the records. Select Check again in a minute.</StepText>
    )
  }

  return (
    <>
      <StepText>
        They do not move your site. Keep them until your docs are live. If your DNS host has a proxy, turn it off for these records.
      </StepText>
      <ul className="flex flex-col gap-3">
        {records.map((record) => (
          <li key={`${record.type} ${record.name} ${record.value}`} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-foreground">
              {record.purpose === "certificate" ? "For the certificate" : "Proves that the address is yours"}
              <DomainPill
                label={record.isFound ? "found" : "not found yet"}
                tone={record.isFound ? "success" : "warning"}
              />
            </div>
            <DnsRecordFields
              fields={[
                { label: "Type", value: record.type },
                { label: "Name", value: getDnsRecordNameValue(record.name, zone), copyLabel: `${record.purpose} record name` },
                { label: "Value", value: record.value, copyLabel: `${record.purpose} record value` },
              ]}
            />
            {record.type === "CNAME" ? (
              <StepText>If a TXT record with this name exists, delete it. It blocks the certificate.</StepText>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  )
}

function CnameChange({ domain }: { domain: DocsDomainDto }) {
  if (!domain.dnsRecord) return <DnsTargetUnavailable />

  return (
    <>
      <StepText>
        Replace the current record of {domain.hostname} with this one. Visitors move to Doxa when the DNS change reaches them.
      </StepText>
      {domain.providerStatus === "active" ? null : (
        <StepText>
          The record that proves that the address is yours was not found yet. Wait for it, unless your DNS is on Cloudflare: then the check can pass only after this change, and the address can be offline for a few minutes. Select Check again directly after the change.
        </StepText>
      )}
      <DnsSetupGuide domain={domain} record={domain.dnsRecord} />
    </>
  )
}
