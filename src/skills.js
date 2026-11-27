// Core: load skills/*.md and fill {{PLACEHOLDERS}} from env.
// Every protocol layer (MCP, ACP, A2A) reads skills through here. Personal details live
// only in env vars, never in skill files.
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SKILLS_DIR = join(ROOT, "skills");

const list = (s) => (s || "").split(",").map((x) => x.trim()).filter(Boolean);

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
    .sort()
    .map((f) => {
      const raw = readFileSync(join(dir, f), "utf8");
      const desc = raw.match(/^description:\s*(.+)$/m)?.[1] ?? "";
      const body = raw.replace(/^---[\s\S]*?---\s*/, ""); // drop frontmatter
      return { name: f.slice(0, -3), description: desc, text: render(body, v) };
    });
}

// True when this module file is the process entry point (works through npx bin symlinks).
export const isMain = (metaUrl) =>
  !!process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(metaUrl);
