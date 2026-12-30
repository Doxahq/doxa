import { Hero } from "@doxahq/docs-prose"
import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react"

import { HERO_PROPS, readProp } from "~/lib/editor/component-props"
import type { MdxAttribute } from "~/lib/editor/mdx-document"

/**
 * The top of a landing page, drawn as the site draws it. A click selects it,
 * and the component bar edits its title, accent and description.
 */
export function HeroView({ node, selected }: ReactNodeViewProps) {
  const attributes = (node.attrs.attributes ?? []) as MdxAttribute[]
  const [title, accent, description] = HERO_PROPS.map((field) => String(readProp(attributes, field)) || undefined)
  const isEmpty = !title && !accent && !description
  return (
    <NodeViewWrapper className="doxa-atom-block" data-selected={selected || undefined}>
      <div contentEditable={false}>
        <Hero title={isEmpty ? "Title" : title} accent={accent} description={isEmpty ? "Select this block to write the top of the page." : description} />
      </div>
    </NodeViewWrapper>
  )
}
