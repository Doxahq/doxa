> For the complete documentation index, see [llms.txt](https://docs.nuclearplayer.com/nuclear/llms.txt). Markdown versions of documentation pages are available by appending `.md` to page URLs; this page is available as [Markdown](https://docs.nuclearplayer.com/nuclear/theming/themes-advanced.md). Agents can also search and read this documentation through its [MCP server](https://docs.nuclearplayer.com/nuclear/~gitbook/mcp).

# Advanced themes

Create and use custom JSON-based themes.

## Getting to your themes

Navigate to Nuclear > Preferences > Themes and look for the "Advanced themes" dropdown. Any JSON files you've added to your themes folder will show up here, ready to apply.

<figure><img src="https://3774722080-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F-M_LikvN1bBBuahe7M-k%2Fuploads%2Fgit-blob-a9a2b6a544c596a467a0b0e53c4e83574e2fb412%2Fmy-themes.png?alt=media" alt="The themes view showing available themes"><figcaption></figcaption></figure>

Your themes folder lives at:

* Linux: `~/.local/share/com.nuclearplayer/themes`
* macOS: `~/Library/Application Support/com.nuclearplayer/themes`
* Windows: `%APPDATA%/com.nuclearplayer/themes`

When you select a theme, it applies instantly. If you edit the file while it's active, your changes update live in the app.

## Creating your theme

1. Create a new `.json` file with any name you like. Copy the template at the end of this page.
2. Save it to your themes folder (see paths above).
3. Select it from the Advanced themes dropdown in Nuclear.

Here's the basic structure:

```json
{
  "version": 2,
  "name": "My Theme",
  "vars": { /* light mode overrides */ },
  "dark": { /* dark mode overrides */ }
}
```

Both `vars` and `dark` are optional. You only need to include the properties you want to change.

