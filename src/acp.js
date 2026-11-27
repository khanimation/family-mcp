#!/usr/bin/env node
// Layer 2, ACP (Agent Client Protocol v1): runs the family agent inside any ACP client
// (Zed, JetBrains, Neovim, ...). Streams text and tool calls, and turns every write action
// into a session/request_permission prompt, so the human approves each one.
import * as acp from "@agentclientprotocol/sdk";
import { Readable, Writable } from "node:stream";
import { randomUUID } from "node:crypto";
import { runTurn } from "./agent.js";
import { isMain } from "./skills.js";

const kindOf = (name) => {
  const n = name.split("__").pop();
  if (/^delete[_-]/.test(n)) return "delete";
  if (/^(search|suggest|find)[_-]/.test(n)) return "search";
  if (/^(list|get|read)[_-]/.test(n)) return "read";
  if (/^(create|update|respond)[_-]/.test(n)) return "edit";
  return "other";
};

const promptText = (blocks) =>
  blocks.map((b) =>
    b.type === "text" ? b.text
    : b.type === "resource_link" ? b.uri
    : b.type === "resource" ? b.resource.text ?? b.resource.uri
    : "").filter(Boolean).join("\n");

export function createAcpAgent(run = runTurn) {
  /** @type {Map<string, {resume?: string, abort?: AbortController, alwaysAllow: Set<string>}>} */
  const sessions = new Map();
  const getSession = (id) => {
    const s = sessions.get(id);
    if (!s) throw acp.RequestError.sessionNotFound(id);
    return s;
  };

  async function prompt({ sessionId, prompt }, client) {
    const s = getSession(sessionId);
    s.abort?.abort();
    const abort = (s.abort = new AbortController());
    const update = (u) => client.notify(acp.methods.client.session.update, { sessionId, update: u });
    const open = new Set();

    const ask = async ({ id, name, input }) => {
      if (s.alwaysAllow.has(name)) return true;
      const r = await client.request(acp.methods.client.session.requestPermission, {
        sessionId,
        toolCall: { toolCallId: id, title: name.split("__").pop(), kind: kindOf(name), status: "pending", rawInput: input },
        options: [
          { optionId: "allow", name: "Allow", kind: "allow_once" },
          { optionId: "always", name: "Always allow this session", kind: "allow_always" },
          { optionId: "reject", name: "Don't allow", kind: "reject_once" },
        ],
      });
      if (r.outcome.outcome !== "selected" || r.outcome.optionId === "reject") return false;
      if (r.outcome.optionId === "always") s.alwaysAllow.add(name);
      return true;
    };

    try {
      for await (const e of run({ text: promptText(prompt), resume: s.resume, signal: abort.signal, ask })) {
        if (e.type === "text") {
          await update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: e.text } });
        } else if (e.type === "tool") {
          open.add(e.id);
          await update({
            sessionUpdate: "tool_call", toolCallId: e.id, title: e.name.split("__").pop(),
            kind: kindOf(e.name), status: "in_progress", rawInput: e.input,
          });
        } else if (e.type === "tool_result") {
          open.delete(e.id);
          await update({
            sessionUpdate: "tool_call_update", toolCallId: e.id, status: e.ok ? "completed" : "failed",
            content: [{ type: "content", content: { type: "text", text: e.output } }],
          });
        } else if (e.type === "done") {
          s.resume = e.sessionId;
          if (!e.ok && !abort.signal.aborted) throw acp.RequestError.internalError({ reason: e.error });
        }
      }
    } catch (err) {
      if (!abort.signal.aborted) throw err;
    } finally {
      // v1 has no "cancelled" tool status, so unfinished calls end as failed.
      for (const id of open) await update({ sessionUpdate: "tool_call_update", toolCallId: id, status: "failed" });
      if (s.abort === abort) s.abort = undefined;
    }
    return { stopReason: abort.signal.aborted ? "cancelled" : "end_turn" };
  }

  return acp
    .agent({ name: "family-agent" })
    .onRequest("initialize", () => ({
      protocolVersion: acp.PROTOCOL_VERSION,
      agentCapabilities: { loadSession: false, promptCapabilities: { embeddedContext: true } },
      agentInfo: { name: "family-agent", title: "Family Agent", version: "0.2.0" },
      authMethods: [],
    }))
    .onRequest("authenticate", () => ({}))
    .onRequest("session/new", () => {
      const sessionId = randomUUID();
      sessions.set(sessionId, { alwaysAllow: new Set() });
      return { sessionId };
    })
    .onRequest("session/prompt", (ctx) => prompt(ctx.params, ctx.client))
    .onNotification("session/cancel", (ctx) => sessions.get(ctx.params.sessionId)?.abort?.abort());
}

if (isMain(import.meta.url)) {
  const stream = acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin));
  createAcpAgent().connect(stream);
}
