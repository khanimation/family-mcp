# family-mcp

Shared Claude skills for the family. Each skill is one Markdown file in `skills/`.
Right now there's one:

- **gcal-coordinator**: Claude manages your Google Calendar properly. It creates real events,
  checks for conflicts, and never hands you `.ics` files or Apple Calendar links.

## What you need
1. **Claude Desktop** (Mac or Windows). Local MCP servers don't run on claude.ai web or the phone app.
2. **Node.js 18+**: install it from https://nodejs.org (the LTS version).
3. **The Google Calendar connector** turned on in Claude: Settings → Connectors → Google Calendar.
   This skill tells Claude *how* to use your calendar; the connector is what reaches it.

## Install
Claude Desktop → Settings → Developer → **Edit Config**. That opens `claude_desktop_config.json`.
Paste this in, put in **your own** details, save, and restart Claude:

```json
{
  "mcpServers": {
    "family": {
      "command": "npx",
      "args": ["-y", "github:khanimation/family-mcp"],
      "env": {
        "TIMEZONE": "America/Chicago",
        "INVITE_ALWAYS": "",
        "INVITE_KEYWORDS": "",
        "INVITE_KEYWORD_EMAILS": ""
      }
    }
  }
}
```

If the file already has an `"mcpServers"` section, add just the `"family": {...}` part inside it.

| Setting | What it does | Example |
|---|---|---|
| `TIMEZONE` | Your timezone. Leave it out to use your computer's. | `America/Los_Angeles` |
| `INVITE_ALWAYS` | Emails added to **every** event you create | `spouse@example.com` |
| `INVITE_KEYWORDS` | Words that trigger extra invitees | `soccer,school,recital` |
| `INVITE_KEYWORD_EMAILS` | Who gets added when a keyword shows up | `kid1@example.com,kid2@example.com` |

Leave any of them as `""` to switch that feature off.

**Got the folder directly instead of from GitHub?** Run `npm install` inside it once, then use
`"command": "node"` and `"args": ["/full/path/to/family-mcp/server.js"]`.

## Use it
Just talk normally: "add soccer practice Saturday 10–12 to my calendar". Claude loads the skill
on its own. To force it, type "use the gcal-coordinator skill", or pick it from the **+** menu
under the "family" server.

## Adding a skill
Drop `skills/<name>.md` in with this frontmatter:

```markdown
---
name: my-skill
description: One line saying when Claude should use it.
---
Instructions...
```

Any `{{PLACEHOLDER}}` gets filled from a setting. To add a new setting, add it to `vars()` in
`server.js`. Keep personal details in settings, never in the skill file. Run `npm test`.
