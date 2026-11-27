// Core: the one agent runtime that the ACP and A2A layers both drive.
// Claude Agent SDK runs the model loop. It reaches the family skills through our own MCP
// server (layer 1), and reaches calendars and other services through the MCP servers in
// AGENT_MCP_SERVERS. Adapters only translate protocol <-> these events:
//   {type:"text", text} | {type:"tool", id, name, input} | {type:"tool_result", id, ok, output}
//   | {type:"done", sessionId, ok, error?}
import { query } from "@anthropic-ai/claude-agent-sdk";
import { join } from "node:path";
import { ROOT } from "./skills.js";

const SYSTEM = `You are a helpful family assistant.
Before acting on any request, call mcp__family__list_skills, and if a skill matches,
call mcp__family__get_skill and follow its instructions exactly; they override your defaults.
If a tool you need is not available, say so plainly instead of improvising.`;

// Read-only tools run without asking. Everything else (create, update, delete, respond...)
// goes to the adapter's ask(), which puts a human in the loop.
// ponytail: name-prefix heuristic, upgrade to MCP readOnlyHint annotations if a server lies.
export const isReadOnly = (tool) => /^(list|get|search|suggest|read|find)[_-]/.test(tool.split("__").pop());

export function mcpServers(env = process.env) {
  const extra = env.AGENT_MCP_SERVERS ? JSON.parse(env.AGENT_MCP_SERVERS) : {};
  return {
    ...extra,
    family: { type: "stdio", command: process.execPath, args: [join(ROOT, "src", "mcp.js")], env: { ...env } },
  };
}

/**
 * Run one user turn.
 * @param {{text:string, resume?:string, signal?:AbortSignal,
 *          ask?:(t:{id:string,name:string,input:object})=>Promise<boolean>}} turn
 */
export async function* runTurn({ text, resume, signal, ask = async () => false }) {
  const abortController = new AbortController();
  signal?.addEventListener("abort", () => abortController.abort(), { once: true });

  const q = query({
    prompt: text,
    options: {
      systemPrompt: SYSTEM,
      tools: [], // no shell or file tools: this agent only talks to MCP servers
      settingSources: [], // isolation: ignore the host user's hooks, plugins, CLAUDE.md
      mcpServers: mcpServers(),
      strictMcpConfig: true,
      resume,
      abortController,
      env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: "family-mcp/0.2.0" },
      canUseTool: async (name, input, { toolUseID }) =>
        isReadOnly(name) || (await ask({ id: toolUseID, name, input }))
          ? { behavior: "allow", updatedInput: input }
          : { behavior: "deny", message: "The user declined this action." },
    },
  });

  for await (const m of q) {
    if (m.type === "assistant") {
      for (const b of m.message.content) {
        if (b.type === "text" && b.text) yield { type: "text", text: b.text };
        if (b.type === "tool_use") yield { type: "tool", id: b.id, name: b.name, input: b.input };
      }
    } else if (m.type === "user" && Array.isArray(m.message.content)) {
      for (const b of m.message.content) {
        if (b.type !== "tool_result") continue;
        const output = typeof b.content === "string" ? b.content
          : (b.content ?? []).map((c) => c.text ?? "").join("");
        yield { type: "tool_result", id: b.tool_use_id, ok: !b.is_error, output };
      }
    } else if (m.type === "result") {
      yield {
        type: "done",
        sessionId: m.session_id,
        ok: m.subtype === "success" && !m.is_error,
        error: m.is_error ? String(m.result ?? m.subtype) : m.subtype === "success" ? undefined : m.subtype,
      };
    }
  }
}
