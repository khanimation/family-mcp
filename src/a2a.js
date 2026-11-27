#!/usr/bin/env node
// Layer 3, A2A (Agent2Agent v1.0): exposes the family agent to other agents over HTTP.
// The agent card at /.well-known/agent-card.json lists each skills/*.md as an A2A skill.
// Calls run the same core runtime; contextId keeps a multi-turn conversation together.
import express from "express";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { A2A_PROTOCOL_VERSION, AGENT_CARD_PATH, Role, TaskState } from "@a2a-js/sdk";
import { AgentEvent, DefaultRequestHandler, InMemoryTaskStore } from "@a2a-js/sdk/server";
import { agentCardHandler, jsonRpcHandler, UserBuilder } from "@a2a-js/sdk/server/express";
import { runTurn } from "./agent.js";
import { isMain, loadSkills } from "./skills.js";

const now = () => new Date().toISOString();
const textPart = (value) => ({ content: { $case: "text", value }, metadata: undefined, filename: "", mediaType: "text/plain" });
const agentMsg = (text, taskId, contextId) => ({
  role: Role.ROLE_AGENT, messageId: randomUUID(), parts: [textPart(text)],
  taskId, contextId, extensions: [], metadata: {}, referenceTaskIds: [],
});

export function agentCard({ url, skills = loadSkills(), auth = false }) {
  return {
    name: "Family Agent",
    description: "Shared family assistant. Runs the family skills (calendar and more) on request.",
    supportedInterfaces: [{ url, protocolBinding: "JSONRPC", tenant: "", protocolVersion: A2A_PROTOCOL_VERSION }],
    provider: undefined,
    version: "0.2.0",
    capabilities: { streaming: true, pushNotifications: false, extensions: [], extendedAgentCard: false },
    securitySchemes: auth
      ? { bearer: { scheme: { $case: "httpAuthSecurityScheme", value: { description: "A2A_TOKEN", scheme: "Bearer", bearerFormat: "" } } } }
      : {},
    securityRequirements: auth ? [{ schemes: { bearer: { list: [] } } }] : [],
    defaultInputModes: ["text"],
    defaultOutputModes: ["text"],
    skills: skills.map((s) => ({
      id: s.name, name: s.name, description: s.description, tags: [], examples: [],
      inputModes: ["text"], outputModes: ["text"], securityRequirements: [],
    })),
    documentationUrl: "",
    signatures: [],
  };
}

export class FamilyExecutor {
  constructor(run = runTurn) {
    this.run = run;
    this.aborts = new Map(); // taskId -> AbortController
    this.contexts = new Map(); // A2A contextId -> agent session id
  }

  cancelTask = async (taskId) => this.aborts.get(taskId)?.abort();

  async execute({ userMessage, task, taskId, contextId }, bus) {
    const status = (state, message) =>
      bus.publish(AgentEvent.statusUpdate({ taskId, contextId, status: { state, timestamp: now(), message }, metadata: {} }));
    const abort = new AbortController();
    this.aborts.set(taskId, abort);

    bus.publish(AgentEvent.task(task ?? {
      id: taskId, contextId, status: { state: TaskState.TASK_STATE_SUBMITTED, timestamp: now(), message: undefined },
      artifacts: [], history: [userMessage], metadata: userMessage.metadata,
    }));
    status(TaskState.TASK_STATE_WORKING, undefined);

    const text = userMessage.parts.filter((p) => p.content?.$case === "text").map((p) => p.content.value).join("\n");
    const out = [];
    try {
      for await (const e of this.run({
        text, resume: this.contexts.get(contextId), signal: abort.signal,
        // Callers are trusted (loopback or bearer token), so write tools are allowed.
        // The skill itself still confirms deletes conversationally across turns.
        ask: async () => true,
      })) {
        if (e.type === "text") out.push(e.text);
        if (e.type === "tool") status(TaskState.TASK_STATE_WORKING, agentMsg(`Using ${e.name.split("__").pop()}`, taskId, contextId));
        if (e.type === "done") {
          this.contexts.set(contextId, e.sessionId);
          if (!e.ok && !abort.signal.aborted) throw new Error(e.error || "agent failed");
        }
      }
      if (abort.signal.aborted) return status(TaskState.TASK_STATE_CANCELED, undefined);
      bus.publish(AgentEvent.artifactUpdate({
        taskId, contextId, append: false, lastChunk: true, metadata: undefined,
        artifact: { artifactId: randomUUID(), name: "response", description: "", parts: [textPart(out.join("\n\n"))], metadata: undefined, extensions: [] },
      }));
      status(TaskState.TASK_STATE_COMPLETED, undefined);
    } catch (err) {
      status(abort.signal.aborted ? TaskState.TASK_STATE_CANCELED : TaskState.TASK_STATE_FAILED,
        abort.signal.aborted ? undefined : agentMsg(String(err.message || err), taskId, contextId));
    } finally {
      this.aborts.delete(taskId);
    }
  }
}

export function requireBearer(token) {
  const want = Buffer.from(`Bearer ${token}`);
  return (req, res, next) => {
    const got = Buffer.from(req.get("authorization") || "");
    if (got.length === want.length && timingSafeEqual(got, want)) return next();
    res.status(401).set("WWW-Authenticate", "Bearer").json({ error: "unauthorized" });
  };
}

export function createA2AApp({ url, token, run = runTurn, skills } = {}) {
  const handler = new DefaultRequestHandler(agentCard({ url, skills, auth: !!token }), new InMemoryTaskStore(), new FamilyExecutor(run));
  const app = express();
  app.use(`/${AGENT_CARD_PATH}`, agentCardHandler({ agentCardProvider: handler })); // the card is public by design
  if (token) app.use(requireBearer(token));
  // ponytail: JSON-RPC binding only; mount restHandler too if a peer needs HTTP+JSON.
  app.use(jsonRpcHandler({ requestHandler: handler, userBuilder: UserBuilder.noAuthentication }));
  return app;
}

if (isMain(import.meta.url)) {
  const host = process.env.HOST || "127.0.0.1";
  const port = Number(process.env.PORT || 41241);
  const token = process.env.A2A_TOKEN;
  if (!["127.0.0.1", "localhost", "::1"].includes(host) && !token) {
    console.error(`Refusing to listen on ${host} without A2A_TOKEN. Set A2A_TOKEN or use HOST=127.0.0.1.`);
    process.exit(1);
  }
  const url = process.env.PUBLIC_URL || `http://${host.includes(":") ? `[${host}]` : host}:${port}/`;
  createA2AApp({ url, token }).listen(port, host, () =>
    console.error(`family A2A agent on ${url}  card: ${url}${AGENT_CARD_PATH}${token ? "  (bearer auth on)" : ""}`));
}
