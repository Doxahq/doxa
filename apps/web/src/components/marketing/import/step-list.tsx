import type { ImportStep } from "~/lib/marketing/import"

/** Numbered steps in dashed columns, or rows on a phone. */
export function StepList({ label, steps }: { label: string; steps: readonly ImportStep[] }) {
  return (
    <section className="col" aria-label={label}>
      <ol className="steps" style={{ ["--steps" as string]: steps.length }}>
        {steps.map((step, index) => (
          <li className="step" key={step.title}>
            <span className="step__n">{String(index + 1).padStart(2, "0")}</span>
            <h3>{step.title}</h3>
            <p>{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}
