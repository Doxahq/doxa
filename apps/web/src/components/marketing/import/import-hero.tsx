import type { ReactNode } from "react"
import { Hr, Ticks } from "~/components/marketing/guides"
import { SiteNav } from "~/components/marketing/site-nav"

/** The hero of the import and migrate pages, with the paste box as its action. */
export function ImportHero({ chip, title, lead, children }: { chip: string; title: ReactNode; lead: string; children: ReactNode }) {
  return (
    <header className="hero">
      <div className="hero__glow" aria-hidden="true" />
      <Ticks side="l" ticks={[{ top: 140 }, { top: 232, left: "38%" }, { top: 330 }, { top: 448, left: "22%" }]} />
      <Ticks side="r" ticks={[{ top: 120 }, { top: 214, right: "30%" }, { top: 306 }, { top: 430, right: "50%" }]} />
      <SiteNav current="import" />
      <Hr />
      <div className="col">
        <div className="hero__inner">
          <span className="chip">{chip}</span>
          <h1 className="display">{title}</h1>
          <p>{lead}</p>
          {children}
        </div>
      </div>
    </header>
  )
}
