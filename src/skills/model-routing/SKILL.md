---
name: model-routing
description: Semantic model profiles for Codex and Claude; explicit runtime selection, controlled fallbacks and risk escalation.
---
# Semantic model routing

The pipeline chooses a profile, not a model identifier. The only editable mapping is
`src/config/model-profiles.json` in the method's source. The installer generates a copy
beside this skill as `model-profiles.json` for each tool. Do not edit generated copies.
Read the installed mapping before selecting a worker; do not use a remembered model ID.
No project model table or `AGENTS.local.md` change is needed.

| Work | Profile |
| --- | --- |
| Orchestration / coordination | balanced, variant coordination |
| Status, help, bootstrap, ship mechanics | fast |
| PRD, stories, research synthesis, plan, flow, ordinary implementation | balanced |
| Architecture, story breakdown review, code review | deep |
| Visual design / design system | visual |
| Tightly scoped chores, targeted code discovery | fast |
| Persistent hard problem after a serious failed attempt | expert |
| Expert attempt still blocked | expert, variant escalated |

Profiles do not rank models automatically. The configured model, effort and any approved
fallback are provider-specific; evaluate a replacement before changing the central file.

## Resolve and validate before dispatch

Read the request, acceptance criteria, plan and existing findings. Apply the strongest
risk override below, then resolve that profile and variant from the installed mapping.
Generated commands carry their default profile. A prompt cannot switch the running model.

For a local Codex CLI, run from the target workspace:

    node <installed-model-routing-dir>/scripts/resolve-profile.mjs deep
    node <installed-model-routing-dir>/scripts/resolve-profile.mjs expert --variant escalated

The helper queries that CLI's paginated `model/list` catalog and checks the exact model
and effort. It performs no inference, does not change the session, and does not certify a
different desktop/cloud host. Prefer the executing host's own exposed catalog. Never use
the public API model list, an alias, a model's self-report or an old session as evidence.
If no matching catalog is exposed, report availability as unverified, attempt one explicit
supported selection and require host confirmation, or stop if confirmation is unavailable.
Catalog presence is not proof of successful inference. A missing model or unsupported
effort blocks dependent work unless a controlled fallback below is explicitly selected.

Claude's configuration can be resolved with `--target claude`; this helper reports its
availability **unverified**, because it has no Claude catalog API. Native command/agent
`model` and `effort` frontmatter come from the same profiles. Confirm the actual runtime
selection using capabilities exposed by that Claude client. Organization restrictions,
environment variables and hooks may change or ignore the requested model/effort. Do not
invent detection, ignore a warning or continue critical work on an unconfirmed selection.

## Runtime adapters and context

On Codex, use real `spawn_agent` model/effort parameters and `fork_turns: "none"` when
selecting another model or effort. Send the absolute worktree, exact branch, command/role
skill path, task, authorization and gate state, document paths, verified evidence and
unresolved questions. Read those files instead of assuming inherited history.
`agents/openai.yaml` is interface metadata, not a model selector.

Native `ks-implementer`, `ks-reviewer` and `ks-stories-reviewer` TOML roles pin generated
defaults. Use one only if the host exposes a native-role selector and confirms its role,
model and effort match the resolved profile after overrides. `task_name` is only a label.
A Codex native file takes precedence over spawn overrides: use an unpinned explicitly
selected worker with the same role skill for a different route or configured fallback.
Native files do not by themselves enforce fresh context or a new read-only sandbox.

On Claude, native frontmatter selects the command turn or role defaults; it is not a prompt
claim. Existing Agent delegations can use supported per-invocation model/effort parameters
for overrides. Keep canonical tool grants, skill preloads and role restrictions. A delegated
Claude role that needs escalation returns evidence to its coordinator; it cannot start a
nested subagent. Do not add wrapper agents around commands that already delegate.

If model/effort selection or confirmation is unavailable, report the exact limitation and
stop that dependent work. Never silently inherit, claim a prompt switched a model or infer
one provider's capability from the other. Wait before transferring ownership of a writable
workspace; only read-only discovery may overlap safely. Keep mandatory isolated
implementation and fresh review, all worktree checks and human validation/ship checkpoints.

## Controlled fallback

No alternatives are configured by default. A fallback must be listed on that exact
profile/target with `approved: true` and an evaluation `reason`. It preserves the selected
effort, including variants; equal effort does not prove equivalent model quality. The
configuration owner explicitly approves equivalence for that profile, including critical
reviews. Never infer a substitute from its name, a higher tier or catalog ordering.

The Codex helper defaults to failing closed. `--allow-fallback` opts into only configured,
approved and catalog-compatible alternatives. Its output and stderr identify the requested
selection, replacement and reason; surface that information before dependent work. Never
send a fallback through a native role pinned to a different model. For Claude, the helper
cannot validate fallback availability: require explicit host selection and confirmation,
or stop. An inference failure does not authorize an unconfigured retry or a weaker model.

## Setup and ship decisions

The fast profile handles setup/bootstrap and ship mechanics. Ambiguous framing/settings,
CI-failure diagnosis and nonmechanical merge decisions require balanced; risk rules still
require deep where applicable. Escalation never invents missing settings, replaces
user-owned choices/checkpoints or permits merging with red checks. Preserve fail-closed
ship gates and explicit restrictions.

## Targeted research in every project

A trivial lookup — one symbol/path, one grep/read, or reuse of adequate existing evidence —
stays in the current phase worker. Do not dispatch an agent merely to lower the model tier.
This exception never bypasses mandatory isolated implementation or fresh review.

Delegate meaningful bounded multi-read discovery to fast only when isolation or material
work justifies dispatch overhead. Give it a read-only question with paths/symbols; require
source `path:line` references, observed behavior, signatures and explicit uncertainties.
The balanced phase worker synthesizes the findings and owns conclusions. Cross-module
contracts, ambiguity, conflicting evidence or expanded scope require balanced; the
strongest risk override still wins. This is within an existing phase, not a new phase.
A tightly scoped chore implementer uses fast; uncertain or cross-module tooling uses
balanced. Bootstrap mechanics may use fast. Never add reviewers or tests merely to route.

## Automatic risk overrides (all projects)

Economy/resource/reward mutations, authentication, authorization/tenant scope/security or
sessions, database transactions, rollback/concurrency/idempotency and cross-language
determinism require **deep** for substantive analysis, planning, implementation and review.
This includes transactional database behavior and cross-language determinism without a
project-specific policy. Fast discovery may locate references, but never makes the risk
decision. Visual work hands a high-risk rule decision to deep before proceeding.

A persistent hard problem escalates to **expert** after a serious failed attempt with a
reproducible unresolved cause, incompatible evidence or a reasoning impasse. If that expert
attempt remains blocked, use **expert, variant escalated**. The central mapping preserves
each provider's intended effort progression. Pass attempted approaches, exact errors,
source references, remaining unknowns and the escalation reason. Do not loop without new
evidence. No max/ultra or extra review by default. Plan validation, isolated implementation,
fresh review, verification and ship gates remain unchanged.
