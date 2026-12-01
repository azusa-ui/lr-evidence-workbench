import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { itemsToRaw } from '../js/verify.js';
import {
  parseSuggestions, validateSuggestions, callProvider, listModels, buildPrompt, SYSTEM_PROMPT, AI_FIELDS, approxTokens,
} from '../js/ai.js';
import { buildWorkbook } from '../js/export.js';
const require = createRequire(import.meta.url);
const ExcelJS = require('exceljs');

const data = new Uint8Array(readFileSync(new URL('./fixtures/fixture.pdf', import.meta.url)));
const doc = await pdfjs.getDocument({ data, useSystemFonts: true }).promise;
const cache = new Map();
const getRaw = async (n) => {
  if (!cache.has(n)) { const pg = await doc.getPage(n); cache.set(n, itemsToRaw((await pg.getTextContent()).items)); }
  return cache.get(n);
};
const M = '−';
const GOOD = `In April 2020 the decrease represented a ${M}22% (95% CI: ${M}24 to ${M}19) decline nationally relative to the counterfactual`;

test('parseSuggestions accepts fenced JSON and the bare shape', () => {
  const a = parseSuggestions('```json\n{"fields":{"Estimate":{"value":"-22%","quote":"q","page":1}}}\n```');
  assert.equal(a.Estimate.page, '1');
  const b = parseSuggestions('Here you go: {"Estimate":{"value":"5","quote":"q","page":"2"}}');
  assert.equal(b.Estimate.value, '5');
  assert.throws(() => parseSuggestions('no json here'));
});

test('validate: real quote verifies; altered number fails; value outside quote is blocked', async () => {
  const sugg = {
    Estimate: { value: `${M}22%`, quote: GOOD, page: '1' },
    CI_95_lower: { value: `${M}24`, quote: GOOD.replace(`${M}22%`, `${M}32%`), page: '1' },
    P_value: { value: '0.001', quote: GOOD, page: '1' },
    Design: { value: 'Not reported', quote: '', page: '' },
    n_analysed: { value: '500', quote: '', page: '' },
  };
  const out = await validateSuggestions(sugg, { getRaw, numPages: doc.numPages });
  assert.equal(out.Estimate.status, 'verified');
  assert.equal(out.CI_95_lower.status, 'quote_fail');
  assert.equal(out.P_value.status, 'value_not_in_quote');
  assert.equal(out.Design.status, 'not_reported');
  assert.equal(out.n_analysed.status, 'quote_fail');
  assert.equal(out.Sample_size_n.status, 'empty');
});

test('prompt carries only article text and field list', () => {
  const p = buildPrompt([{ n: 1, text: 'Alpha text' }]);
  assert.match(p, /\[\[PAGE 1\]\]/);
  assert.ok(AI_FIELDS.every((f) => p.includes(f.key)));
  assert.match(SYSTEM_PROMPT, /verbatim/);
  assert.equal(approxTokens([{ n: 1, text: 'x'.repeat(400) }]), 100);
});

function mockFetch(reply) {
  const calls = [];
  const f = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => reply, text: async () => '' }; };
  f.calls = calls;
  return f;
}

test('anthropic request shape and headers', async () => {
  const f = mockFetch({ content: [{ type: 'text', text: '{"fields":{}}' }] });
  const t = await callProvider({ provider: 'anthropic', cfg: { model: 'm1', key: 'K-SECRET' }, system: 'S', user: 'U', fetchImpl: f });
  assert.equal(t, '{"fields":{}}');
  const c = f.calls[0];
  assert.equal(c.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(c.init.headers['x-api-key'], 'K-SECRET');
  assert.equal(c.init.headers['anthropic-dangerous-direct-browser-access'], 'true');
  const body = JSON.parse(c.init.body);
  assert.equal(body.system, 'S');
  assert.equal(body.messages[0].content, 'U');
  assert.equal(body.temperature, 0);
});

test('gemini sends the key in a header, never in the URL', async () => {
  const f = mockFetch({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
  const t = await callProvider({ provider: 'gemini', cfg: { model: 'g1', key: 'K-SECRET' }, system: 'S', user: 'U', fetchImpl: f });
  assert.equal(t, 'ok');
  assert.ok(!f.calls[0].url.includes('K-SECRET'));
  assert.equal(f.calls[0].init.headers['x-goog-api-key'], 'K-SECRET');
});

test('ollama local request sets context window and needs no key', async () => {
  const f = mockFetch({ message: { content: 'ok' } });
  const t = await callProvider({ provider: 'ollama', cfg: { model: 'llama', base: 'http://localhost:11434/' }, system: 'S', user: 'U', fetchImpl: f });
  assert.equal(t, 'ok');
  assert.equal(f.calls[0].url, 'http://localhost:11434/api/chat');
  assert.equal(JSON.parse(f.calls[0].init.body).options.num_ctx, 32768);
});

test('cloud call without key or model is refused before any request', async () => {
  const f = mockFetch({});
  await assert.rejects(callProvider({ provider: 'anthropic', cfg: { model: 'm' }, system: 's', user: 'u', fetchImpl: f }), /no_key/);
  await assert.rejects(callProvider({ provider: 'gemini', cfg: { key: 'k' }, system: 's', user: 'u', fetchImpl: f }), /no_model/);
  assert.equal(f.calls.length, 0);
});

test('model lists are normalised', async () => {
  const g = await listModels({ provider: 'gemini', cfg: { key: 'k' }, fetchImpl: mockFetch({ models: [{ name: 'models/a', supportedGenerationMethods: ['generateContent'] }, { name: 'models/b', supportedGenerationMethods: ['embed'] }] }) });
  assert.deepEqual(g, ['a']);
  const o = await listModels({ provider: 'ollama', cfg: {}, fetchImpl: mockFetch({ models: [{ name: 'llama3' }] }) });
  assert.deepEqual(o, ['llama3']);
});

test('export writes Extraction_Check and AI_Log from a run', async () => {
  const state = {
    papers: [{ id: 'p', fields: { Ref_ID: 'R001' }, aiRuns: [{
      id: 'run1', provider: 'ollama', model: 'llama3', date: '2026-12-01T00:00:00Z', pages: '1-3',
      mineAtRun: { Estimate: `${M}22%`, P_value: '0.01', Design: '' },
      suggestions: { Estimate: { value: `${M}22%`, quote: 'q', page: '1', status: 'verified' }, P_value: { value: '0.05', quote: 'q', page: '2', status: 'verified' }, Design: { value: 'ITS', quote: 'q', page: '1', status: 'verified' } },
      decisions: { P_value: { decision: 'kept_mine', resolved: '0.01', reason: 'p.2 Table 2', by: 'human', date: '2026-12-01' } },
    }] }],
    claims: [], searches: [],
  };
  const wb = buildWorkbook(ExcelJS, state);
  const wb2 = new ExcelJS.Workbook();
  await wb2.xlsx.load(await wb.xlsx.writeBuffer());
  assert.ok(wb2.getWorksheet('AI_Log'));
  const ec = wb2.getWorksheet('Extraction_Check');
  const rows = [];
  ec.eachRow((r) => rows.push(r.values.slice(1)));
  const p = rows.find((r) => r[2] === 'P_value');
  assert.equal(p[5], 'NO');
  assert.equal(p[9], 'kept_mine');
  assert.equal(p[10], '0.01');
  assert.ok(rows.some((r) => String(r[0]).includes('1 of 2 cells | 50%')));
});

test('state never contains an API key (keys live in a separate store)', async () => {
  const src = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.ok(!/state\.[a-zA-Z.]*key/i.test(src.replace(/aiCfg/g, '')));
});
