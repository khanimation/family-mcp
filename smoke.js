// Live check of the real model path (needs Claude login or ANTHROPIC_API_KEY).
// Read-only: asks the agent to list its skills, and denies any write tool.
import { runTurn } from "./src/agent.js";

for await (const e of runTurn({ text: "Which family skills do you have? One line each.", ask: async () => false })) {
  if (e.type === "text") console.log(e.text);
  if (e.type === "tool") console.log(`  [tool] ${e.name}`);
  if (e.type === "done") { console.log(e.ok ? "smoke: ok" : `smoke: failed (${e.error})`); process.exit(e.ok ? 0 : 1); }
}
