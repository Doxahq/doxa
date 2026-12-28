import { DOXA_HOME_URL } from "@/src/components/navigation/powered-by-doxa";

/**
 * The bar at the bottom of an unclaimed import preview. It says that the site
 * is a copy, so nobody takes it for the official docs. The page leaves
 * `--docs-preview-bar-h` free for it (`globals.css`), so it covers nothing.
 */
export function ImportPreviewBar({ repository }: { repository: string }) {
  return (
    <aside
      aria-label="Preview"
      className="fixed inset-x-0 bottom-0 z-40 flex h-(--docs-preview-bar-h) items-center justify-between gap-4 border-t bg-background px-4 text-xs text-muted-foreground sm:justify-center sm:text-sm"
    >
      <p className="flex min-w-0 flex-col sm:flex-row sm:gap-1.5">
        <span className="truncate">
          Preview of{" "}
          <span className="font-medium text-foreground">{repository}</span> on
          Doxa.
        </span>
        <span className="shrink-0">This is a copy, not the official docs.</span>
      </p>
      <a
        // The repository name holds only characters that a query may contain.
        href={`${DOXA_HOME_URL}/import?repo=${repository}`}
        className="inline-flex h-8 shrink-0 items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        Make it yours
      </a>
    </aside>
  );
}
