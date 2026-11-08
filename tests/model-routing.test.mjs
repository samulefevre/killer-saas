import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...parts) => readFileSync(join(...parts), 'utf8');
function fixture(run) {
  const path = mkdtempSync(join(tmpdir(), 'ks-model-routing-'));
  try { return run(path); } finally { rmSync(path, { recursive: true, force: true }); }
}
function generate(target, out, src = join(root, 'src')) {
  return execFileSync(process.execPath, [join(root, 'bin/ks-build.mjs'), '--target', target, '--src', src, '--out', out], { encoding: 'utf8' });
}

test('Codex generation uses semantic routes and preserves all canonical bodies and gates', () => fixture((path) => {
  generate('codex', path);
  const expected = {
    fast: ['ks-help', 'ks-status', 'ks-setup', 'ks-ship', 'ks-chore'],
    balanced: ['ks-orchestrator', 'ks-prd', 'ks-stories', 'ks-research', 'ks-plan', 'ks-flow', 'ks-execute', 'implementer', 'ks-test-prune'],
    deep: ['ks-architect', 'ks-stories-review', 'stories-reviewer', 'ks-review', 'reviewer'],
    visual: ['ks-design', 'ks-design-system'],
  };
  for (const [profile, names] of Object.entries(expected)) {
    for (const name of names) {
      const output = read(path, 'skills', name, 'SKILL.md');
      assert.ok(output.includes(`profile \`${profile}\``), name);
      assert.match(output, /fork_turns: "none"/);
      assert.match(output, /model-routing/);
      assert.doesNotMatch(output, /gpt-\d/);
      assert.match(output, /Mandatory isolated implementation and fresh review still apply/);
      const kind = name.startsWith('ks-') ? 'commands' : 'agents';
      const body = read(root, 'src', kind, `${name}.md`).split('\n---\n').slice(1).join('\n---\n')
        .replace(/@templates\//g, 'templates/').replace(/@AGENTS\.md/g, 'AGENTS.md');
      assert.ok(output.endsWith(body), `${name} body/gates preserved`);
      if (kind === 'commands') assert.doesNotMatch(read(path, 'skills', name, 'agents/openai.yaml'), /gpt-|reasoning_effort|fork_turns/);
    }
  }
  for (const name of ['ks-orchestrator', 'ks-flow', 'ks-execute', 'ks-review', 'ks-chore', 'ks-stories-review']) {
    assert.match(read(path, 'skills', name, 'SKILL.md'), /do not add a wrapper agent/);
  }
  assert.equal(read(path, 'skills/model-routing/SKILL.md'), read(root, 'src/skills/model-routing/SKILL.md'));
  assert.deepEqual(JSON.parse(read(path, 'skills/model-routing/model-profiles.json')), JSON.parse(read(root, 'src/config/model-profiles.json')));
}));

test('unknown commands fail closed instead of inheriting an unspecified model', () => fixture((path) => {
  cpSync(join(root, 'src'), join(path, 'src'), { recursive: true });
  writeFileSync(join(path, 'src/commands/ks-unknown.md'), '---\ndescription: unknown\n---\nBody');
  const result = spawnSync(process.execPath, [join(root, 'bin/ks-build.mjs'), '--target', 'codex', '--src', join(path, 'src'), '--out', join(path, 'out')], { encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Missing explicit route/);
}));

test('Claude adapter sets provider profiles while preserving tools, bodies and procedure preloads', () => fixture((path) => {
  generate('claude', path);
  for (const kind of ['commands', 'agents']) {
    for (const file of readdirSync(join(root, 'src', kind))) {
      const source = read(root, 'src', kind, file);
      const output = read(path, kind, file);
      const [sourceFm, ...body] = source.slice(4).split('\n---\n');
      assert.ok(output.endsWith(body.join('\n---\n')), `${kind}/${file} canonical body`);
      const outputFm = output.slice(4).split('\n---\n')[0]
        .replace(/\nmodel: .*\neffort: .*$/, '').replace('  - model-routing\n', '');
      assert.equal(outputFm, sourceFm, `${kind}/${file} tool grants and preloads`);
    }
  }
  assert.match(read(path, 'agents/implementer.md'), /^model: "sonnet"$/m);
  assert.match(read(path, 'agents/reviewer.md'), /^model: "opus"$/m);
  assert.match(read(path, 'commands/ks-status.md'), /^model: "haiku"$/m);
  assert.match(read(path, 'agents/reviewer.md'), /  - model-routing/);
}));

test('repeated project installs preserve custom settings/skills/templates and match generated output', () => fixture((path) => {
  const project = join(path, 'project');
  const home = join(path, 'home');
  mkdirSync(join(project, '.codex/skills/custom'), { recursive: true });
  mkdirSync(home);
  const local = 'Target branch: dev\nShip confirmation: automatic\nProject conventions: retain me\n';
  const config = 'model = "custom-model"\n';
  writeFileSync(join(project, 'AGENTS.local.md'), local);
  writeFileSync(join(project, '.codex/config.toml'), config);
  writeFileSync(join(project, '.codex/skills/custom/SKILL.md'), 'custom skill');
  mkdirSync(join(project, '.codex/agents'), { recursive: true });
  writeFileSync(join(project, '.codex/agents/personal.toml'), 'name = "personal"');
  writeFileSync(join(project, 'CLAUDE.md'), 'existing Claude file');
  const install = (...args) => execFileSync('bash', [join(root, 'install.sh'), ...args], {
    cwd: project, env: { ...process.env, HOME: home }, encoding: 'utf8',
  });
  install('--target', 'codex');
  writeFileSync(join(project, 'templates/plan.md'), 'locally edited template');
  install('update', '--target', 'codex');
  assert.equal(read(project, 'AGENTS.local.md'), local);
  assert.equal(read(project, '.codex/config.toml'), config);
  assert.equal(read(project, '.codex/skills/custom/SKILL.md'), 'custom skill');
  assert.equal(read(project, '.codex/agents/personal.toml'), 'name = "personal"');
  assert.equal(read(project, 'CLAUDE.md'), 'existing Claude file');
  assert.equal(read(project, 'templates/plan.md'), 'locally edited template');
  assert.equal(read(project, 'AGENTS.md'), read(root, 'src/AGENTS.md') + '\n---\n\n' + local);
  const expected = join(path, 'expected');
  generate('codex', expected);
  const manifest = read(project, '.codex/.ks-manifest').trim().split('\n');
  const owned = ['skills', 'agents'].flatMap(kind => readdirSync(join(expected, kind)).map(name => `${kind}/${name}`));
  assert.deepEqual(manifest.sort(), owned.sort());
  for (const skill of manifest.filter(entry => entry.startsWith('skills/'))) {
    assert.equal(read(project, '.codex', skill, 'SKILL.md'), read(expected, skill, 'SKILL.md'));
  }
  for (const agent of manifest.filter(entry => entry.startsWith('agents/'))) {
    assert.equal(read(project, '.codex', agent), read(expected, agent));
  }
  const check = install('--check', '--target', 'codex');
  assert.match(check, /conforme à la méthode/);
  assert.doesNotMatch(check, /modifié localement|n.existe plus|supprimé localement/);
}));

test('native Codex roles pin defaults, load canonical procedures and retain role restrictions', () => fixture((path) => {
  generate('codex', path);
  for (const [name, effort] of [['implementer', 'medium'], ['reviewer', 'high'], ['stories-reviewer', 'high']]) {
    const toml = read(path, 'agents', `ks-${name}.toml`);
    assert.match(toml, new RegExp(`name = "ks-${name}"`));
    const mapping = JSON.parse(read(root, 'src/config/model-profiles.json'));
    const route = mapping.routes[name];
    assert.ok(toml.includes(`model = ${JSON.stringify(mapping.profiles[route.profile].codex.model)}`));
    assert.ok(toml.includes(`model_reasoning_effort = "${effort}"`));
    // Parse through a real TOML implementation, including escaping and instruction round-trip.
    const parsed = JSON.parse(execFileSync('python3', ['-c', 'import tomllib,json,sys; print(json.dumps(tomllib.load(open(sys.argv[1],"rb"))))', join(path, 'agents', `ks-${name}.toml`)], { encoding: 'utf8' }));
    const body = read(root, 'src/agents', `${name}.md`).split('\n---\n').slice(1).join('\n---\n')
      .replace(/@templates\//g, 'templates/').replace(/@AGENTS\.md/g, 'AGENTS.md');
    assert.ok(parsed.developer_instructions.endsWith(body));
    assert.match(parsed.developer_instructions, /Read .*SKILL.md/);
    assert.match(parsed.developer_instructions, /executes the body directly/);
  }
  const instructions = read(path, 'skills/ks-execute/SKILL.md');
  assert.match(instructions, /native.*ks-implementer/);
  assert.match(instructions, /takes precedence/);
  assert.match(instructions, /Never use a pinned default role for an override/);
}));

test('curl and cached-installer fallback fetch the approved fork', () => fixture((path) => {
  const bin = join(path, 'bin');
  const project = join(path, 'project');
  mkdirSync(bin); mkdirSync(project);
  const log = join(path, 'git-arguments');
  // Exercise fallback without network: this fake git accepts exactly the approved clone.
  writeFileSync(join(bin, 'git'), `#!/bin/sh\nif [ "$1" = clone ]; then\n  [ "$4" = https://github.com/samulefevre/killer-saas.git ] || exit 23\n  printf '%s' "$4" > "$KS_TEST_LOG"\n  cp -R "$KS_TEST_SOURCE/." "$5/"\nelse\n  printf fixture\nfi\n`, { mode: 0o755 });
  const payload = join(path, 'payload');
  mkdirSync(payload);
  cpSync(join(root, 'src'), join(payload, 'src'), { recursive: true });
  cpSync(join(root, 'bin'), join(payload, 'bin'), { recursive: true });
  cpSync(join(root, 'install.sh'), join(payload, 'install.sh'));
  execFileSync('bash', ['-s', '--', '--target', 'codex'], {
    input: read(root, 'install.sh'), cwd: project,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, KS_TEST_SOURCE: payload, KS_TEST_LOG: log },
  });
  assert.equal(read(log), 'https://github.com/samulefevre/killer-saas.git');
  assert.match(read(project, '.codex/skills/ks-plan/SKILL.md'), /profile `balanced`/);
}));
