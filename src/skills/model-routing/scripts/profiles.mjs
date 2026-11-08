// Shared by build-time adapters and the installed runtime resolver. No provider guesses.
import { readFileSync } from 'node:fs';
import { requireSelection } from './codex-client.mjs';

const names = ['fast', 'balanced', 'deep', 'visual', 'expert'];
const targets = ['codex', 'claude'];
function object(value, label, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid ${label}`);
  for (const key of Object.keys(value)) if (!keys.includes(key)) throw new Error(`Unknown ${label} field: ${key}`);
}
function string(value, label) {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() || /[\r\n\x00-\x1f]/.test(value)) throw new Error(`Invalid ${label}`);
}

export function resolveProfile(config, profile, target, variant) {
  if (!targets.includes(target)) throw new Error(`Unknown target: ${target}`);
  if (!Object.hasOwn(config.profiles, profile)) throw new Error(`Unknown profile: ${profile}`);
  const base = config.profiles[profile][target];
  let override = {};
  if (variant) {
    const entry = config.variants[variant];
    if (!entry || entry.profile !== profile) throw new Error(`Invalid variant ${variant} for ${profile}`);
    override = entry[target];
  }
  return { profile, target, variant: variant ?? null, ...base, ...override };
}

export function routeSelection(config, name, target) {
  const route = config.routes[name];
  if (!route) throw new Error(`Missing explicit route for ${name}`);
  return resolveProfile(config, route.profile, target, route.variant);
}

export function validateProfiles(config) {
  object(config, 'configuration', ['version', 'profiles', 'variants', 'routes']);
  if (config.version !== 1) throw new Error('Unsupported profile configuration version');
  object(config.profiles, 'profiles', names);
  object(config.variants, 'variants', Object.keys(config.variants ?? {}));
  object(config.routes, 'routes', Object.keys(config.routes ?? {}));
  for (const name of names) {
    const profile = config.profiles[name];
    object(profile, `profile ${name}`, targets);
    for (const target of targets) {
      const entry = profile[target];
      object(entry, `${name}/${target}`, ['model', 'effort', 'fallbacks']);
      string(entry.model, 'model'); string(entry.effort, 'effort');
      if (!Array.isArray(entry.fallbacks)) throw new Error(`Invalid fallbacks for ${name}/${target}`);
      for (const fallback of entry.fallbacks) {
        object(fallback, 'fallback', ['model', 'effort', 'approved', 'reason']);
        string(fallback.model, 'fallback model'); string(fallback.reason, 'fallback reason');
        if (fallback.approved !== true) throw new Error('Fallback must be explicitly approved for this profile');
        if (fallback.effort !== undefined && fallback.effort !== entry.effort) throw new Error('Fallback must preserve profile effort');
      }
    }
  }
  for (const [name, variant] of Object.entries(config.variants)) {
    object(variant, `variant ${name}`, ['profile', ...targets]);
    if (!Object.hasOwn(config.profiles, variant.profile)) throw new Error(`Unknown profile: ${variant.profile}`);
    for (const target of targets) {
      object(variant[target], `variant ${name}/${target}`, ['effort']);
      string(variant[target].effort, 'variant effort');
      const resolved = resolveProfile(config, variant.profile, target, name);
      if (resolved.fallbacks.some(fallback => fallback.effort !== undefined && fallback.effort !== resolved.effort)) {
        throw new Error('Fallback must preserve variant effort; omit fallback effort to follow the selected variant');
      }
    }
  }
  for (const [name, route] of Object.entries(config.routes)) {
    object(route, `route ${name}`, ['profile', 'variant']);
    for (const target of targets) routeSelection(config, name, target);
  }
  return config;
}

export const loadProfiles = path => validateProfiles(JSON.parse(readFileSync(path, 'utf8')));

export function selectCodexProfile(config, profile, catalog, { variant, allowFallback = false } = {}) {
  const primary = resolveProfile(config, profile, 'codex', variant);
  try {
    requireSelection(catalog, primary.model, primary.effort);
    return { ...primary, fallback: false };
  } catch (error) {
    if (!allowFallback) throw error;
    for (const candidate of primary.fallbacks) {
      if (candidate.approved !== true || (candidate.effort !== undefined && candidate.effort !== primary.effort)) continue;
      try {
        requireSelection(catalog, candidate.model, primary.effort);
        return { ...primary, model: candidate.model, fallback: true, reason: candidate.reason,
          unavailablePrimary: { model: primary.model, effort: primary.effort, reason: error.message } };
      } catch { /* only configured compatible candidates may be tried */ }
    }
    throw new Error(`No compatible configured fallback for ${profile}: ${error.message}`);
  }
}
