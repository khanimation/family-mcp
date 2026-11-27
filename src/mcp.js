#!/usr/bin/env node
// Layer 1, MCP: serves skills as prompts plus list_skills/get_skill tools, so any MCP host
// (Claude Desktop, Claude Code) can load them. The host's own model does the work.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { loadSkills, isMain } from "./skills.js";

export function createMcpServer(skills = loadSkills()) {
  const server = new McpServer({ name: "family-mcp", version: "0.2.0" });

  for (const s of skills) {
    server.registerPrompt(s.name, { description: s.description }, () => ({
      messages: [{ role: "user", content: { type: "text", text: s.text } }],
    }));
  }

  // Tools too, because most hosts show tools to the model but not prompts.
  server.registerTool(
    "list_skills",
    { description: "List the family skills available. Call this first when a task might match one." },
    () => ({
      content: [{ type: "text", text: skills.map((s) => `- ${s.name}: ${s.description}`).join("\n") }],
    }),
  );
  server.registerTool(
    "get_skill",
    {
      description:
        "Load a family skill's full instructions and follow them. gcal-coordinator: ALWAYS load before any calendar/scheduling/event/meeting task.",
      inputSchema: { name: z.enum(skills.map((s) => s.name)) },
    },
    ({ name }) => ({
      content: [{ type: "text", text: skills.find((s) => s.name === name).text }],
    }),
  );
  return server;
}

if (isMain(import.meta.url)) createMcpServer().connect(new StdioServerTransport());
