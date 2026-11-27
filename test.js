import assert from "node:assert";
import { loadSkills } from "./server.js";

const [g] = loadSkills(undefined, {
  TIMEZONE: "America/New_York",
  INVITE_ALWAYS: "a@x.com, b@x.com",
  INVITE_KEYWORDS: "soccer,school",
  INVITE_KEYWORD_EMAILS: "kid@x.com",
});
assert.equal(g.name, "gcal-coordinator");
assert.match(g.text, /must include: a@x\.com, b@x\.com/);
assert.match(g.text, /"soccer", "school".*kid@x\.com/);
assert.match(g.text, /America\/New_York/);
assert.doesNotMatch(g.text, /\{\{\w+\}\}/, "unfilled placeholder");

const [empty] = loadSkills(undefined, {});
assert.match(empty.text, /No standing invitees configured/);
assert.doesNotMatch(empty.text, /\{\{\w+\}\}/);
console.log("ok");
