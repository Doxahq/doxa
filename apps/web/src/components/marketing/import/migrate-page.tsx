import type { DocsImportTool } from "@doxahq/contracts/docs-import"
import { Link } from "@tanstack/react-router"
import { Band } from "~/components/marketing/band"
import { Hr } from "~/components/marketing/guides"
import { ImportBox } from "~/components/marketing/import/import-box"
import { ImportHero } from "~/components/marketing/import/import-hero"
import { MigratePrice } from "~/components/marketing/import/migrate-price"
import { StepList } from "~/components/marketing/import/step-list"
import { MarketingPage } from "~/components/marketing/marketing-page"
import { SectionHead } from "~/components/marketing/mcp/section-head"
import { SiteFooter } from "~/components/marketing/site-footer"
import { BANDS } from "~/lib/marketing/bands"
import { MIGRATE_TOOLS, migrateQuestions, SWITCH_STEPS, type MigrateTool, type Question } from "~/lib/marketing/import"
import { CONTACT_EMAIL, CONTACT_URL } from "~/lib/marketing/links"

/** `/migrate/gitbook` and `/migrate/mintlify`: what moves, how to switch, and what it costs. */
export function MigratePage({ tool: toolId }: { tool: DocsImportTool }) {
  const tool = MIGRATE_TOOLS[toolId]
  return (
    <MarketingPage page="import">
      <ImportHero
        chip={`From ${tool.name}`}
        title={
          <>
            Move from {tool.name}
            <br />
            <span className="mark">and keep your URLs</span>
          </>
        }
        lead={`Paste the address of your ${tool.name} docs. Doxa reads the published site and turns it into a Doxa site. Your old docs stay live until you change one DNS record.`}
      >
        <ImportBox entryPoint={`migrate_${toolId}`} />
      </ImportHero>

      {/* [BEFORE/AFTER: one real docs page on the old tool and the same page on Doxa, from a
          customer who agreed to it. Keep this out of the page until both screenshots exist.] */}

      <Hr label="00 / MOVES" />
      <SectionHead
        label="What moves"
        chip="What moves"
        title="Block by block"
        side={<p>The import follows fixed rules and uses no AI, so your words do not change. A report lists each page to check.</p>}
      />
      <Hr />
      <BlockTable tool={tool} />
      <Hr label="01 / SWITCH" />
      <Band spec={BANDS.plans} style={{ marginTop: "72px" }} />
      <SectionHead
        label="The switch"
        chip="The switch"
        title="Your old docs stay live"
        side={<p>The domain moves last. Before that, you can change your mind at any step.</p>}
      />
      <Hr />
      <StepList label="Steps of the switch" steps={SWITCH_STEPS} />
      <Hr label="02 / PRICE" />
      <MigratePrice other={tool.price} />
      <Hr label="03 / FAQ" />
      <MigrateFaq questions={migrateQuestions(tool)} />
      <Band spec={BANDS.beforeCta} />
      <section className="col" aria-label="Start">
        <div className="cta">
          <h2 className="display">
            See your own docs first,
            <br />
            <span className="mark">then decide</span>
          </h2>
          <div className="row">
            <a className="btn btn--light" href="#import-repository">
              Preview my docs ›
            </a>
            <Link className="btn btn--line" to="/pricing">
              See pricing ›
            </Link>
          </div>
        </div>
      </section>
      <Band spec={BANDS.beforeFooter} />
      <SiteFooter />
    </MarketingPage>
  )
}

function BlockTable({ tool }: { tool: MigrateTool }) {
  return (
    <section className="col" aria-label={`${tool.name} blocks on Doxa`}>
      <div className="moves">
        <table>
          <thead>
            <tr>
              <th scope="col">On {tool.name}</th>
              <th scope="col">On Doxa</th>
            </tr>
          </thead>
          <tbody>
            {tool.blocks.map((block) => (
              <tr key={block.from}>
                <th scope="row">{block.from}</th>
                <td>{block.to}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="moves__out">
          <span className="label">What stays behind</span>
          <ul>
            {tool.leftOut.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

function MigrateFaq({ questions }: { questions: readonly Question[] }) {
  return (
    <section className="col" aria-label="Questions">
      <div className="faq">
        <div className="faq__aside">
          <span className="chip" style={{ width: "fit-content" }}>
            FAQ
          </span>
          <h2 className="display">Questions</h2>
          <p>
            Something not covered here? Write to{" "}
            <a className="faq__mail" href={CONTACT_URL}>
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </div>
        <div className="faq__list">
          {questions.map(({ question, answer }, index) => (
            <details key={question} open={index === 0}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}
