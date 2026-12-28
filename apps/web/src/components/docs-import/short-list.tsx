import { useState, type ReactNode } from "react"

import { Button } from "~/components/ui/button"
import { formatCount } from "~/lib/docs-import/import-model"

/** Rows that a list shows before "Show all". */
const SHORT_LIST = 8

/** Rows of a long list: a few first, then all. The API keeps the first rows of a very long list only. */
export function ShortList<T>({
  items,
  total,
  renderItem,
}: {
  items: readonly T[]
  /** The full count, which can be larger than `items`. */
  total: number
  renderItem: (item: T) => ReactNode
}) {
  const [showsAll, setShowsAll] = useState(false)
  const visible = showsAll ? items : items.slice(0, SHORT_LIST)
  return (
    <>
      <ul>
        {visible.map((item, index) => (
          <li key={index} className="border-t border-divider">
            {renderItem(item)}
          </li>
        ))}
      </ul>
      {items.length > visible.length ? (
        <div className="border-t border-divider px-3 py-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => setShowsAll(true)}>
            Show all {formatCount(items.length)}
          </Button>
        </div>
      ) : total > items.length ? (
        <p className="border-t border-divider px-5 py-3 text-[13px] text-muted-foreground">
          These are the first {formatCount(items.length)} of {formatCount(total)}.
        </p>
      ) : null}
    </>
  )
}
