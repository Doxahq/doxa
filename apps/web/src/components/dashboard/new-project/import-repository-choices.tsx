import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"
import { parseDocsImportLink } from "@doxahq/contracts/docs-import"

import { RepositoryOption } from "~/components/dashboard/repository-option"
import { githubRepositoriesQueryOptions } from "~/lib/queries/dashboard"

/** The repositories that the GitHub App can read. Without any, the link field is enough. */
export function ImportRepositoryChoices({
  filter,
  link,
  onSelect,
}: {
  filter: string
  link: string
  onSelect: (fullName: string) => void
}) {
  const { data } = useQuery(githubRepositoriesQueryOptions())
  const selected = parseDocsImportLink(link)?.repository.toLowerCase()
  const matches = useMemo(() => {
    const query = (parseDocsImportLink(filter)?.repository ?? filter).trim().toLowerCase()
    return (data?.repositories ?? []).filter((repo) => repo.fullName.toLowerCase().includes(query))
  }, [data, filter])

  if (matches.length === 0) return null
  return (
    <div className="flex flex-col gap-1.5">
      <p id="import-repositories" className="text-sm font-medium text-foreground">
        Or pick a connected repository
      </p>
      <div
        role="group"
        aria-labelledby="import-repositories"
        className="flex max-h-56 flex-col overflow-y-auto rounded-lg border border-border scrollbar-subtle"
      >
        {matches.map((repo, index) => (
          <RepositoryOption
            key={repo.id}
            repo={repo}
            existingProject={null}
            hasDivider={index > 0}
            isSelected={repo.fullName.toLowerCase() === selected}
            onSelect={() => onSelect(repo.fullName)}
          />
        ))}
      </div>
    </div>
  )
}
