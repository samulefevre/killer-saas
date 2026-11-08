# Native Codex routing — source verification

Date: 2026-11-08. Based on `main` at `bbe4dab8`; local source changes only.

## Changes

- Emit native `ks-implementer`, `ks-reviewer`, `ks-stories-reviewer` TOML roles alongside
  the existing skills, with pinned defaults, canonical role bodies and required procedure
  loads. Preserve explicit selection as the fallback and for risk/chore/Astra overrides.
- Respect native-file precedence: a pinned ordinary implementer must not swallow a
  high-risk escalation. Preserve the current fresh-context and pipeline gates.
- Track generated native files in project/global installer manifests without claiming
  unrelated agent files or changing user configuration.
- Query the executing host's catalog before dispatch. The CLI helper uses paginated
  `model/list`, rejects missing model IDs/unsupported efforts and performs no inference.
- Add an opt-in real delegation test. It requires host rollout evidence of the
  actual model/effort, context isolation and a blocked review for missing inputs.
  It records direct/coordinator/child token usage when execution reaches those steps.
  `KS_CODEX_NATIVE=1` additionally requires native-role metadata.

## Executed checks

| Check | Result |
| --- | --- |
| `node --test tests/*.test.mjs` | 9 passed; live test skipped by default (10 total) |
| Native files parsed with Python `tomllib` | passed; canonical bodies round-trip |
| Repeated project install/update and drift check | passed; custom agent, skill, configuration and templates preserved |
| Claude identity generation | passed |
| `bash -n install.sh`, Node syntax checks, `git diff --check` | passed |
| CLI catalog after user upgrade to 0.167.0 | all seven policy model/effort pairs available |
| `KS_CODEX_LIVE=1 node --test tests/codex-runtime.test.mjs` | passed in 48.4 seconds; explicit fallback route |

The new generation/install tests were observed failing before native files were emitted.
Catalog validation/pagination tests were observed failing before the helper existed.
Transport tests use an external stdio fixture; they do not constitute live inference.

## Live evidence after the CLI upgrade

The user upgraded the standalone CLI from 0.147.0 to 0.167.0. The earlier CLI had none
of the four configured model IDs and the first live run stopped at catalog preflight.
After upgrade, all seven policy selections passed catalog validation.

A native-name-only probe then created a generic child with null native-role metadata and
inherited `low` effort. This host's `task_name` labels a worker; it is not a native-role
selector. The original event-only child discovery also missed that child. The test now
uses persisted parent/child relations, obtains child usage from its rollout when streamed
notifications are absent, and separates explicit selection from native-role verification.

The successful run observed exactly one child. All child runtime contexts recorded
`gpt-6.1-sol` / `high`, the parent's unique context marker was absent from the child rollout,
and the child returned the expected blocked review for missing prerequisites. This proves
the explicit-selection fallback in this CLI session; it does not prove native TOML role
loading, which remains **unverified**. An unavailable-model sentinel was rejected by
preflight without substitution. Successful inference was exercised for Sol only; catalog
presence for Luna, Terra and Astra is not proof of successful inference on those models.

Measured cumulative token usage for the successful synthetic review probe:

| Path | Input | Cached input (subset) | Output | Total |
| --- | ---: | ---: | ---: | ---: |
| Direct worker | 88,300 | 69,760 | 378 | 88,678 |
| Delegated coordinator | 117,068 | 100,608 | 366 | 117,434 |
| Delegated worker | 92,899 | 66,560 | 982 | 93,881 |

Delegated total: 211,315 tokens, including coordinator warmup; direct: 88,678.
No representative phase cost benchmark or financial savings are claimed. This is a single
synthetic missing-prerequisite review, with differing context/cache overhead; it cannot
decide whether production PRD/plan dispatch saves tokens or money. Follow the repeated-task
measurement procedure in `DOC.md` with the actual executing host.

References: [native schema and precedence](https://learn.chatgpt.com/docs/agent-configuration/subagents),
[app-server catalog and thread protocol](https://learn.chatgpt.com/docs/app-server).
