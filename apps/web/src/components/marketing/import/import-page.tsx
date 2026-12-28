import { Link } from "@tanstack/react-router"
import { Band } from "~/components/marketing/band"
import { Hr } from "~/components/marketing/guides"
import { ImportBox } from "~/components/marketing/import/import-box"
import { ImportHero } from "~/components/marketing/import/import-hero"
import { StepList } from "~/components/marketing/import/step-list"
import { MarketingPage } from "~/components/marketing/marketing-page"
import { SectionHead } from "~/components/marketing/mcp/section-head"
import { SiteFooter } from "~/components/marketing/site-footer"
import { BANDS } from "~/lib/marketing/bands"
import { MIGRATE_TOOLS } from "~/lib/marketing/import"

const STEPS = [
  { title: "Paste a link", text: "The address of your published GitBook or Mintlify docs. A public GitHub repository works too." },
  { title: "Look at the site", text: "You get a private link to your docs on Doxa, and a report that compares each page with your live docs." },
  { title: "Keep it or leave it", text: "Keep the site with a free account. If you do nothing, it goes offline after 24 hours." },
] as const

/** `/import`: see your own docs on Doxa before you create an account. */
export function ImportPage() {
  return (
    <MarketingPage page="import">
      <ImportHero
        chip="Import"
        title={
          <>
            See your docs
            <br />
            <span className="mark">on Doxa</span>
          </>
        }
        lead="Paste the address of your GitBook or Mintlify docs. Doxa reads the published site and makes a Doxa site from it, with the same pages and the same URLs. No export, no GitHub."
      >
        <ImportBox entryPoint="import_page" />
      </ImportHero>
      <Hr label="00 / STEPS" />
      <StepList label="How it works" steps={STEPS} />
      <Hr label="01 / TOOLS" />
      <Band spec={BANDS.plans} style={{ marginTop: "72px" }} />
      <SectionHead
        label="What moves"
        chip="What moves"
        title="Pick your docs tool"
        side={<p>Each page lists the blocks that move, what stays behind, and how to switch your domain.</p>}
      />
      <Hr />
      <section className="col" aria-label="Docs tools">
        <div className="tools">
          {Object.values(MIGRATE_TOOLS).map((tool) => (
            <Link className="tool" key={tool.tool} to={`/migrate/${tool.tool}`}>
              <span className="label">{tool.configFile}</span>
              <h3 className="display">{tool.name}</h3>
              <span className="tool__go">Move from {tool.name} ›</span>
            </Link>
          ))}
        </div>
      </section>
      <Band spec={BANDS.beforeFooter} />
      <SiteFooter />
    </MarketingPage>
  )
}
