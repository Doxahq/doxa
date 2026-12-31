import {
  DEFAULT_LAYOUT,
  docsLayout,
  GROUP_HEADING_STYLES,
  PAGE_LINK_STYLES,
  sidebarStyle,
  type GroupHeadingStyle,
  type PageLinkStyle,
  type ResolvedLayout,
  type SidebarPosition,
} from "@doxahq/site-config"

import {
  SegmentedControl,
  SettingsSection,
  SwitchRow,
} from "~/components/dashboard/content/site-settings/fields/controls"
import { OptionCards } from "~/components/dashboard/content/site-settings/fields/option-cards"
import { ValidatedField } from "~/components/dashboard/content/site-settings/fields/validated-field"
import { useSiteSettingsContext } from "~/components/dashboard/content/site-settings/site-settings-context"
import {
  SidebarOptionPicture,
  SidebarPreview,
} from "~/components/dashboard/content/site-settings/tabs/sidebar-preview"
import { withLayout } from "~/lib/dashboard/site-settings-edits"
import { fieldIdForPointer } from "~/lib/dashboard/site-settings-issues"
import { useResolvedTheme } from "~/lib/dashboard/use-resolved-theme"

const SIDEBAR_DESCRIPTION: Record<SidebarPosition, string> = {
  "beside-content":
    "The sidebar sits next to the text, in a page column that stays centered on wide screens.",
  "page-edge":
    "The page fills the window: the sidebar sits at the left edge, the table of contents at the right edge, and the text is centered between them. On wide screens, the section tabs move into the top bar, and the search box moves to its right side.",
}

interface StyleOption {
  label: string
  description: string
}

const GROUP_HEADING_OPTIONS: Record<GroupHeadingStyle, StyleOption> = {
  bold: {
    label: "Bold",
    description:
      "Group headings use the text color and a bold font, at the size of the page links. The page links under them are quieter.",
  },
  small: {
    label: "Small",
    description:
      "Group headings are small labels in the muted text color. With Bright page links and no lines, the sidebar looks as it did before.",
  },
  caps: {
    label: "Caps",
    description: "Group headings are small capital letters with wide letter spacing, in the muted text color.",
  },
}

const PAGE_LINK_OPTIONS: Record<PageLinkStyle, StyleOption> = {
  subtle: {
    label: "Subtle",
    description: "Page links use the muted text color. The open page uses the brand color.",
  },
  bright: {
    label: "Bright",
    description: "Page links use the text color, a little dimmer than bold group headings.",
  },
  compact: {
    label: "Compact",
    description: "Page links are smaller and closer together, so a long sidebar fits on one screen.",
  },
}

/** How the docs page is laid out, and how its sidebar looks. Part of Appearance. */
export function LayoutTab() {
  const { state } = useSiteSettingsContext()
  const { config, update } = state
  const layout = docsLayout(config)
  const style = sidebarStyle(config)
  const { resolved: theme } = useResolvedTheme(config.theme)
  const change = (values: Partial<ResolvedLayout>) => update((current) => withLayout(current, values))

  return (
    <div className="space-y-8">
      <SettingsSection
        title="Layout"
        description="Where the navigation sits on the docs page, and how the sidebar looks. The two sidebar positions look the same on windows narrower than 1440px."
      >
        <ValidatedField pointer="/layout/sidebar" label="Sidebar position" description={SIDEBAR_DESCRIPTION[layout.sidebar]}>
          {(control) => (
            <SegmentedControl
              id={control.id}
              label="Sidebar position"
              value={layout.sidebar}
              options={[
                { value: "beside-content", label: "Beside content" },
                { value: "page-edge", label: "Page edge" },
              ]}
              onValueChange={(sidebar) => change({ sidebar })}
            />
          )}
        </ValidatedField>
        <ValidatedField
          pointer="/layout/groupHeadings"
          label="Group headings"
          description={GROUP_HEADING_OPTIONS[layout.groupHeadings].description}
        >
          {(control) => (
            <OptionCards
              id={control.id}
              aria-describedby={control["aria-describedby"]}
              label="Group headings"
              value={layout.groupHeadings}
              options={GROUP_HEADING_STYLES.map((groupHeadings) => ({
                value: groupHeadings,
                label: GROUP_HEADING_OPTIONS[groupHeadings].label,
                isDefault: groupHeadings === DEFAULT_LAYOUT.groupHeadings,
                preview: <SidebarOptionPicture style={{ ...style, groupHeadings }} />,
              }))}
              onValueChange={(groupHeadings) => change({ groupHeadings })}
            />
          )}
        </ValidatedField>
        <ValidatedField
          pointer="/layout/pageLinks"
          label="Page links"
          description={PAGE_LINK_OPTIONS[layout.pageLinks].description}
        >
          {(control) => (
            <OptionCards
              id={control.id}
              aria-describedby={control["aria-describedby"]}
              label="Page links"
              value={layout.pageLinks}
              options={PAGE_LINK_STYLES.map((pageLinks) => ({
                value: pageLinks,
                label: PAGE_LINK_OPTIONS[pageLinks].label,
                isDefault: pageLinks === DEFAULT_LAYOUT.pageLinks,
                preview: <SidebarOptionPicture style={{ ...style, pageLinks }} />,
              }))}
              onValueChange={(pageLinks) => change({ pageLinks })}
            />
          )}
        </ValidatedField>
        <div className="divide-y divide-border">
          <SwitchRow
            id={fieldIdForPointer("/layout/groupLines")}
            title="Lines between groups"
            description="A thin line separates each group of pages from the group above it."
            checked={layout.groupLines}
            onCheckedChange={(groupLines) => change({ groupLines })}
          />
          <SwitchRow
            id={fieldIdForPointer("/layout/collapsibleGroups")}
            title="Collapsible groups"
            description="Readers can collapse and expand the groups in the sidebar from their heading. Every group starts expanded."
            checked={layout.collapsibleGroups}
            onCheckedChange={(collapsibleGroups) => change({ collapsibleGroups })}
          />
        </div>
        <SidebarPreview theme={theme} style={style} collapsibleGroups={layout.collapsibleGroups} />
      </SettingsSection>
    </div>
  )
}
