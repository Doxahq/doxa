import { useMemo } from "react"

import { CopyValueButton } from "~/components/dashboard/copy-value-button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs"
import {
  createSubpathSetupGuides,
  subpathSitemapLine,
  type SubpathRoute,
  type SubpathSetupGuide,
} from "~/lib/dashboard/subpath-setup-guides"
import { useCopied } from "~/lib/mcp/copied"

const PANEL_CLASS = "overflow-hidden rounded-md border border-border"

/** The proxy rule to add to the customer's own site, for each kind of server. */
export function SubpathSetupGuidePanel({ publicUrl, proxyHostname }: SubpathRoute) {
  const guides = useMemo(
    () => createSubpathSetupGuides({ publicUrl, proxyHostname }),
    [publicUrl, proxyHostname],
  )

  return (
    <section aria-label="Proxy setup" className="flex flex-col gap-2">
      <p className="font-mono text-[11px] tracking-[0.16em] text-label uppercase">Proxy setup</p>
      <Tabs defaultValue={guides[0]?.id}>
        <TabsList className="h-auto flex-wrap justify-start" aria-label="Where your site runs">
          {guides.map((guide) => (
            <TabsTrigger key={guide.id} value={guide.id}>{guide.label}</TabsTrigger>
          ))}
        </TabsList>
        {guides.map((guide) => (
          <TabsContent key={guide.id} value={guide.id}>
            <GuideSteps guide={guide} />
          </TabsContent>
        ))}
      </Tabs>
      <p className="text-xs leading-5 text-muted-foreground">
        Then select Check again. The docs go live at this address when the check passes.
      </p>
    </section>
  )
}

function GuideSteps({ guide }: { guide: SubpathSetupGuide }) {
  return (
    <div className={PANEL_CLASS}>
      <ol className="flex list-decimal flex-col gap-1.5 py-3 pr-3 pl-8 text-sm leading-6 text-muted-foreground marker:font-mono marker:text-xs">
        {guide.steps.map((step) => (
          <li key={step} className="break-words">{step}</li>
        ))}
      </ol>
      {guide.rule ? (
        <CopyableCode label={`${guide.label} rule`} title={guide.rule.place} code={guide.rule.code} />
      ) : null}
    </div>
  )
}

/** What a live subpath still needs on the customer's own site. */
export function SubpathSitemapHint({ publicUrl }: { publicUrl: string }) {
  return (
    <section aria-label="Sitemap" className="flex flex-col gap-2">
      <p className="text-xs leading-5 text-muted-foreground">
        Search engines read robots.txt only at the root of your domain. Add this line to the file of {new URL(publicUrl).hostname}:
      </p>
      <div className={PANEL_CLASS}>
        <CopyableCode label="sitemap line" title="robots.txt" code={subpathSitemapLine(publicUrl)} />
      </div>
    </section>
  )
}

function CopyableCode({ label, title, code }: { label: string; title: string; code: string }) {
  const { copied, copy } = useCopied()

  return (
    <div className="border-t border-border first:border-t-0">
      <div className="flex items-center justify-between gap-2 border-b border-divider py-1 pr-2 pl-3">
        <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">{title}</span>
        <CopyValueButton label={label} isCopied={copied === label} onCopy={() => copy(code, label)} />
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-5 text-foreground scrollbar-subtle">{code}</pre>
    </div>
  )
}
