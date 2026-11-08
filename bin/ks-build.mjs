#!/usr/bin/env node
// ks-build — emit killer-saas tooling for a given target CLI from the canonical src/.
// Zero external dependencies. Produces a staging tree that install.sh copies into place.
//
//   node bin/ks-build.mjs --target codex --src ./src --out /tmp/ks-stg
//
// Targets:
//   claude  commands/agents receive native model/effort frontmatter from semantic profiles
//   codex   commands -> Codex skills (SKILL.md + agents/openai.yaml), methodology skills
//           verbatim + installed profile data, agents -> skills + native TOML roles. AGENTS.md is native (handled by install.sh).
//
// The canonical source stays Claude-shaped; only two body macros are rewritten: `@path` file
// injection (Claude-only) becomes a plain path reference, and `$ARGUMENTS` is kept (Codex-native).

import { readdirSync, readFileSync, mkdirSync, writeFileSync, statSync, cpSync } from "node:fs";
import { join, basename } from "node:path";
import { loadProfiles, routeSelection } from "../src/skills/model-routing/scripts/profiles.mjs";

function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) a[argv[i].slice(2)] = argv[i + 1];
  }
  return a;
}

// Minimal frontmatter split. Returns { fm: rawYamlString, body }.
function splitFrontmatter(text) {
  if (!text.startsWith("---")) return { fm: "", body: text };
  const end = text.indexOf("\n---", 3);
  if (end === -1) return { fm: "", body: text };
  const fm = text.slice(3, end).replace(/^\n/, "");
  const body = text.slice(end + 4).replace(/^\n/, "");
  return { fm, body };
}

// Read a single scalar key from a raw frontmatter string (top-level `key: value`).
function fmScalar(fm, key) {
  const m = fm.match(new RegExp(`^${key}:[ \\t]*(.+?)[ \\t]*$`, "m"));
  return m ? m[1].trim() : "";
}

// Claude-only `@path` injection -> plain path reference; keep $ARGUMENTS (Codex-native).
function derefInjections(body) {
  return body
    .replace(/@templates\//g, "templates/")
    .replace(/@AGENTS\.md/g, "AGENTS.md");
}

function ensureDir(p) { mkdirSync(p, { recursive: true }); }

function listFiles(dir) {
  try { return readdirSync(dir); } catch { return []; }
}
function isDir(p) { try { return statSync(p).isDirectory(); } catch { return false; } }

// ---- CODEX EMISSION -------------------------------------------------------

// All model identifiers, efforts, variants and route mappings come from the source config.
let profiles;

function codexRoutingPreamble(name, kind) {
  const { profile, variant } = routeSelection(profiles, name, "codex");
  const delegates = ["ks-execute", "ks-review", "ks-stories-review", "ks-orchestrator", "ks-flow", "ks-chore"].includes(name);
  return `> Codex runtime routing: read the installed model-routing skill before work.\n` +
    `> Default for ${name}: profile \`${profile}\`${variant ? `, variant \`${variant}\`` : ""}. ` +
    `Resolve it from the installed model-routing/model-profiles.json; apply task/risk/chore overrides before selecting a worker.\n` +
    (kind === "command" && delegates
      ? `> Keep the existing coordinator; do not add a wrapper agent. Route each existing delegation ` +
        `with explicit spawn_agent model, reasoning_effort and fork_turns: "none", using the named role's ` +
        `routing contract and risk overrides. Orchestration dispatches research/design/plan/ship ` +
        `through their command skills. Any substantive inline work requiring another model is ` +
        `handed to one scoped worker with the phase evidence, never silently done at the coordinator tier.\n`
      : kind === "command"
      ? `> If host-reported current model/effort already matches the required selection, execute directly. ` +
        `Otherwise dispatch this phase once with explicit spawn_agent model and reasoning_effort, ` +
        `fork_turns: "none", and the command skill path, absolute workspace, task and evidence in its message. ` +
        `Mark the message "routed phase worker: ${name}" to prevent recursive phase dispatch. ` +
        `A worker already dispatched for this phase executes its body directly. ` +
        `For orchestrated phases, select each phase's route separately.\n`
      : `> The invoking command must select this role through explicit spawn_agent model and reasoning_effort, ` +
        `fork_turns: "none", and pass this skill path plus required context. ` +
        `The selected role worker executes the body directly; do not spawn itself again.\n`) +
    `> Trivial grep/read lookups and reuse of adequate evidence stay in the current phase worker; ` +
    `do not dispatch a discovery agent merely to lower the model tier. Meaningful bounded multi-read ` +
    `discovery follows the shared policy. Mandatory isolated implementation and fresh review still apply.\n` +
    `> Agent tool / subagent_type maps to the host spawn_agent mechanism using the named agent skill. ` +
    `Prefer native roles ks-implementer, ks-reviewer and ks-stories-reviewer when exposed by the host ` +
    `and their pinned model/effort exactly matches the selected route; use a fresh context. ` +
    `A task_name is only a label, not a native role selector; require host role/model/effort confirmation. ` +
    `A native file takes precedence over explicit spawn settings. Never use a pinned default role for an override; ` +
    `use an unpinned worker with explicit model/effort and the same role skill instead. ` +
    `Never infer Codex models from Claude frontmatter or inherited sessions. ` +
    `If selection is unavailable, report that limit; prompts and openai.yaml do not change the running model. ` +
    `Read-only restrictions and all existing pipeline gates still apply.\n\n`;
}

function codexSkillFromCommand(name, text, outSkillsDir) {
  const { fm, body } = splitFrontmatter(text);
  const description = fmScalar(fm, "description") || `killer-saas command ${name}`;
  const argHint = fmScalar(fm, "argument-hint");
  const skillDir = join(outSkillsDir, name);
  ensureDir(join(skillDir, "agents"));

  // SKILL.md: open-standard frontmatter (name + description) + transformed body.
  const skillFm = `---\nname: ${name}\ndescription: ${description}\n---\n`;
  const preamble = codexRoutingPreamble(name, "command");
  writeFileSync(join(skillDir, "SKILL.md"), skillFm + preamble + derefInjections(body));

  // agents/openai.yaml: the /ks-* interface.
  const defaultPrompt = argHint
    ? `Run ${name} ${argHint}`
    : `Run the ${name} step of the killer-saas pipeline.`;
  const yaml =
    `interface:\n` +
    `  display_name: "/${name}"\n` +
    `  short_description: ${JSON.stringify(description)}\n` +
    `  default_prompt: ${JSON.stringify(defaultPrompt)}\n`;
  writeFileSync(join(skillDir, "agents", "openai.yaml"), yaml);
}

function codexSkillFromAgent(name, text, outSkillsDir, outAgentsDir) {
  const { fm, body } = splitFrontmatter(text);
  const description = fmScalar(fm, "description") || `killer-saas ${name}`;
  const skillDir = join(outSkillsDir, name);
  ensureDir(skillDir);
  const modelNote = codexRoutingPreamble(name, "agent");
  const skillFm = `---\nname: ${name}\ndescription: ${description}\n---\n`;
  writeFileSync(join(skillDir, "SKILL.md"), skillFm + modelNote + derefInjections(body));
  const { model, effort } = routeSelection(profiles, name, "codex");
  const skillsBlock = fm.match(/^skills:\s*\n((?:[ \t]+- .+\n?)*)/m)?.[1] || "";
  const requiredSkills = [...skillsBlock.matchAll(/- (\S+)/g)].map(match => match[1]);
  const loads = ["model-routing", ...requiredSkills].map(skill =>
    `Read ../skills/${skill}/SKILL.md relative to this agent file before work.`).join("\n");
  // JSON basic strings are valid TOML basic strings, including escaped newlines/quotes.
  // Inline canonical body and explicit procedure loads replace Claude's preloaded skills.
  const fields = {
    name: `ks-${name}`, description, model, model_reasoning_effort: effort,
    developer_instructions: loads + "\n" + modelNote + derefInjections(body),
  };
  ensureDir(outAgentsDir);
  writeFileSync(join(outAgentsDir, `ks-${name}.toml`),
    Object.entries(fields).map(([key, value]) => `${key} = ${JSON.stringify(value)}\n`).join(""));
}

function emitCodex(src, out) {
  const skillsOut = join(out, "skills");
  ensureDir(skillsOut);
  // Commands -> command-skills (explicit, with openai.yaml interface).
  for (const f of listFiles(join(src, "commands")).filter((f) => f.endsWith(".md"))) {
    const name = basename(f, ".md");
    codexSkillFromCommand(name, readFileSync(join(src, "commands", f), "utf8"), skillsOut);
  }
  // Methodology skills -> verbatim (implicit invocation, same open standard).
  for (const d of listFiles(join(src, "skills")).filter((d) => isDir(join(src, "skills", d)))) {
    cpSync(join(src, "skills", d), join(skillsOut, d), { recursive: true });
  }
  cpSync(join(src, "config/model-profiles.json"), join(skillsOut, "model-routing/model-profiles.json"));
  // Agents -> agent-skills and native defaults.
  for (const f of listFiles(join(src, "agents")).filter((f) => f.endsWith(".md"))) {
    const name = basename(f, ".md");
    codexSkillFromAgent(name, readFileSync(join(src, "agents", f), "utf8"), skillsOut, join(out, "agents"));
  }
}

// ---- CLAUDE EMISSION ------------------------------------------------------

function emitClaude(src, out) {
  ensureDir(join(out, "skills"));
  cpSync(join(src, "skills"), join(out, "skills"), { recursive: true });
  cpSync(join(src, "config/model-profiles.json"), join(out, "skills/model-routing/model-profiles.json"));
  for (const kind of ["commands", "agents"]) {
    ensureDir(join(out, kind));
    for (const file of listFiles(join(src, kind)).filter(file => file.endsWith(".md"))) {
      const name = basename(file, ".md");
      const { fm, body } = splitFrontmatter(readFileSync(join(src, kind, file), "utf8"));
      const { profile, variant, model, effort } = routeSelection(profiles, name, "claude");
      // Preserve tool grants, descriptions, arguments and skill preloads. No sandbox expansion.
      if (/^(model|effort):/m.test(fm)) throw new Error(`Move ${name} model/effort into model-profiles.json`);
      const preload = kind === "agents" ? fm.replace(/^skills:\n/m, "skills:\n  - model-routing\n") : fm;
      const preamble = `> Claude runtime routing: read the model-routing skill. Default profile \`${profile}\`${variant ? `, variant \`${variant}\`` : ""}.\n` +
        `> Native model/effort frontmatter configures this turn or agent; a prompt does not switch models. ` +
        `Apply semantic risk overrides before substantive work. Confirm the actual selection; provider settings, ` +
        `environment variables or organization policy may override it. Report a mismatch and stop dependent work.\n` +
        `> Keep existing delegates and checkpoints; do not add a wrapper agent. ` +
        `A delegated role worker executes the body directly and returns an escalation to its coordinator ` +
        `instead of spawning a nested subagent. Use supported native Agent model/effort overrides only when exposed.\n\n`;
      writeFileSync(join(out, kind, file), `---\n${preload}\nmodel: ${JSON.stringify(model)}\neffort: ${JSON.stringify(effort)}\n---\n` + preamble + body);
    }
  }
}

// ---- MAIN -----------------------------------------------------------------

const args = parseArgs(process.argv.slice(2));
const target = args.target;
const src = args.src;
const out = args.out;
if (!target || !src || !out) {
  console.error("usage: ks-build.mjs --target claude|codex --src <dir> --out <dir>");
  process.exit(2);
}
profiles = loadProfiles(join(src, "config/model-profiles.json"));
// Resolve every route before emitting anything, so missing mappings never leave partial tooling.
for (const kind of ["commands", "agents"]) {
  for (const file of listFiles(join(src, kind)).filter(file => file.endsWith(".md"))) {
    routeSelection(profiles, basename(file, ".md"), target);
  }
}
ensureDir(out);
if (target === "codex") emitCodex(src, out);
else if (target === "claude") emitClaude(src, out);
else { console.error(`unknown target: ${target}`); process.exit(2); }
console.log(`ks-build: emitted ${target} into ${out}`);
