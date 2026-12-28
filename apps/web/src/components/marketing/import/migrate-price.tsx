import { Link } from "@tanstack/react-router"
import { SectionHead } from "~/components/marketing/mcp/section-head"
import type { OtherToolPrice } from "~/lib/marketing/import"
import { PLANS } from "~/lib/marketing/pricing"

/** The Doxa plans that an imported site can use, next to the price of the old tool. */
export function MigratePrice({ other }: { other: OtherToolPrice }) {
  const plans = PLANS.filter((plan) => plan.id !== "enterprise")
  return (
    <>
      <SectionHead
        label="Price"
        chip="Price"
        title="The import is free"
        side={<p>On every plan, with no credits. A site of any size can go live on Free.</p>}
      />
      <section className="col" aria-label="Prices">
        <div className="prices">
          {plans.map((plan) => (
            <div className="price" key={plan.id}>
              <span className="label">Doxa {plan.name}</span>
              <p className="price__n">
                {typeof plan.price === "string" ? plan.price : plan.price.ph} <span>{plan.per}</span>
              </p>
              <p>{plan.offer ? `${plan.sub}. ${plan.offer}.` : `${plan.sub}. With a “Powered by Doxa” badge.`}</p>
            </div>
          ))}
          <div className="price price--other">
            <span className="label">{other.plan}</span>
            <p className="price__n">
              {other.price} <span>{other.unit}</span>
            </p>
            <p>Read on their pricing page on {other.readOn}. It can change.</p>
          </div>
        </div>
        <Link className="prices__all" to="/pricing">
          Compare the Doxa plans ›
        </Link>
      </section>
    </>
  )
}
