#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { CodexClient, listModels } from './codex-client.mjs';
import { loadProfiles, resolveProfile, selectCodexProfile } from './profiles.mjs';

const [profile, ...args] = process.argv.slice(2);
let target = 'codex', variant, allowFallback = false;
try {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--target') target = args[++i];
    else if (args[i] === '--variant') variant = args[++i];
    else if (args[i] === '--allow-fallback') allowFallback = true;
    else throw new Error(`Unknown argument: ${args[i]}`);
  }
  if (!profile || !target || args.at(-1) === '--variant') throw new Error('usage: resolve-profile.mjs <profile> [--variant <name>] [--target codex|claude] [--allow-fallback]');
  if (!['codex', 'claude'].includes(target)) throw new Error(`Unknown target: ${target}`);
  const config = loadProfiles(fileURLToPath(new URL('../model-profiles.json', import.meta.url)));
  if (target === 'claude') {
    if (allowFallback) throw new Error('Claude availability cannot be queried by this helper; no automatic fallback');
    console.log(JSON.stringify({ ...resolveProfile(config, profile, target, variant), availability: 'unverified', inference: 'not tested' }));
  } else {
    const client = new CodexClient();
    try {
      await client.initialize();
      const selected = selectCodexProfile(config, profile, await listModels(client), { variant, allowFallback });
      if (selected.fallback) console.error(`Configured fallback: ${selected.unavailablePrimary.model} -> ${selected.model}; ${selected.reason}`);
      console.log(JSON.stringify({ ...selected, availability: 'CLI catalog only', inference: 'not tested' }));
    } finally { client.close(); }
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
