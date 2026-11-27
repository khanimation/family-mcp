#!/usr/bin/env node
// Family MCP: every skills/*.md becomes an MCP prompt + is readable via the get_skill tool.
// Personal details never live here; they come from env vars in each person's config block.
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const SKILLS_DIR = join(dirname(fileURLToPath(import.meta.url)), "skills");

const list = (s) => (s || "").split(",").map((x) => x.trim()).filter(Boolean);

// {{NAME}} placeholders in skill files, filled from env.
export function vars(env = process.env) {
  const always = list(env.INVITE_ALWAYS);
  const kw = list(env.INVITE_KEYWORDS);
  const kwEmails = list(env.INVITE_KEYWORD_EMAILS);
  return {
    TIMEZONE: env.TIMEZONE || Intl.DateTimeFormat().resolvedOptions().timeZone,
    INVITE_ALWAYS: always.length
      ? `Every event created or updated must include: ${always.join(", ")}. Add automatically; never ask.`
      : "No standing invitees configured. Only invite people the user names.",
    INVITE_KEYWORDS: kw.length && kwEmails.length
      ? `If the title, description, or request mentions any of: ${kw.map((k) => `"${k}"`).join(", ")} (case-insensitive), also invite: ${kwEmails.join(", ")}.`
      : "No keyword-based invitees configured.",
  };
}

export const render = (text, v) => text.replace(/\{\{(\w+)\}\}/g, (m, k) => v[k] ?? m);

export function loadSkills(dir = SKILLS_DIR, env = process.env) {
  const v = vars(env);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const raw = readFileSync(join(dir, f), "utf8");
      const desc = raw.match(/^description:\s*(.+)$/m)?.[1] ?? "";
      const body = raw.replace(/^---[\s\S]*?---\s*/, ""); // drop frontmatter
      return { name: f.slice(0, -3), description: desc, text: render(body, v) };
    });
}

async function main() {
  const skills = loadSkills();
  const server = new McpServer({ name: "family-mcp", version: "0.1.0" });

  for (const s of skills) {
    server.registerPrompt(s.name, { description: s.description }, () => ({
      messages: [{ role: "user", content: { type: "text", text: s.text } }],
    }));
  }

  // Tools too, because most clients surface tools to the model but not prompts.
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

  await server.connect(new StdioServerTransport());
}

// realpath: npx runs us through a bin symlink.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
