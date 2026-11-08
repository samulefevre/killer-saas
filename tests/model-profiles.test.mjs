import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, cpSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const helper = new URL('../src/skills/model-routing/scripts/profiles.mjs', import.meta.url);
const configPath = join(root, 'src/config/model-profiles.json');
const read = path => readFileSync(path, 'utf8');
const config = () => JSON.parse(read(configPath));
const build = (target, src, out) => execFileSync(process.execPath, [join(root, 'bin/ks-build.mjs'), '--target', target, '--src', src, '--out', out]);

test('semantic profiles preserve Codex coordination and escalation while configuring Claude separately', async () => {
  const { validateProfiles, resolveProfile, routeSelection } = await import(helper);
  const c = validateProfiles(config());
  assert.equal(routeSelection(c, 'ks-orchestrator', 'codex').effort, 'low');
  assert.equal(resolveProfile(c, 'expert', 'codex').effort, 'medium');
  assert.equal(resolveProfile(c, 'expert', 'codex', 'escalated').effort, 'high');
  assert.equal(resolveProfile(c, 'balanced', 'claude').model, 'sonnet');
  assert.equal(resolveProfile(c, 'deep', 'claude').model, 'opus');
  assert.equal(resolveProfile(c, 'fast', 'claude').model, 'haiku');
  assert.throws(() => routeSelection(c, 'ks-unknown', 'codex'), /Missing explicit route/);
  const invalid = config(); invalid.routes['ks-review'].profile = 'typo';
  assert.throws(() => validateProfiles(invalid), /Unknown profile/);
  const misspelled = config(); misspelled.profiles.deep.codex.effrot = 'low';
  assert.throws(() => validateProfiles(misspelled), /Unknown.*effrot/);
});

test('project and global updates regenerate both providers from one changed mapping and preserve personal files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ks-profile-installs-'));
  try {
    const payload = join(dir, 'payload'), project = join(dir, 'project'), home = join(dir, 'home');
    mkdirSync(project); mkdirSync(home); mkdirSync(payload);
    for (const entry of ['src', 'bin', 'install.sh']) cpSync(join(root, entry), join(payload, entry), { recursive: true });
    const install = (...args) => execFileSync('bash', [join(payload, 'install.sh'), ...args], {
      cwd: project, env: { ...process.env, HOME: home }, encoding: 'utf8',
    });
    install('--target', 'all'); install('--global', '--target', 'all');
    const destinations = [project, home].flatMap(scope => ['.codex', '.claude'].map(target => join(scope, target)));
    for (const dest of destinations) {
      writeFileSync(join(dest, 'agents/personal.txt'), 'personal agent');
      writeFileSync(join(dest, 'config.toml'), 'personal settings');
    }
    const c = config();
    c.profiles.balanced.codex.model = 'test-updated-model';
    c.profiles.balanced.claude.model = 'haiku';
    writeFileSync(join(payload, 'src/config/model-profiles.json'), JSON.stringify(c));
    install('update', '--target', 'all'); install('--global', '--target', 'all');
    for (const scope of [project, home]) {
      assert.match(read(join(scope, '.codex/agents/ks-implementer.toml')), /model = "test-updated-model"/);
      assert.match(read(join(scope, '.claude/agents/implementer.md')), /^model: "haiku"$/m);
    }
    for (const dest of destinations) {
      assert.equal(read(join(dest, 'agents/personal.txt')), 'personal agent');
      assert.equal(read(join(dest, 'config.toml')), 'personal settings');
      assert.doesNotMatch(read(join(dest, '.ks-manifest')), /personal|config.toml/);
      assert.deepEqual(JSON.parse(read(join(dest, 'skills/model-routing/model-profiles.json'))), c);
      const cli = spawnSync(process.execPath, [join(dest, 'skills/model-routing/scripts/resolve-profile.mjs'), 'balanced', '--target', 'claude'], { encoding: 'utf8' });
      assert.equal(cli.status, 0, cli.stderr);
      assert.equal(JSON.parse(cli.stdout).model, 'haiku');
      assert.equal(JSON.parse(cli.stdout).availability, 'unverified');
    }
    assert.doesNotMatch(install('--check', '--target', 'all'), /modifié localement|n.existe plus|supprimé localement/);
    writeFileSync(join(payload, 'src/config/model-profiles.json'), '{}');
    const failed = spawnSync('bash', [join(payload, 'install.sh'), 'update', '--target', 'codex'], {
      cwd: project, env: { ...process.env, HOME: home }, encoding: 'utf8',
    });
    assert.notEqual(failed.status, 0);
    assert.match(read(join(project, '.codex/agents/ks-implementer.toml')), /test-updated-model/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('fallbacks require explicit approval and opt-in, preserve effort and emit the replacement reason', async () => {
  const { validateProfiles, selectCodexProfile } = await import(helper);
  const c = config();
  c.profiles.deep.codex.fallbacks = [{ model: 'test-approved-alternative', approved: true, reason: 'Evaluated for critical reviews' }];
  validateProfiles(c);
  const catalog = [{ model: 'test-approved-alternative', supportedReasoningEfforts: [{ reasoningEffort: 'high' }] }];
  assert.throws(() => selectCodexProfile(c, 'deep', catalog), /unavailable model/);
  const chosen = selectCodexProfile(c, 'deep', catalog, { allowFallback: true });
  assert.equal(chosen.model, 'test-approved-alternative');
  assert.equal(chosen.effort, 'high');
  assert.equal(chosen.fallback, true);
  assert.equal(chosen.reason, 'Evaluated for critical reviews');
  const primary = { model: c.profiles.deep.codex.model, supportedReasoningEfforts: [{ reasoningEffort: 'high' }] };
  const retained = selectCodexProfile(c, 'deep', [primary, ...catalog], { allowFallback: true });
  assert.equal(retained.model, primary.model);
  assert.equal(retained.fallback, false, 'an available primary must not be replaced');
  const incompatible = [{ model: 'test-approved-alternative', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] }];
  assert.throws(() => selectCodexProfile(c, 'deep', incompatible, { allowFallback: true }), /No compatible configured fallback/);
  assert.throws(() => selectCodexProfile(c, 'deep', [], { allowFallback: true }), /No compatible configured fallback/);
  c.profiles.deep.codex.fallbacks[0].effort = 'low';
  assert.throws(() => validateProfiles(c), /preserve.*effort/);
  delete c.profiles.deep.codex.fallbacks[0].effort;
  c.profiles.deep.codex.fallbacks[0].approved = false;
  assert.throws(() => validateProfiles(c), /approved/);
});

test('changing only the central mapping updates both adapters and native agents without changing source skills', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ks-profiles-'));
  try {
    const src = join(dir, 'src'); cpSync(join(root, 'src'), src, { recursive: true });
    const before = read(join(src, 'skills/model-routing/SKILL.md'));
    const c = config();
    c.profiles.balanced.codex.model = 'test-next-generation-model';
    c.profiles.balanced.claude.model = 'opus';
    writeFileSync(join(src, 'config/model-profiles.json'), JSON.stringify(c));
    build('codex', src, join(dir, 'codex')); build('claude', src, join(dir, 'claude'));
    assert.match(read(join(dir, 'codex/agents/ks-implementer.toml')), /model = "test-next-generation-model"/);
    assert.match(read(join(dir, 'claude/agents/implementer.md')), /^model: "opus"$/m);
    assert.match(read(join(dir, 'claude/commands/ks-plan.md')), /^model: "opus"$/m);
    assert.match(read(join(dir, 'codex/skills/ks-plan/SKILL.md')), /profile `balanced`/);
    assert.doesNotMatch(read(join(dir, 'codex/skills/ks-plan/SKILL.md')), /test-next-generation-model/);
    assert.deepEqual(JSON.parse(read(join(dir, 'codex/skills/model-routing/model-profiles.json'))), c);
    assert.deepEqual(JSON.parse(read(join(dir, 'claude/skills/model-routing/model-profiles.json'))), c);
    assert.equal(read(join(src, 'skills/model-routing/SKILL.md')), before);
    c.profiles.deep.codex.effort = '';
    writeFileSync(join(src, 'config/model-profiles.json'), JSON.stringify(c));
    const result = spawnSync(process.execPath, [join(root, 'bin/ks-build.mjs'), '--target', 'codex', '--src', src, '--out', join(dir, 'invalid')]);
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(join(dir, 'invalid/skills')), false, 'invalid mapping must fail before output is emitted');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
