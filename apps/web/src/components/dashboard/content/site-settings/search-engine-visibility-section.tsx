import { SettingsSection, SwitchRow } from "~/components/dashboard/content/site-settings/fields/controls"
import { useSiteSettingsContext } from "~/components/dashboard/content/site-settings/site-settings-context"
import { Bar, SkeletonRegion } from "~/components/dashboard/skeletons/skeleton-kit"
import { useDocsSearchVisibility } from "~/lib/dashboard/use-docs-search-visibility"

/** Hides the site's `doxa.page` hostname from search engines. It is no part of the site config, so it needs no publish. */
export function SearchEngineVisibilitySection() {
  const { projectId, readOnly } = useSiteSettingsContext()
  const { visibility, loadError, setHidden, isSaving, saveError } = useDocsSearchVisibility(projectId)

  return (
    <SettingsSection title="Search engines" description="This applies to the live site at once, without a publish.">
      {loadError ? <p role="alert" className="text-sm text-destructive">{loadError}</p> : null}
      {!visibility && !loadError ? <VisibilityRowSkeleton /> : null}
      {visibility ? (
        <SwitchRow
          id="site-hidden-from-search-engines"
          title={`Hide ${visibility.hostname} from search engines`}
          description="Turn this on while the same docs are live at another address, so that search engines do not find two copies. Your custom domain is always visible."
          checked={visibility.hiddenFromSearchEngines}
          onCheckedChange={setHidden}
          disabled={readOnly || isSaving}
        />
      ) : null}
      {saveError ? <p role="alert" className="text-sm text-destructive">{saveError}</p> : null}
    </SettingsSection>
  )
}

/** The switch row while its hostname loads, at the same height. */
function VisibilityRowSkeleton() {
  return (
    <SkeletonRegion label="Loading the search engine setting" className="flex items-start justify-between gap-6 py-3">
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex h-5 items-center"><Bar width="18rem" height="0.75rem" /></div>
        <div className="flex h-10 items-center"><Bar width="80%" height="0.65rem" /></div>
      </div>
      <Bar width="2.25rem" height="1.25rem" className="rounded-full" />
    </SkeletonRegion>
  )
}
