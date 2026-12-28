import { DOCS_IMPORT_TOOLS, type DocsImportToolInfo } from "@doxahq/contracts/docs-import"

import { ImportToolMark } from "~/components/docs-import/import-tool-mark"

/**
 * The docs tools above the paste box, ready tools first. A ready tool is a
 * button that picks it. A tool that Doxa does not import yet only says
 * "Coming soon": a visitor without an account has no way to ask for it.
 */
export function ImportToolRow({
  selected,
  onSelect,
}: {
  selected: DocsImportToolInfo | null
  onSelect: (tool: DocsImportToolInfo) => void
}) {
  return (
    <div className="ibox__tools" role="group" aria-label="Docs tools">
      {DOCS_IMPORT_TOOLS.map((info) =>
        info.state === "ready" ? (
          <button
            key={info.tool}
            type="button"
            className="ibox__tool ibox__tool--ready"
            aria-pressed={selected?.tool === info.tool}
            onClick={() => onSelect(info)}
          >
            <ImportToolMark tool={info.tool} className="ibox__mark" />
            <b>{info.name}</b>
            <span>Ready</span>
          </button>
        ) : (
          <div key={info.tool} className="ibox__tool">
            <ImportToolMark tool={info.tool} className="ibox__mark" />
            <b>{info.name}</b>
            <span>Coming soon</span>
          </div>
        ),
      )}
    </div>
  )
}
