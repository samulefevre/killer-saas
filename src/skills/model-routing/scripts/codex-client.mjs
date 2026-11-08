// Small stdio client for Codex's versioned app-server protocol. No inference on connect/list.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export class CodexClient {
  constructor({ cwd = process.cwd(), command = 'codex', args = [], timeoutMs = 30000 } = {}) {
    this.pending = new Map();
    this.events = [];
    this.nextId = 1;
    this.timeoutMs = timeoutMs;
    this.process = spawn(command, ['app-server', ...args], { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    // Drain stderr, but never echo it: local configuration may contain private endpoints.
    this.process.stderr.resume();
    this.lines = createInterface({ input: this.process.stdout });
    this.lines.on('line', line => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      const pending = this.pending.get(message.id);
      if (pending && !message.method) {
        this.pending.delete(message.id);
        clearTimeout(pending.timer);
        if (message.error) pending.reject(new Error(`Codex RPC: ${message.error.message}`));
        else pending.resolve(message.result);
      } else if (message.method && message.id !== undefined) {
        // Never approve tools or other server requests implicitly.
        this.send({ id: message.id, error: { code: -32601, message: 'Interactive requests unsupported by routing check' } });
      } else if (message.method) this.events.push(message);
    });
    this.process.on('error', error => this.fail(error));
    this.process.on('exit', () => this.fail(new Error('Codex app-server exited')));
    this.process.stdin.on('error', error => this.fail(error));
  }
  send(message) { this.process.stdin.write(JSON.stringify(message) + '\n'); }
  fail(error) {
    for (const { reject, timer } of this.pending.values()) { clearTimeout(timer); reject(error); }
    this.pending.clear();
  }
  request(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Codex RPC timeout: ${method}`));
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ id, method, params });
    });
  }
  async initialize() {
    await this.request('initialize', {
      clientInfo: { name: 'killer_saas_routing', version: '1.0.0' },
      capabilities: { experimentalApi: true },
    });
    this.send({ method: 'initialized', params: {} });
  }
  close() {
    this.fail(new Error('Codex client closed'));
    this.lines.close();
    this.process.stdin.end();
    this.process.kill();
  }
}

export async function listModels(client) {
  const models = [], seen = new Set();
  let cursor = null;
  do {
    const page = await client.request('model/list', { includeHidden: true, cursor });
    if (!Array.isArray(page?.data)) throw new Error('Invalid model catalog');
    models.push(...page.data);
    cursor = page.nextCursor ?? null;
    if (cursor && seen.has(cursor)) throw new Error('Repeated catalog cursor');
    seen.add(cursor);
  } while (cursor);
  return models;
}

export function requireSelection(catalog, model, effort) {
  const entry = catalog.find(item => item.model === model);
  if (!entry) throw new Error(`unavailable model: ${model}`);
  if (!entry.supportedReasoningEfforts?.some(option => option.reasoningEffort === effort)) {
    throw new Error(`unsupported effort: ${model}/${effort}`);
  }
}
