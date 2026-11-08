#!/usr/bin/env node
import { CodexClient, listModels, requireSelection } from './codex-client.mjs';

const [model, effort, ...extra] = process.argv.slice(2);
if (!model || !effort || extra.length) {
  console.error('usage: node check-model.mjs <exact-model> <effort>');
  process.exitCode = 2;
} else {
  const client = new CodexClient();
  try {
    await client.initialize();
    requireSelection(await listModels(client), model, effort);
    console.log(JSON.stringify({ model, effort, catalog: 'available', inference: 'not tested' }));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally { client.close(); }
}
