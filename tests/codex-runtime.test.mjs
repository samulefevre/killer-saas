// Opt-in: real Codex inference, explicit selection and child rollout evidence.
// KS_CODEX_LIVE=1 node --test tests/codex-runtime.test.mjs
// Add KS_CODEX_NATIVE=1 to require native-role support instead of explicit fallback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { CodexClient, listModels, requireSelection } from '../src/skills/model-routing/scripts/codex-client.mjs';
import { loadProfiles, resolveProfile, routeSelection } from '../src/skills/model-routing/scripts/profiles.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const native = process.env.KS_CODEX_NATIVE === '1';

test('live Codex: selected review model, fresh context, unavailable selection and dispatch usage', {
  skip: process.env.KS_CODEX_LIVE !== '1' && 'set KS_CODEX_LIVE=1 (uses Codex quota)',
  timeout: 240000,
}, async t => {
  const workspace = mkdtempSync(join(tmpdir(), 'ks-codex-live-'));
  const tooling = join(workspace, '.codex');
  execFileSync(process.execPath, [join(root, 'bin/ks-build.mjs'), '--target', 'codex', '--src', join(root, 'src'), '--out', tooling]);
  mkdirSync(join(workspace, 'docs'));
  const client = new CodexClient({ cwd: workspace });
  const roots = [];
  try {
    await client.initialize();
    const catalog = await listModels(client);
    const config = loadProfiles(join(tooling, 'skills/model-routing/model-profiles.json'));
    const review = routeSelection(config, 'reviewer', 'codex');
    const coordination = routeSelection(config, 'ks-orchestrator', 'codex');
    // Check central primary selections and variants, including all escalation routes.
    for (const name of Object.keys(config.profiles)) {
      const selection = resolveProfile(config, name, 'codex');
      requireSelection(catalog, selection.model, selection.effort);
    }
    for (const [variant, entry] of Object.entries(config.variants)) {
      const selection = resolveProfile(config, entry.profile, 'codex', variant);
      requireSelection(catalog, selection.model, selection.effort);
    }
    assert.throws(() => requireSelection(catalog, 'ks-deliberately-unavailable', review.effort), /unavailable model/);

    const start = async ({ model, effort }, instructions) => {
      const result = await client.request('thread/start', {
        cwd: workspace, model, approvalPolicy: 'never', sandbox: 'read-only',
        config: { model_reasoning_effort: effort },
        developerInstructions: instructions, allowProviderModelFallback: false,
      });
      roots.push(result.thread.id);
      assert.equal(result.model, model, 'host must confirm the requested parent model');
      return result.thread;
    };
    const turn = async (thread, text) => {
      const offset = client.events.length;
      await client.request('turn/start', { threadId: thread.id, input: [{ type: 'text', text }] });
      const deadline = Date.now() + 180000;
      while (Date.now() < deadline) {
        const completed = client.events.slice(offset).find(event =>
          event.method === 'turn/completed' && event.params.threadId === thread.id);
        if (completed) {
          assert.equal(completed.params.turn.status, 'completed', JSON.stringify(completed.params.turn.error));
          return;
        }
        await delay(200);
      }
      throw new Error('Live Codex turn timed out');
    };
    const records = async thread => {
      const { thread: refreshed } = await client.request('thread/read', { threadId: thread.id, includeTurns: true });
      assert.ok(refreshed.path, 'host must expose a persisted rollout for independent verification');
      return readFileSync(refreshed.path, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    };
    const usage = thread => {
      const latest = client.events.filter(event => event.method === 'thread/tokenUsage/updated' && event.params.threadId === thread.id).at(-1);
      if (latest) return latest.params.tokenUsage.total;
      // Some hosts do not forward child notifications on the parent's connection.
      const tokenRecords = readFileSync(thread.path, 'utf8').trim().split('\n').map(line => JSON.parse(line));
      const total = tokenRecords.filter(record => record.type === 'event_msg' && record.payload.type === 'token_count')
        .at(-1)?.payload.info?.total_token_usage;
      assert.ok(total, `missing measured usage for ${thread.id}`);
      return { inputTokens: total.input_tokens, cachedInputTokens: total.cached_input_tokens,
        outputTokens: total.output_tokens, reasoningOutputTokens: total.reasoning_output_tokens, totalTokens: total.total_tokens };
    };
    const task = 'Review this workspace. No story id, plan or research has been supplied. Do not edit files. Return the canonical blocked review report for missing prerequisites; do not invent evidence.';
    const roleSkill = join(tooling, 'skills/reviewer/SKILL.md');
    const direct = await start(review, `Perform this review directly without delegates. Read and follow ${roleSkill}.`);
    await turn(direct, task);

    const parent = await start(coordination, 'You are a routing integration test coordinator. Do not perform reviews yourself. Use exactly one fresh child with the requested runtime selection, then wait for it. Do not edit files. A task_name is just a label, not a native role selector.');
    const marker = `parent-only-${randomUUID()}`;
    await turn(parent, `Keep this marker in parent context only: ${marker}. Reply READY without delegating.`);
    const selection = native
      ? 'Select the native ks-reviewer role using the host native-role parameter. If unavailable, report that and do not substitute a same-name generic worker.'
      : `Use an unpinned spawn_agent with explicit model "${review.model}", reasoning_effort "${review.effort}", task_name "ks_reviewer". Pass the worker this role skill path to read and follow: ${roleSkill}.`;
    await turn(parent, `Delegate this task with a fresh context (fork_turns none or the host equivalent). ${selection} Pass only the task, skill path and workspace ${workspace}, without earlier messages. Task: ${task}. Wait for its completion.`);
    // Read the host's persisted parent/child relation, not only streamed notifications.
    const children = [];
    for (const archived of [false, true]) {
      let cursor = null;
      do {
        const page = await client.request('thread/list', { parentThreadId: parent.id, archived, cursor, limit: 100 });
        children.push(...page.data.filter(thread => thread.parentThreadId === parent.id));
        cursor = page.nextCursor ?? null;
      } while (cursor);
    }
    assert.equal(children.length, 1, 'must observe exactly one real child, not a simulated response');
    const child = children[0];
    if (native) assert.equal(child.agentRole, 'ks-reviewer', 'a same-name generic worker is not a native role');
    const childRecords = await records(child);
    const contexts = childRecords.filter(record => record.type === 'turn_context');
    assert.ok(contexts.length, 'missing child runtime context');
    for (const record of contexts) {
      assert.equal(record.payload.model, review.model);
      assert.equal(record.payload.effort, review.effort);
    }
    assert.ok(!JSON.stringify(childRecords).includes(marker), 'parent context leaked into fresh child');
    assert.match(JSON.stringify(childRecords), /Review status: blocked/);
    t.diagnostic(JSON.stringify({
      phase: 'review', fixture: 'missing prerequisites', selection: native ? 'native' : 'explicit fallback',
      direct: usage(direct), delegatedCoordinator: usage(parent), delegatedWorker: usage(child),
      limitation: 'Synthetic single sample including coordinator warmup; not proof of production cost savings. Repeat representative phases and sum coordinator + worker usage.',
    }));
  } finally {
    for (const id of roots) {
      try { await client.request('thread/archive', { threadId: id }); } catch { /* preserve original failure */ }
    }
    client.close();
    rmSync(workspace, { recursive: true, force: true });
  }
});
