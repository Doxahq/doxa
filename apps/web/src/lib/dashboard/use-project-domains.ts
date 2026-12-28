import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  docsDomainPreparationStage,
  preparesCertificateFirst,
  type CreateDocsDomainInput,
  type DocsDomainCollectionDto,
} from "@doxahq/contracts"
import { docsDomainAddress } from "@doxahq/contracts/docs-public-url"
import { toast } from "sonner"

import {
  appendDomain,
  invalidateProjectDomainQueries,
  removeDomain,
  replaceDomain,
} from "~/lib/dashboard/cache"
import { showPlanLimit } from "~/lib/dashboard/billing-denials"
import { planLimitDetails } from "~/lib/dashboard/billing-model"
import { countCustomDomains, hasReachedCustomDomainLimit } from "~/lib/dashboard/domain-limit"
import { getPendingMutationId } from "~/lib/dashboard/mutation-state"
import { getErrorMessage } from "~/lib/errors"
import { dashboardQueryKeys, docsDomainsQueryOptions } from "~/lib/queries/dashboard"
import { projectImportQueryOptions } from "~/lib/queries/docs-import"
import {
  createDocsDomain,
  deleteDocsDomain,
  refreshDocsDomain,
} from "~/lib/platform-api"

/** The cron finds the records and the DNS change, so the page reads its result. */
const SETUP_POLL_MS = 30_000

function hasSetupInProgress(collection: DocsDomainCollectionDto | undefined): boolean {
  return (collection?.domains ?? []).some((domain) => {
    if (!preparesCertificateFirst(domain)) return false
    const stage = docsDomainPreparationStage(domain)
    return stage === "preparing" || stage === "ready_for_dns"
  })
}

export function useProjectDomains(projectId: string) {
  const queryClient = useQueryClient()
  const [hostname, setHostname] = useState("")
  const [validationError, setValidationError] = useState<string | null>(null)
  // Imported docs are live at their old host, so the answer starts as yes for
  // them. The choice is null until the user answers.
  const importQuery = useQuery(projectImportQueryOptions(projectId))
  const [liveSiteChoice, setLiveSiteChoice] = useState<boolean | null>(null)
  const hasLiveSite = liveSiteChoice ?? Boolean(importQuery.data?.import)
  const domainsQuery = useQuery({
    ...docsDomainsQueryOptions(projectId),
    refetchInterval: (query) => hasSetupInProgress(query.state.data) ? SETUP_POLL_MS : false,
  })
  const createMutation = useMutation({
    mutationFn: (input: CreateDocsDomainInput) => createDocsDomain(projectId, input),
    onSuccess: (domain) => {
      queryClient.setQueryData(
        dashboardQueryKeys.domains(projectId),
        (collection: DocsDomainCollectionDto | undefined) => collection
          ? { ...collection, domains: appendDomain(collection.domains, domain) }
          : collection,
      )
      setHostname("")
      setLiveSiteChoice(null)
    },
    onSettled: () => {
      void invalidateProjectDomainQueries(queryClient, projectId)
    },
  })
  const refreshMutation = useMutation({
    mutationFn: (domainId: string) => refreshDocsDomain(projectId, domainId),
    onSuccess: (domain) => {
      queryClient.setQueryData(
        dashboardQueryKeys.domains(projectId),
        (collection: DocsDomainCollectionDto | undefined) => collection
          ? { ...collection, domains: replaceDomain(collection.domains, domain) }
          : collection,
      )
      toast.success(`Status updated for ${docsDomainAddress(domain)}`)
    },
    onSettled: () => {
      void invalidateProjectDomainQueries(queryClient, projectId)
    },
  })
  const deleteMutation = useMutation({
    mutationFn: async (domainId: string) => {
      await deleteDocsDomain(projectId, domainId)
      return domainId
    },
    onSuccess: (domainId) => {
      queryClient.setQueryData(
        dashboardQueryKeys.domains(projectId),
        (collection: DocsDomainCollectionDto | undefined) => collection
          ? { ...collection, domains: removeDomain(collection.domains, domainId) }
          : collection,
      )
      toast.success("Custom domain deleted")
    },
    onSettled: () => {
      void invalidateProjectDomainQueries(queryClient, projectId)
    },
  })

  async function addDomain(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const normalizedHostname = hostname.trim()
    if (!normalizedHostname) {
      setValidationError("Enter an address.")
      return
    }
    if (createMutation.isPending || !canAddDomain) return

    setValidationError(null)
    await createMutation.mutateAsync({
      hostname: normalizedHostname,
      ...(hasLiveSite ? { certificateMethod: "txt" } : {}),
    }).catch(() => undefined)
  }

  async function refreshDomain(domainId: string) {
    if (refreshMutation.isPending || deleteMutation.isPending) return
    setValidationError(null)
    await refreshMutation.mutateAsync(domainId).catch(() => undefined)
  }

  async function deleteDomain(domainId: string): Promise<string | null> {
    if (deleteMutation.isPending || refreshMutation.isPending) {
      return "Another domain change is already in progress."
    }
    setValidationError(null)
    try {
      await deleteMutation.mutateAsync(domainId)
      return null
    } catch (error) {
      return getErrorMessage(error, "Failed to delete docs domain.")
    }
  }

  const errors = [
    validationError,
    domainsQuery.error ? getErrorMessage(domainsQuery.error, "Failed to load docs domains.") : null,
    // The plan limit dialog explains a 403 plan_limit: no second message here.
    createMutation.error && !planLimitDetails(createMutation.error)
      ? getErrorMessage(createMutation.error, "Failed to add docs domain.")
      : null,
    refreshMutation.error ? getErrorMessage(refreshMutation.error, "Failed to refresh docs domain.") : null,
  ]

  const domains = domainsQuery.data?.domains ?? []
  const customDomainLimit = domainsQuery.data?.customDomainLimit ?? 0
  const isDomainLimitReached = domainsQuery.isSuccess
    && hasReachedCustomDomainLimit(domains, customDomainLimit)
  const canAddDomain = domainsQuery.isSuccess && !isDomainLimitReached

  function showDomainLimit() {
    showPlanLimit("site.custom_domains", customDomainLimit, countCustomDomains(domains))
  }

  return {
    domains,
    customDomainLimit,
    canAddDomain,
    isDomainLimitReached,
    showDomainLimit,
    hostname,
    setHostname,
    hasLiveSite,
    setHasLiveSite: setLiveSiteChoice,
    addDomain,
    refreshDomain,
    deleteDomain,
    isLoading: domainsQuery.isPending,
    isCreating: createMutation.isPending,
    refreshingDomainId: getPendingMutationId(
      refreshMutation.isPending,
      refreshMutation.variables,
    ),
    deletingDomainId: getPendingMutationId(
      deleteMutation.isPending,
      deleteMutation.variables,
    ),
    error: errors.find((message) => message !== null) ?? null,
  }
}
