# Docs Sidebar Layout and Look

The `layout` object of the site settings (`doxa.json`) sets where the docs
sidebar sits and how it looks. The settings change with a branch, a publish and
a restore, like every other setting. The dashboard edits them in Site settings
› Appearance › Layout.

```json
{
  "layout": {
    "sidebar": "beside-content",
    "collapsibleGroups": false,
    "groupHeadings": "bold",
    "pageLinks": "subtle",
    "groupLines": true
  }
}
```

## Values

| Key | Values | Default | What it changes |
| --- | --- | --- | --- |
| `sidebar` | `beside-content`, `page-edge` | `beside-content` | Where the sidebar sits on a wide window. `page-edge` also puts the section tabs in the top bar. |
| `collapsibleGroups` | `true`, `false` | `false` | Readers can collapse a group from its heading. Every group starts expanded. |
| `groupHeadings` | `bold`, `small`, `caps` | `bold` | `bold`: the text color and a bold font, at the size of the page links. `small`: a small muted label. `caps`: a small muted label in capital letters with wide letter spacing. |
| `pageLinks` | `subtle`, `bright`, `compact` | `subtle` | `subtle`: the muted text color. `bright`: the text color at 80%. `compact`: the muted text color, smaller and closer together. |
| `groupLines` | `true`, `false` | `true` | A thin line separates each group from the group above it. |

- A config without `layout`, or with only some keys, gets the default of every
  key that it leaves out. Read the values only through `docsLayout`,
  `resolveLayout` or `sidebarStyle` from `@doxahq/site-config`.
- The dashboard removes `layout` from the config when every value is at its
  default (`isDefaultLayout`), so a site that keeps the defaults has the same
  config as a site that never chose.
- The look before these styles is `small` headings, `bright` page links and no
  lines. A site that wants it back chooses these three values.

## Where the Look Is Drawn

- `packages/docs-prose/src/sidebar-style.ts` has the class names for every
  value: the heading box, the page link, the space and the line above a group,
  and the gap of a list. Two places use them:
  - The docs renderer: `apps/docs-template/src/components/sidebar/*`.
  - The dashboard preview:
    `apps/web/src/components/dashboard/content/site-settings/tabs/sidebar-preview.tsx`.
  Change the look there, so the preview always matches the site.
- A group heading has the same box whether the groups collapse or not. The
  button of a collapsible group adds only interaction classes. Turning
  `collapsibleGroups` on or off therefore does not move the menu. Tests check
  this rule in both packages.
- The line goes above every top-level group that follows other menu items. The
  first group and a group below a spacer get no line: a spacer draws its own
  line. A nested group is drawn as a row of the page links around it.
- The dashboard preview draws the sidebar with the site theme (`SiteCanvas`).
  A hidden copy of the open menu sits in the same grid cell, so the preview
  keeps its height when a reader collapses a group in it.

## Deploy Order

The schema is strict: a renderer without these keys rejects the `layout`
object of a newer config, and the lenient parse then drops the whole object.
Deploy the readers (the docs renderer, the docs runtime, the dispatcher and the
prerenderer) before the dashboard, the API and the MCP server can write the new
keys.
