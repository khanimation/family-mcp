// One check per layer, each driven by that protocol's official client SDK.
// The model is stubbed (fakeRun) so this runs offline; the live path is `npm run smoke`.
import assert from "node:assert";
import { join } from "node:path";
import * as acp from "@agentclientprotocol/sdk";
import { Client as McpClient } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ClientFactory } from "@a2a-js/sdk/client";
import { Role } from "@a2a-js/sdk";
import { loadSkills, ROOT } from "./src/skills.js";
import { isReadOnly } from "./src/agent.js";
import { createAcpAgent } from "./src/acp.js";
import { createA2AApp } from "./src/a2a.js";

// --- core: skills + policy
const [g] = loadSkills(undefined, {
  TIMEZONE: "America/New_York", INVITE_ALWAYS: "a@x.com, b@x.com",
  INVITE_KEYWORDS: "soccer,school", INVITE_KEYWORD_EMAILS: "kid@x.com",
});
assert.equal(g.name, "gcal-coordinator");
assert.match(g.text, /must include: a@x\.com, b@x\.com/);
assert.match(g.text, /"soccer", "school".*kid@x\.com/);
assert.match(g.text, /America\/New_York/);
assert.doesNotMatch(g.text, /\{\{\w+\}\}/, "unfilled placeholder");
const [empty] = loadSkills(undefined, {});
assert.match(empty.text, /No standing invitees configured/);
assert.ok(isReadOnly("mcp__gcal__list_events") && isReadOnly("mcp__gcal__list-events"));
assert.ok(!isReadOnly("mcp__gcal__delete_event") && !isReadOnly("mcp__gcal__create-event"));

// Stub model turn: says something, then tries one write tool (which must ask first).
async function* fakeRun({ text, resume, ask }) {
  yield { type: "text", text: `heard: ${text}` };
  const call = { id: "t1", name: "mcp__gcal__create_event", input: { title: "Soccer" } };
  yield { type: "tool", ...call };
  const ok = await ask(call);
  yield { type: "tool_result", id: "t1", ok, output: ok ? "created" : "declined" };
  yield { type: "done", sessionId: (resume ?? "s") + "+", ok: true };
}

// --- layer 1: MCP over real stdio
{
  const c = new McpClient({ name: "test", version: "1" });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, "src/mcp.js")], env: { ...process.env, INVITE_ALWAYS: "z@x.com" } }));
  assert.deepEqual((await c.listPrompts()).prompts.map((p) => p.name), ["gcal-coordinator"]);
  const r = await c.callTool({ name: "get_skill", arguments: { name: "gcal-coordinator" } });
  assert.match(r.content[0].text, /z@x\.com/);
  await c.close();
}

// --- layer 2: ACP, agent + official client over an in-memory pipe
{
  const a = new TransformStream(), b = new TransformStream();
  createAcpAgent(fakeRun).connect(acp.ndJsonStream(a.writable, b.readable));
  const asked = [];
  const updates = [];
  const result = await acp.client({ name: "test" })
    .onRequest(acp.methods.client.session.requestPermission, (ctx) => {
      asked.push(ctx.params.toolCall.kind);
      return { outcome: { outcome: "selected", optionId: "reject" } };
    })
    .connectWith(acp.ndJsonStream(b.writable, a.readable), async (ctx) => {
      const init = await ctx.request(acp.methods.agent.initialize, { protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: {} });
      assert.equal(init.protocolVersion, acp.PROTOCOL_VERSION);
      return ctx.buildSession(ROOT).withSession(async (session) => {
        session.prompt("add soccer saturday");
        for (;;) {
          const m = await session.nextUpdate();
          if (m.kind === "stop") return m.response;
          updates.push(m.notification.update);
        }
      });
    });
  assert.equal(result.stopReason, "end_turn");
  assert.deepEqual(asked, ["edit"], "write tool must ask permission");
  assert.equal(updates[0].content.text, "heard: add soccer saturday");
  const final = updates.find((u) => u.sessionUpdate === "tool_call_update");
  assert.equal(final.status, "failed", "a declined tool ends failed");
  assert.equal(final.content[0].content.text, "declined", "rejection reaches the model");
}

// --- layer 3: A2A over real HTTP with the official client
{
  const token = "test-token";
  const srv = createA2AApp({ url: "http://127.0.0.1:0/", token, run: fakeRun }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const base = `http://127.0.0.1:${srv.address().port}`;

  const card = await (await fetch(`${base}/.well-known/agent-card.json`)).json();
  assert.equal(card.skills[0].id, "gcal-coordinator");
  assert.equal((await fetch(base, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 401);

  card.supportedInterfaces[0].url = `${base}/`; // card was built before the port was known
  const client = await new ClientFactory().createFromAgentCard(card);
  const states = [], texts = [];
  const msg = {
    messageId: "m1", role: Role.ROLE_USER, taskId: "", contextId: "", extensions: [], metadata: {}, referenceTaskIds: [],
    parts: [{ content: { $case: "text", value: "hi" }, metadata: undefined, filename: "", mediaType: "text/plain" }],
  };
  for await (const ev of client.sendMessageStream(
    { tenant: "", message: msg, configuration: undefined, metadata: {} },
    { serviceParameters: { authorization: `Bearer ${token}` } },
  )) {
    const p = ev.payload ?? ev;
    if (p.$case === "statusUpdate") states.push(p.value.status.state);
    if (p.$case === "artifactUpdate") texts.push(p.value.artifact.parts[0].content.value);
  }
  srv.close();
  assert.match(texts.join(), /heard: hi/);
  assert.ok(states.length >= 2, `got states ${states}`);
}

console.log("ok: core, mcp, acp, a2a");
process.exit(0);
