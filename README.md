# family-mcp

Shared Claude skills for the family. Write a skill once and use it three ways:

| Layer | Protocol | Who uses it | What it does |
|---|---|---|---|
| 1 | **MCP** (Model Context Protocol) | Claude Desktop, Claude Code | Gives *your* Claude the family skills. Your Claude does the work. |
| 2 | **ACP** (Agent Client Protocol v1) | Zed, JetBrains, Neovim, any ACP client | Runs the family agent inside your editor, asking before every change. |
| 3 | **A2A** (Agent2Agent v1.0) | Other AI agents | Lets other agents discover the family agent and hand it tasks over HTTP. |

```
            skills/*.md  ──►  src/skills.js   (load + fill in personal settings)
                                   │
          ┌────────────────────────┼─────────────────────────┐
          ▼                        ▼                         ▼
     src/mcp.js               src/agent.js  ◄── Claude Agent SDK model loop
   (MCP server)        one runtime, one permission policy
          ▲                 ▲                ▲
          │         uses MCP for skills      │
          │                 │                │
   Claude Desktop      src/acp.js        src/a2a.js
                     (editor agent)    (agent-to-agent)
```

**Most family members only need layer 1.** Layers 2 and 3 are for editors and for wiring
agents together.

Skills so far:
- **gcal-coordinator**: Claude manages your Google Calendar properly. It creates real events,
  checks for conflicts, and never hands you `.ics` files or Apple Calendar links.

---

## Layer 1: MCP (family install)

You need:
1. **Claude Desktop** (Mac or Windows). Local MCP servers don't run on claude.ai web or the phone app.
2. **Node.js 20+** from https://nodejs.org (the LTS version).
3. **The Google Calendar connector** turned on in Claude: Settings → Connectors → Google Calendar.

Claude Desktop → Settings → Developer → **Edit Config**. Paste this in, put in **your own**
details, save, and restart Claude:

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

Leave any of them as `""` to switch that feature off. Then just talk normally: "add soccer
practice Saturday 10–12 to my calendar".

---

## Layers 2 and 3: the family agent

Here the family agent does the work itself, so it needs two things layer 1 doesn't:

- **A model.** It runs on the [Claude Agent SDK](https://docs.claude.com/en/api/agent-sdk/overview).
  Sign in once with `claude` in a terminal, or set `ANTHROPIC_API_KEY`.
- **Its own calendar access.** Your Claude Desktop connectors don't carry over. List the MCP
  servers it may use in `AGENT_MCP_SERVERS`, a JSON object in the same format as `mcpServers`.
  For Google Calendar, the community server
  [`@cocal/google-calendar-mcp`](https://github.com/nspady/google-calendar-mcp) works; follow its
  README to create the Google OAuth credentials file:

  ```json
  {"gcal": {"command": "npx", "args": ["-y", "@cocal/google-calendar-mcp"],
            "env": {"GOOGLE_OAUTH_CREDENTIALS": "/path/to/gcp-oauth.keys.json"}}}
  ```

It also uses all the layer 1 settings (`TIMEZONE`, `INVITE_*`).

### Layer 2: ACP in your editor

Zed → `settings.json`:

```json
{
  "agent_servers": {
    "Family": {
      "command": "npx",
      "args": ["-y", "-p", "github:khanimation/family-mcp", "family-acp"],
      "env": {
        "TIMEZONE": "America/Chicago",
        "AGENT_MCP_SERVERS": "{\"gcal\":{\"command\":\"npx\",\"args\":[\"-y\",\"@cocal/google-calendar-mcp\"],\"env\":{\"GOOGLE_OAUTH_CREDENTIALS\":\"/path/to/gcp-oauth.keys.json\"}}}"
      }
    }
  }
}
```

Open the Agent panel and pick **Family**. Reads (list, get, search) run on their own. Any write
(create, update, delete, RSVP) shows **Allow / Always allow this session / Don't allow** first.
Stop cancels the turn.

### Layer 3: A2A for other agents

```bash
A2A_TOKEN=pick-a-long-random-string npx -y -p github:khanimation/family-mcp family-a2a
```

- Agent card: `http://127.0.0.1:41241/.well-known/agent-card.json`. Each skill file shows up as an A2A skill.
- Transport: JSON-RPC, with streaming. Reuse a `contextId` to keep one conversation going across tasks.
- Callers send `Authorization: Bearer <A2A_TOKEN>`.

| Setting | Default | Notes |
|---|---|---|
| `HOST` | `127.0.0.1` | It won't bind to anything but localhost unless `A2A_TOKEN` is set. |
| `PORT` | `41241` | |
| `A2A_TOKEN` | none | Turns on bearer auth. Required off localhost. |
| `PUBLIC_URL` | `http://HOST:PORT/` | The URL put in the agent card, for when it's behind a proxy. |

A2A has no person sitting there to approve each write, so callers are trusted: they're local or
hold the token. The skill still confirms deletes in conversation. Only give the token to agents
you'd let edit your calendar.

---

## Development

```bash
npm install
```

```bash
npm test
```

```bash
npm run smoke
```

- `npm test` drives each layer through its own official client SDK, using a stubbed model, so it runs offline.
- `npm run smoke` makes one real, read-only call to the model (it needs to be signed in).

### Adding a skill
Drop `skills/<name>.md` in with this frontmatter. It shows up in all three layers.

```markdown
---
name: my-skill
description: One line saying when Claude should use it.
---
Instructions...
```

Any `{{PLACEHOLDER}}` gets filled from a setting. To add a new setting, add it to `vars()` in
`src/skills.js`. Keep personal details in settings, never in skill files.

### Design choices
- **One runtime, three thin adapters.** `src/agent.js` owns the model loop and the permission
  policy. ACP and A2A only translate events, so a fix lands in all of them at once.
- **Skills reach the agent through our own MCP server**, so the agent loads exactly what
  Claude Desktop does.
- **The agent is isolated.** It has no shell or file tools, and doesn't load the host user's
  `~/.claude` settings, hooks or plugins. It only sees the MCP servers you list.
- **Human in the loop where there is one.** ACP asks per write. A2A relies on a trusted caller
  plus the skill's own confirmations.
