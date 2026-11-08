# Semantic model profiles — verification

Date: 2026-11-08. Local source changes; includes the preceding native-agent work in this chat.

## Architecture and authorization

The prior generator embedded phase/model tuples, the routing skill repeated model IDs,
and the Claude installer copied source frontmatter unchanged. The user requested semantic
profiles and one central mapping, then explicitly chose a new Claude allocation rather
than keeping its original implementer/reviewer models.

`src/config/model-profiles.json` is now the only current model mapping. It defines five
profiles, both provider adapters, command/role routes and coordination/expert variants.
The Codex choices and effort progression are retained. Claude uses the configured
lightweight/balanced/strong family aliases, with reviewers explicitly on `deep`.
Canonical source agents no longer carry model frontmatter.

The existing zero-dependency Node generator emits both targets. Claude command/agent
frontmatter and Codex native TOML receive resolved defaults; command/role bodies, tool
grants, procedure preloads and pipeline gates remain. Both installers stage output before
replacement and own the mapping inside the existing `model-routing` skill directory.
Node.js is now required for Claude generation too; no npm dependency was added.

## Verification

- New profile/fallback/generation tests were observed failing before implementation.
- `node --test tests/*.test.mjs`: 13 passed, 0 failed, 1 opt-in live test skipped (14 total).
  The offline suite covers semantic routes; strict configuration validation; both native
  adapters; canonical body/tool preservation; mapping-only changes; primary preference;
  approved opt-in fallback selection; absent/incompatible alternatives; effort preservation;
  project/global updates; personal-file preservation; invalid-update preservation; and
  generated-output drift checks.
- The real Codex test passed on CLI 0.167.0 in 40.5 seconds. It obtains primary/variant
  selections from the generated mapping, checks their CLI catalog compatibility and
  observes exactly one child through persisted parent/child relations.
- Child runtime model/effort matched the configured `deep` selection in every recorded
  context. A parent-only marker was absent from the child rollout, and the expected blocked
  review for missing inputs was present. No model IDs were substituted to pass the test.
- An unavailable-model sentinel was rejected by preflight. Actual provider refusal after
  a catalog-positive selection was not induced; inference success was exercised on the
  review model, not on every model in the catalog.

Live probe token usage (cached input is a subset of input):

| Path | Input | Cached input | Output | Total |
| --- | ---: | ---: | ---: | ---: |
| Direct worker | 92,306 | 72,320 | 349 | 92,655 |
| Delegated coordinator | 117,085 | 85,248 | 380 | 117,465 |
| Delegated worker | 91,532 | 65,408 | 371 | 91,903 |

This synthetic missing-input review includes coordinator warmup and differing cache/context
overhead. It is not a production phase benchmark or proof of financial savings.

## Limits

Native Codex role loading remains unverified: the tested host supports explicit model/effort
selection, and naming a task does not select a native role. `KS_CODEX_NATIVE=1` is a
separate strict requirement. A native file pinned to another selection must not be used
for an override or configured fallback.

Claude Code is not installed here (`claude` was not found), so Claude runtime model/effort
selection, account access and environment/organization overrides were not tested. The
resolver returns its availability as unverified and does not invent a Claude catalog API.
Native frontmatter syntax is based on the official command/skill and subagent documentation.

All production fallback lists are empty. Selection tests use synthetic catalog fixtures;
no unevaluated production replacement is approved. Approval is a configuration-owner quality
decision; preserving effort does not prove model equivalence. Codex fallback requires an
explicit opt-in, reports original selection/error and replacement/reason, and checks the
CLI catalog. No helper can certify another host or silently authorize a weaker critical task.

Node syntax checks, `bash -n install.sh` and `git diff --check` passed.
No publication, merge, project installation or global activation is included.

References: [Codex subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents),
[Claude subagents](https://code.claude.com/docs/en/sub-agents),
[Claude native model/effort command fields](https://code.claude.com/docs/en/skills).
