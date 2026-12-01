// Optional AI connection. Bring your own key. The AI only SUGGESTS: every quote it returns is run through the
// strict verifier, and nothing enters the matrix until the human accepts it. No DOM code here (testable in Node).
import { STATUS, normalize, verifyQuote } from './verify.js';

export const PROVIDERS = {
  ollama: { id: 'ollama', label: 'Ollama (local)', cloud: false, defaultBase: 'http://localhost:11434' },
  gemini: { id: 'gemini', label: 'Google Gemini', cloud: true, base: 'https://generativelanguage.googleapis.com' },
  anthropic: { id: 'anthropic', label: 'Anthropic (Claude)', cloud: true, base: 'https://api.anthropic.com', defaultModel: 'claude-sonnet-5-5' },
};

// Fields the AI is asked for. Appraisal judgements are not requested: they stay a human decision.
export const AI_FIELDS = [
  { key: 'Design', numeric: false, hint: 'Study design as the authors describe it' },
  { key: 'Country_setting', numeric: false, hint: 'Country, region and facility level' },
  { key: 'Study_period', numeric: false, hint: 'Data or enrolment period' },
  { key: 'Sample_size_n', numeric: true, hint: 'Number enrolled or analysed, exactly as printed' },
  { key: 'Exposure_measurement', numeric: false, hint: 'Exposure or intervention and how it was measured' },
  { key: 'Outcome_measurement', numeric: false, hint: 'Outcome definition and how it was measured' },
  { key: 'Statistical_analysis', numeric: false, hint: 'Main statistical method' },
  { key: 'Effect_measure', numeric: false, hint: 'One of OR, aOR, RR, HR, IRR, PR, MD, Prevalence, Incidence, Other' },
  { key: 'Estimate', numeric: true, hint: 'Main estimate exactly as printed' },
  { key: 'CI_95_lower', numeric: true, hint: 'Lower 95% confidence limit exactly as printed' },
  { key: 'CI_95_upper', numeric: true, hint: 'Upper 95% confidence limit exactly as printed' },
  { key: 'P_value', numeric: true, hint: 'p value exactly as printed' },
  { key: 'n_analysed', numeric: true, hint: 'Number in the analysis behind the main estimate' },
];
// Fields compared against the human extraction when the AI acts as blinded second reviewer.
export const TIER_A = ['Design', 'Sample_size_n', 'Effect_measure', 'Estimate', 'CI_95_lower', 'CI_95_upper', 'P_value', 'n_analysed'];

export const SYSTEM_PROMPT = [
  'You extract data from one research article for a literature review matrix.',
  'Use only the article text supplied. Do not use outside knowledge.',
  'For every requested field return the value, one verbatim quote that contains it, and the page number from the [[PAGE n]] marker.',
  'The quote must be copied character for character from the article. Do not paraphrase, join sentences or fix typos.',
  'Copy numbers exactly as printed. Never round, convert or compute.',
  'If the article does not report the field, return the value "Not reported" with an empty quote and page.',
  'Return JSON only, in this shape: {"fields":{"<FieldKey>":{"value":"...","quote":"...","page":1}}}',
].join('\n');

export function buildPrompt(pages, fields = AI_FIELDS) {
  const list = fields.map((f) => `- ${f.key}: ${f.hint}`).join('\n');
  const body = pages.map((p) => `[[PAGE ${p.n}]]\n${p.text}`).join('\n\n');
  return `Requested fields:\n${list}\n\nArticle text:\n${body}`;
}

export function approxTokens(pages) {
  return Math.round(pages.reduce((a, p) => a + p.text.length, 0) / 4);
}

export function parseSuggestions(text) {
  let s = String(text || '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('no_json');
  const obj = JSON.parse(s.slice(a, b + 1));
  const f = obj.fields && typeof obj.fields === 'object' ? obj.fields : obj;
  const out = {};
  for (const k of Object.keys(f)) {
    const v = f[k];
    if (!v || typeof v !== 'object') continue;
    out[k] = { value: String(v.value ?? '').trim(), quote: String(v.quote ?? '').trim(), page: String(v.page ?? '').trim() };
  }
  return out;
}

const valueIn = (value, quote) => normalize(quote).includes(normalize(value));

// Statuses: verified | not_reported | quote_fail | quote_manual | value_not_in_quote | empty
export async function validateSuggestions(sugg, { getRaw, numPages, fields = AI_FIELDS }) {
  const out = {};
  for (const f of fields) {
    const s = sugg[f.key];
    if (!s || !s.value) { out[f.key] = { value: '', quote: '', page: '', status: 'empty' }; continue; }
    if (/^not reported$/i.test(s.value)) { out[f.key] = { ...s, status: 'not_reported' }; continue; }
    if (!s.quote || !s.page) { out[f.key] = { ...s, status: 'quote_fail', code: 'no_quote' }; continue; }
    const res = await verifyQuote({ quote: s.quote, page: s.page, getRaw, numPages });
    let status = res.status === STATUS.PASS ? 'verified' : res.status === STATUS.FAIL ? 'quote_fail' : 'quote_manual';
    if (status === 'verified' && f.numeric && !valueIn(s.value, s.quote)) status = 'value_not_in_quote';
    out[f.key] = { ...s, status, code: res.code };
  }
  return out;
}

// ----------------------------------------------------------------------------- provider calls
function httpError(r, body) {
  const e = new Error(`HTTP ${r.status}`);
  e.status = r.status;
  e.detail = String(body || '').slice(0, 300);
  return e;
}

export function anthropicHeaders(key) {
  return {
    'content-type': 'application/json',
    'x-api-key': key,
    'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true',
  };
}

export async function callProvider({ provider, cfg, system, user, fetchImpl = fetch, signal }) {
  if (!cfg.model) throw new Error('no_model');
  if (provider === 'ollama') {
    const base = (cfg.base || PROVIDERS.ollama.defaultBase).replace(/\/+$/, '');
    const r = await fetchImpl(`${base}/api/chat`, {
      method: 'POST', signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: cfg.model, stream: false, format: 'json',
        options: { temperature: 0, num_ctx: Number(cfg.numCtx) || 32768 },
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      }),
    });
    if (!r.ok) throw httpError(r, await r.text());
    return (await r.json()).message?.content || '';
  }
  if (provider === 'gemini') {
    if (!cfg.key) throw new Error('no_key');
    const r = await fetchImpl(`${PROVIDERS.gemini.base}/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`, {
      method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      }),
    });
    if (!r.ok) throw httpError(r, await r.text());
    const j = await r.json();
    return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  }
  if (provider === 'anthropic') {
    if (!cfg.key) throw new Error('no_key');
    const r = await fetchImpl(`${PROVIDERS.anthropic.base}/v1/messages`, {
      method: 'POST', signal, headers: anthropicHeaders(cfg.key),
      body: JSON.stringify({ model: cfg.model, max_tokens: 4096, temperature: 0, system, messages: [{ role: 'user', content: user }] }),
    });
    if (!r.ok) throw httpError(r, await r.text());
    const j = await r.json();
    return (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
  }
  throw new Error('unknown_provider');
}

export async function listModels({ provider, cfg, fetchImpl = fetch, signal }) {
  if (provider === 'ollama') {
    const base = (cfg.base || PROVIDERS.ollama.defaultBase).replace(/\/+$/, '');
    const r = await fetchImpl(`${base}/api/tags`, { signal });
    if (!r.ok) throw httpError(r, await r.text());
    return ((await r.json()).models || []).map((m) => m.name);
  }
  if (!cfg.key) throw new Error('no_key');
  if (provider === 'gemini') {
    const r = await fetchImpl(`${PROVIDERS.gemini.base}/v1beta/models?pageSize=200`, { signal, headers: { 'x-goog-api-key': cfg.key } });
    if (!r.ok) throw httpError(r, await r.text());
    return ((await r.json()).models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => String(m.name).replace(/^models\//, ''));
  }
  if (provider === 'anthropic') {
    const r = await fetchImpl(`${PROVIDERS.anthropic.base}/v1/models?limit=100`, { signal, headers: anthropicHeaders(cfg.key) });
    if (!r.ok) throw httpError(r, await r.text());
    return ((await r.json()).data || []).map((m) => m.id);
  }
  throw new Error('unknown_provider');
}

// ----------------------------------------------------------------------------- blinded second review
const same = (a, b) => normalize(a || '') === normalize(b || '');

// Compare the human's entries with an AI run. The AI never saw the human's values (they are not in the prompt).
export function compareWithHuman(fields, run) {
  const rows = [];
  for (const key of TIER_A) {
    const s = run.suggestions[key];
    if (!s || s.status === 'empty') continue;
    const mine = (fields[key] || '').trim();
    rows.push({ key, mine, ai: s.value, status: s.status, page: s.page, quote: s.quote,
      match: mine !== '' && same(mine, s.value), humanBlank: mine === '' });
  }
  return rows;
}
