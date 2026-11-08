import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const moduleUrl = pathToFileURL(resolve('src/skills/model-routing/scripts/codex-client.mjs'));

test('catalog validation requires the exact model and supported effort without aliases or fallback', async () => {
  const { requireSelection } = await import(moduleUrl);
  const catalog = [{ id: 'alias', model: 'test-catalog-model', supportedReasoningEfforts: [{ reasoningEffort: 'high' }] }];
  assert.doesNotThrow(() => requireSelection(catalog, 'test-catalog-model', 'high'));
  assert.throws(() => requireSelection(catalog, 'alias', 'high'), /unavailable model/);
  assert.throws(() => requireSelection(catalog, 'test-catalog-model', 'medium'), /unsupported effort/);
  assert.throws(() => requireSelection(catalog, 'missing', 'high'), /unavailable model/);
  assert.throws(() => requireSelection([], 'test-catalog-model', 'high'), /unavailable model/);
});

test('stdio preflight handles RPC errors, timeouts and process cleanup without inference', async () => {
  const { CodexClient, listModels, requireSelection } = await import(moduleUrl);
  const dir = mkdtempSync(join(tmpdir(), 'ks-catalog-rpc-'));
  const command = join(dir, 'codex-fixture.mjs');
  // External protocol fixture: exercise our real transport without login/network/inference.
  writeFileSync(command, `#!/usr/bin/env node
import { createInterface } from 'node:readline';
createInterface({ input: process.stdin }).on('line', line => {
  const m = JSON.parse(line);
  if (m.method === 'initialized' || m.method === 'hang') return;
  const response = { id: m.id };
  if (m.method === 'initialize') response.result = {};
  else if (m.method === 'model/list') response.result = { data: [{ model: 'test-catalog-model', supportedReasoningEfforts: [{ reasoningEffort: 'high' }] }] };
  else response.error = { code: -32601, message: 'unsupported method' };
  process.stdout.write(JSON.stringify(response) + '\\n');
});
`, { mode: 0o755 });
  const client = new CodexClient({ command, timeoutMs: 1000 });
  try {
    await client.initialize();
    requireSelection(await listModels(client), 'test-catalog-model', 'high');
    await assert.rejects(client.request('not-a-method'), /unsupported method/);
    await assert.rejects(client.request('hang'), /timeout/);
    assert.equal(client.pending.size, 0);
  } finally {
    client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('catalog discovery consumes all pages and rejects malformed or cyclic pagination', async () => {
  const { listModels } = await import(moduleUrl);
  const first = { model: 'one' }, second = { model: 'two' };
  const client = { request: async (method, params) => {
    assert.equal(method, 'model/list');
    assert.equal(params.includeHidden, true);
    return params.cursor ? { data: [second], nextCursor: null } : { data: [first], nextCursor: 'page2' };
  } };
  assert.deepEqual(await listModels(client), [first, second]);
  await assert.rejects(listModels({ request: async () => ({}) }), /Invalid model catalog/);
  await assert.rejects(listModels({ request: async () => ({ data: [], nextCursor: 'again' }) }), /Repeated catalog cursor/);
});
