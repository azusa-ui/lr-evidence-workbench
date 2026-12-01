import * as pdfjsLib from '../vendor/pdfjs/pdf.min.mjs';
import { STR } from './i18n.js';
import { COLUMNS, GROUPS, CLAIM_COLUMNS, SEARCH_COLUMNS, VERDICTS } from './columns.js';
import { loadState, saveState, emptyState } from './store.js';
import { verifyQuote, itemsToRaw, claimNumberCheck, STATUS } from './verify.js';
import { buildWorkbook, matrixCsv, blankProperties } from './export.js';
import { PROVIDERS, AI_FIELDS, TIER_A, SYSTEM_PROMPT, buildPrompt, approxTokens, parseSuggestions, validateSuggestions, callProvider, listModels } from './ai.js';
import { loadAiConfig, saveAiConfig, getKey, setKey, forgetAllKeys } from './aiconfig.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
const APP_VERSION = '0.2.0';

let state = emptyState();
const runtime = new Map(); // paperId -> { doc, numPages, raw: Map }
const view = { paperId: null, page: 1, scale: 1.3, token: 0, fit: true };
let lastSel = { text: '', page: 0, paperId: null };
let activeTab = 'papers';
let fieldRefs = {};
let aiCfg = loadAiConfig();
let aiModels = [];

const $ = (id) => document.getElementById(id);
const t = (k, vars = {}) => {
  const v = (STR[state.lang] || STR.en)[k] ?? STR.en[k] ?? k;
  return typeof v === 'string' ? v.replace(/\{(\w+)\}/g, (_, n) => vars[n] ?? '') : v;
};
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined) el.append(kid);
  return el;
}

let saveTimer = null;
function touch() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await saveState(state);
    toast(t('saved'), 800);
  }, 400);
}
function toast(msg, ms = 2500) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), ms);
}

// ---------------------------------------------------------------- records
function nextRef() {
  const nums = state.papers.map((p) => Number(String(p.fields.Ref_ID || '').replace(/\D/g, '')) || 0);
  return 'R' + String(Math.max(0, ...nums) + 1).padStart(3, '0');
}
function newPaper(pdfName = '') {
  const p = { id: uid(), pdfName, fields: { Ref_ID: nextRef() } };
  if (pdfName) p.fields.Title = pdfName.replace(/\.pdf$/i, '');
  state.papers.push(p);
  return p;
}
const paperById = (id) => state.papers.find((p) => p.id === id);
const selectedPaper = () => paperById(state.selectedPaperId);

function nextTrace() {
  const nums = state.claims.map((c) => Number(String(c.fields.Trace_ID || '').replace(/\D/g, '')) || 0);
  return 'T-' + String(Math.max(0, ...nums) + 1).padStart(3, '0');
}

// ---------------------------------------------------------------- PDF reader
async function attachPdf(file, paper) {
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
  runtime.set(paper.id, { doc, numPages: doc.numPages, raw: new Map() });
  paper.pdfName = file.name;
  state.selectedPaperId = paper.id;
  touch();
  await showPaperPdf(paper.id, 1);
}

async function openFiles(files, targetPaper = null) {
  for (const f of files) {
    if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') continue;
    let paper = targetPaper || state.papers.find((p) => p.pdfName === f.name && !runtime.has(p.id)) || newPaper(f.name);
    try {
      await attachPdf(f, paper);
    } catch (e) {
      toast('Could not open ' + f.name + ': ' + (e && e.message ? e.message : e), 5000);
    }
  }
  renderPapers();
}

async function showPaperPdf(paperId, page = 1) {
  if (view.paperId !== paperId) view.fit = true;
  view.paperId = paperId;
  view.page = page;
  await renderPage();
}

async function renderPage() {
  const r = runtime.get(view.paperId);
  const empty = $('emptyReader');
  const stage = $('stage');
  if (!r) {
    empty.hidden = false;
    stage.hidden = true;
    $('pageNum').value = '';
    $('pageTotal').textContent = '';
    return;
  }
  empty.hidden = true;
  stage.hidden = false;
  const token = ++view.token;
  view.page = Math.min(Math.max(1, view.page), r.numPages);
  const page = await r.doc.getPage(view.page);
  if (view.fit) {
    const w = page.getViewport({ scale: 1 }).width;
    const avail = document.querySelector('.viewport').clientWidth - 28;
    if (avail > 100) view.scale = Math.min(2.5, Math.max(0.6, avail / w));
    view.fit = false;
  }
  const viewport = page.getViewport({ scale: view.scale });
  const canvas = $('canvas');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);
  canvas.style.width = viewport.width + 'px';
  canvas.style.height = viewport.height + 'px';
  stage.style.width = viewport.width + 'px';
  stage.style.height = viewport.height + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewport.width, viewport.height);
  $('pageNum').value = view.page;
  $('pageTotal').textContent = `${t('of')} ${r.numPages}`;
  const p = paperById(view.paperId);
  $('pdfName').textContent = p ? p.pdfName : '';
  const task = page.render({ canvasContext: ctx, viewport });
  try { await task.promise; } catch (_) { return; }
  if (token !== view.token) return;
  const layer = $('textLayer');
  layer.replaceChildren();
  layer.style.width = viewport.width + 'px';
  layer.style.height = viewport.height + 'px';
  layer.style.setProperty('--scale-factor', viewport.scale);
  layer.style.setProperty('--total-scale-factor', viewport.scale);
  const tl = new pdfjsLib.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport });
  await tl.render();
}

function getRawFor(paperId) {
  const r = runtime.get(paperId);
  return async (n) => {
    if (!r.raw.has(n)) {
      const pg = await r.doc.getPage(n);
      const tc = await pg.getTextContent();
      r.raw.set(n, itemsToRaw(tc.items));
    }
    return r.raw.get(n);
  };
}

document.addEventListener('selectionchange', () => {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.anchorNode) return;
  const layer = $('textLayer');
  const node = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
  if (!layer.contains(node)) return;
  const text = sel.toString().replace(/\s+/g, ' ').trim();
  if (text) lastSel = { text, page: view.page, paperId: view.paperId };
});

// ---------------------------------------------------------------- verification UI
function resultBox(res) {
  const cls = res.status === STATUS.PASS ? 'pass' : res.status === STATUS.FAIL ? 'fail' : 'manual';
  const label = res.status === STATUS.PASS ? t('resultPass') : res.status === STATUS.FAIL ? t('resultFail') : t('resultManual');
  const pages = (res.matchedPages || []).join(', ');
  const box = h('div', { class: 'result ' + cls },
    h('strong', { text: label }),
    h('span', { text: ' ' + t('code_' + res.code, { p: res.page, pages }) }));
  if (res.status === STATUS.PASS) box.append(h('div', { class: 'small', text: t('judgeNote') }));
  for (const c of res.candidates || []) {
    box.append(
      h('div', { class: 'cand' },
        h('div', { class: 'small', text: `${t('closest')}: ${(c.score * 100).toFixed(1)}%` }),
        h('blockquote', { text: c.text }),
        h('div', { class: 'small ' + (c.numbersMatch ? '' : 'warn'), text: c.numbersMatch ? t('numbersMatch') : `${t('numbersDiffer')}: ${[...c.numberDiff.onlyInQuote].join(', ') || '-'} | ${[...c.numberDiff.onlyInSource].join(', ') || '-'}` }),
        c.negationsMatch ? null : h('div', { class: 'small warn', text: t('negationsDiffer' ) })));
  }
  return box;
}

async function runVerify(paperId, quote, page, hostEl, onStatus) {
  if (!runtime.has(paperId)) {
    toast(t('openPdfFirst'));
    return;
  }
  if (!String(page).trim()) {
    toast(t('needPage'));
    return;
  }
  hostEl.replaceChildren(h('div', { class: 'small', text: t('verifying') }));
  const res = await verifyQuote({ quote, page: String(page).trim(), getRaw: getRawFor(paperId), numPages: runtime.get(paperId).numPages });
  hostEl.replaceChildren(resultBox(res));
  onStatus(res.status);
  touch();
}


// ---------------------------------------------------------------- AI (optional; suggestions only)
function activeAi() {
  const provider = aiCfg.provider;
  if (!provider || provider === 'none' || !PROVIDERS[provider]) return null;
  const model = (aiCfg.models[provider] || '').trim();
  const key = getKey(provider);
  if (!model) return null;
  if (PROVIDERS[provider].cloud && !key) return null;
  return { provider, cfg: { model, key, base: aiCfg.ollamaBase, numCtx: aiCfg.numCtx } };
}

const scrub = (msg, key) => (key ? String(msg).split(key).join('***') : String(msg));

function setField(paper, key, value) {
  paper.fields[key] = value;
  if (fieldRefs[key]) fieldRefs[key].value = value;
}

function decide(paper, run, key, decision, resolvedValue, reason) {
  const cur = (paper.fields[key] || '').trim();
  if ((decision === 'accepted' || decision === 'ai_used') && cur !== '' && cur !== resolvedValue && !confirm(`${key}: ${cur}  >  ${resolvedValue}`)) return false;
  run.decisions = run.decisions || {};
  run.decisions[key] = { decision, resolved: resolvedValue, reason: reason || '', by: 'human', date: new Date().toISOString().slice(0, 10) };
  if (decision === 'ai_used' || decision === 'accepted') {
    setField(paper, key, resolvedValue);
    if (!(paper.fields.Extractor || '').trim()) setField(paper, 'Extractor', `AI-assisted (${run.model})`);
  }
  touch();
  return true;
}

function renderAiResults(host, paper, run) {
  host.replaceChildren();
  const rows = TIER_A.concat(AI_FIELDS.map((f) => f.key).filter((k) => !TIER_A.includes(k)));
  const table = h('table', { class: 'aitable' });
  table.append(h('thead', {}, h('tr', {}, [t('aiHeadField'), t('aiHeadMine'), t('aiHeadAi'), t('aiHeadCheck'), ''].map((x) => h('th', { text: x })))));
  const tb = h('tbody');
  let agree = 0; let compared = 0;
  for (const key of rows) {
    const s = run.suggestions[key];
    if (!s || s.status === 'empty') continue;
    const inTier = TIER_A.includes(key);
    const mine = (run.mineAtRun[key] ?? (paper.fields[key] || '')).trim();
    const dec = (run.decisions || {})[key];
    const isAgree = mine !== '' && normalizeLite(mine) === normalizeLite(s.value);
    if (inTier && mine !== '') { compared += 1; if (isAgree) agree += 1; }
    const ok = s.status === 'verified' || s.status === 'not_reported';
    const canTake = ok || s.status === 'quote_manual';
    const act = h('td', { class: 'aiact' });
    if (dec) {
      act.append(h('span', { class: 'badge ok', text: `${dec.decision.replace('_', ' ')}` }));
    } else if (isAgree) {
      act.append(h('span', { class: 'badge ok', text: t('aiAgree') }));
    } else {
      const reason = h('input', { type: 'text', placeholder: t('aiReason') });
      const take = (label, decision, value) => h('button', { type: 'button', class: 'mini', text: label, disabled: decision !== 'kept_mine' && decision !== 'rejected' && !canTake ? true : undefined,
        onclick: () => {
          if (decision !== 'kept_mine' && decision !== 'rejected' && s.status === 'quote_manual' && !confirm(t('aiSt_quote_manual'))) return;
          decide(paper, run, key, decision, value, reason.value);
          renderAiResults(host, paper, run);
        } });
      if (mine === '') act.append(take(t('aiAccept'), 'accepted', s.value), take(t('aiReject'), 'rejected', ''));
      else act.append(take(t('aiUseAi'), 'ai_used', s.value), take(t('aiKeepMine'), 'kept_mine', mine), reason);
      if (s.page && runtime.has(paper.id)) act.append(h('button', { type: 'button', class: 'mini', text: `${t('aiGoPage')} ${s.page}`, onclick: () => showPaperPdf(paper.id, Number(s.page) || 1) }));
    }
    tb.append(h('tr', {},
      h('td', { text: key }),
      h('td', { text: mine }),
      h('td', {}, h('div', { text: s.value }), s.quote ? h('div', { class: 'small muted quote', text: `"${s.quote}" p.${s.page}` }) : null),
      h('td', {}, h('span', { class: 'badge ' + (ok ? 'ok' : 'warnb'), text: t('aiSt_' + s.status) })),
      act));
  }
  table.append(tb);
  host.append(
    h('div', { class: 'small', text: `${PROVIDERS[run.provider]?.label || run.provider}, ${run.model}, ${run.pages} | ${agree}/${compared} ${t('aiAgree').toLowerCase()}` }),
    table,
    h('p', { class: 'small muted', text: t('aiCaveat') }),
    h('p', { class: 'small muted', text: t('aiLogNote') }));
}
const normalizeLite = (x) => String(x).replace(/[−‒–—]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();

function renderAiPanel(paper) {
  const det = h('details', { class: 'grp ai', open: paper.aiRuns && paper.aiRuns.length ? true : undefined });
  det.append(h('summary', { style: 'border-left:6px solid #6941c6', text: t('aiRunBtn') }));
  const body = h('div', { class: 'aibody' });
  const out = h('div');
  const from = h('input', { type: 'number', min: '1', placeholder: t('aiFrom') });
  const to = h('input', { type: 'number', min: '1', placeholder: t('aiTo') });
  const run = h('button', { type: 'button', class: 'mini primary', text: t('aiRunBtn'), onclick: async () => {
    const ai = activeAi();
    if (!ai) return toast(t('aiNeedSetup'), 4000);
    const rt = runtime.get(paper.id);
    if (!rt) return toast(t('openPdfFirst'));
    const a = Math.max(1, Number(from.value) || 1);
    const b = Math.min(rt.numPages, Number(to.value) || rt.numPages);
    const getRaw = getRawFor(paper.id);
    const pages = [];
    for (let n = a; n <= b; n++) pages.push({ n, text: await getRaw(n) });
    const tokens = approxTokens(pages);
    if (tokens > 150000) return toast(t('aiTooLong', { tokens }), 5000);
    const info = { tokens, provider: PROVIDERS[ai.provider].label, model: ai.cfg.model };
    if (!confirm(t(PROVIDERS[ai.provider].cloud ? 'aiConfirm' : 'aiConfirmLocal', info))) return;
    run.disabled = true;
    out.replaceChildren(h('div', { class: 'small', text: t('aiRunning') }));
    try {
      // Blinding: only the PDF text and the field list are sent. The human's entries are never in the prompt.
      const reply = await callProvider({ provider: ai.provider, cfg: ai.cfg, system: SYSTEM_PROMPT, user: buildPrompt(pages) });
      let sugg;
      try { sugg = parseSuggestions(reply); } catch (_) { out.replaceChildren(h('div', { class: 'result fail', text: t('aiBadJson') })); return; }
      const checked = await validateSuggestions(sugg, { getRaw, numPages: rt.numPages });
      const rec = { id: uid(), provider: ai.provider, model: ai.cfg.model, date: new Date().toISOString(), pages: `${a}-${b}`, suggestions: checked,
        mineAtRun: Object.fromEntries(TIER_A.map((k) => [k, (paper.fields[k] || '').trim()])), decisions: {} };
      (paper.aiRuns = paper.aiRuns || []).push(rec);
      touch();
      renderAiResults(out, paper, rec);
    } catch (e) {
      out.replaceChildren(h('div', { class: 'result fail', text: scrub(`${t('aiFailed')}: ${e.status ? 'HTTP ' + e.status : e.message} ${e.detail || ''}`, ai.cfg.key) }));
    } finally { run.disabled = false; }
  } });
  body.append(h('p', { class: 'small muted', text: t('aiBlindNote') }), h('div', { class: 'row' }, h('span', { class: 'small', text: t('aiPages') }), from, to, run), out);
  if (paper.aiRuns && paper.aiRuns.length) renderAiResults(out, paper, paper.aiRuns[paper.aiRuns.length - 1]);
  det.append(body);
  return det;
}

function renderAiSettings(host) {
  const prov = aiCfg.provider;
  const sel = h('select', { onchange: (e) => { aiCfg.provider = e.target.value; aiModels = []; saveAiConfig(aiCfg); renderSettings(); renderEditor(); } },
    h('option', { value: 'none', text: t('aiNone') }),
    Object.values(PROVIDERS).map((p) => h('option', { value: p.id, text: p.label })));
  sel.value = prov;
  host.append(h('h3', { text: t('aiTitle') }), h('p', { class: 'small muted', text: t('aiIntro') }),
    h('label', { class: 'fld' }, h('span', { class: 'lbl', text: t('aiProvider') }), sel));
  if (prov === 'none' || !PROVIDERS[prov]) return;
  const cloud = PROVIDERS[prov].cloud;
  if (cloud) {
    const key = h('input', { type: 'password', autocomplete: 'off', value: getKey(prov), oninput: (e) => setKey(prov, e.target.value.trim(), aiCfg.remember) });
    const rem = h('input', { type: 'checkbox', onchange: (e) => { aiCfg.remember = e.target.checked; saveAiConfig(aiCfg); setKey(prov, key.value.trim(), aiCfg.remember); } });
    rem.checked = !!aiCfg.remember;
    host.append(h('label', { class: 'fld' }, h('span', { class: 'lbl', text: t('aiKey') }), key),
      h('label', { class: 'small' }, rem, ' ' + t('aiRemember')),
      h('button', { type: 'button', class: 'mini', text: t('aiForget'), onclick: () => { forgetAllKeys(); renderSettings(); } }),
      h('p', { class: 'small muted', text: t('aiCloudNote') }));
  } else {
    const base = h('input', { type: 'text', value: aiCfg.ollamaBase, onchange: (e) => { aiCfg.ollamaBase = e.target.value.trim(); saveAiConfig(aiCfg); } });
    const ctx = h('input', { type: 'number', min: '2048', value: String(aiCfg.numCtx), onchange: (e) => { aiCfg.numCtx = Number(e.target.value) || 32768; saveAiConfig(aiCfg); } });
    host.append(h('label', { class: 'fld' }, h('span', { class: 'lbl', text: t('aiBase' ) }), base),
      h('label', { class: 'fld' }, h('span', { class: 'lbl', text: t('aiCtx') }), ctx),
      h('p', { class: 'small muted', text: t('aiOllamaNote') }));
  }
  const model = h('input', { type: 'text', list: 'aiModelList', value: aiCfg.models[prov] || '', onchange: (e) => { aiCfg.models[prov] = e.target.value.trim(); saveAiConfig(aiCfg); renderEditor(); } });
  const dl = h('datalist', { id: 'aiModelList' }, aiModels.map((m) => h('option', { value: m })));
  host.append(h('label', { class: 'fld' }, h('span', { class: 'lbl', text: t('aiModel') }), model, dl),
    h('button', { type: 'button', class: 'mini', text: t('aiRefresh'), onclick: async () => {
      try {
        aiModels = await listModels({ provider: prov, cfg: { key: getKey(prov), base: aiCfg.ollamaBase } });
        dl.replaceChildren(...aiModels.map((m) => h('option', { value: m })));
        toast(`${t('aiModelsLoaded')}: ${aiModels.length}`);
      } catch (e) { toast(scrub(`${t('aiFailed')}: ${e.status ? 'HTTP ' + e.status : e.message}`, getKey(prov)), 5000); }
    } }));
}

// ---------------------------------------------------------------- Papers tab
function fieldInput(c, paper) {
  const lang = state.lang;
  const val = paper.fields[c.key] ?? '';
  let input;
  const onInput = () => {
    paper.fields[c.key] = input.value;
    if (c.key === 'Quote_for_check' || c.key === 'Quote_page') resetStrict(paper);
    touch();
    if (c.key === 'Ref_ID' || c.key === 'Author_Year') renderPaperList();
  };
  if (c.type === 'select') {
    input = h('select', { onchange: onInput }, h('option', { value: '', text: '' }), c.options.map((o) => h('option', { value: o, text: o })));
    input.value = val;
    if (c.key === 'Strict_match') input.disabled = true;
  } else if (c.type === 'area') {
    input = h('textarea', { rows: 3, oninput: onInput });
    input.value = val;
  } else {
    input = h('input', { type: 'text', oninput: onInput });
    input.value = val;
  }
  fieldRefs[c.key] = input;
  return input;
}

function resetStrict(paper) {
  if (paper.fields.Strict_match) {
    paper.fields.Strict_match = '';
    if (fieldRefs.Strict_match) fieldRefs.Strict_match.value = '';
    const box = $('verifyHost');
    if (box) box.replaceChildren();
  }
}

function captureButton(c, paper) {
  return h('button', {
    type: 'button', class: 'mini', text: t('useSelection'),
    onclick: () => {
      if (!lastSel.text) return toast(t('noSelection'));
      if (lastSel.paperId !== paper.id) return toast(t('wrongPaper'));
      paper.fields[c.key] = lastSel.text;
      fieldRefs[c.key].value = lastSel.text;
      if (c.key === 'Quote_for_check') {
        paper.fields.Quote_page = String(lastSel.page);
        fieldRefs.Quote_page.value = String(lastSel.page);
        resetStrict(paper);
      }
      if (c.key === 'Key_result_verbatim') {
        paper.fields.Result_page = String(lastSel.page);
        fieldRefs.Result_page.value = String(lastSel.page);
      }
      touch();
    },
  });
}

function renderEditor() {
  const host = $('editor');
  fieldRefs = {};
  host.replaceChildren();
  const paper = selectedPaper();
  if (!paper) {
    host.append(h('p', { class: 'muted', text: t('selectPaper') }));
    return;
  }
  const lang = state.lang;
  const open = runtime.has(paper.id);
  host.append(h('div', { class: 'editor-bar' },
    h('span', { class: 'badge ' + (open ? 'ok' : 'warnb'), text: open ? t('pdfLinked') : t('pdfMissing') }),
    paper.pdfName ? h('span', { class: 'small', text: paper.pdfName }) : null,
    h('label', { class: 'btn mini' }, 'PDF', h('input', { type: 'file', accept: 'application/pdf', hidden: true, onchange: async (e) => { const f = e.target.files[0]; if (f) await openFiles([f], paper); e.target.value = ''; } })),
    h('button', { type: 'button', class: 'mini danger', text: t('deletePaper'), onclick: () => {
      if (!confirm(t('confirmDelete'))) return;
      runtime.delete(paper.id);
      state.papers = state.papers.filter((p) => p.id !== paper.id);
      state.selectedPaperId = state.papers.length ? state.papers[0].id : null;
      if (view.paperId === paper.id) { view.paperId = null; renderPage(); }
      touch(); renderPapers();
    } })));
  host.append(h('p', { class: 'small muted', text: t('emptyHint') }));
  host.append(renderAiPanel(paper));
  for (const g of GROUPS) {
    const cols = COLUMNS.filter((c) => c.group === g.id);
    const det = h('details', { class: 'grp', open: g.id === 'ID' || g.id === 'VERIFICATION' ? true : undefined });
    det.append(h('summary', { style: `border-left:6px solid ${g.color}`, text: g[lang] || g.en }));
    const grid = h('div', { class: 'grid' });
    for (const c of cols) {
      const label = h('label', { class: 'fld' + (c.type === 'area' ? ' wide' : '') },
        h('span', { class: 'lbl', text: c[lang].label }),
        fieldInput(c, paper),
        c[lang].hint ? h('span', { class: 'small muted', text: c[lang].hint }) : null);
      if (c.capture) label.append(captureButton(c, paper));
      if (c.key === 'Quote_for_check') {
        label.append(h('button', { type: 'button', class: 'mini primary', text: t('verify'), onclick: () => {
          runVerify(paper.id, paper.fields.Quote_for_check || '', paper.fields.Quote_page || '', $('verifyHost'), (s) => {
            paper.fields.Strict_match = s;
            fieldRefs.Strict_match.value = s;
          });
        } }));
        label.append(h('div', { id: 'verifyHost' }));
      }
      grid.append(label);
    }
    det.append(grid);
    host.append(det);
  }
}

function renderPaperList() {
  const host = $('paperList');
  host.replaceChildren();
  if (!state.papers.length) host.append(h('p', { class: 'muted', text: t('noPapers') }));
  for (const p of state.papers) {
    host.append(h('button', {
      type: 'button',
      class: 'paper' + (p.id === state.selectedPaperId ? ' sel' : ''),
      onclick: async () => {
        state.selectedPaperId = p.id;
        touch();
        if (runtime.has(p.id)) await showPaperPdf(p.id, view.paperId === p.id ? view.page : 1);
        renderPapers();
      },
    },
      h('strong', { text: p.fields.Ref_ID || '' }),
      h('span', { text: ' ' + (p.fields.Author_Year || p.fields.Title || p.pdfName || '') }),
      h('span', { class: 'dot ' + (runtime.has(p.id) ? 'ok' : 'off'), title: runtime.has(p.id) ? t('pdfLinked') : t('pdfMissing') })));
  }
}

function renderPapers() {
  renderPaperList();
  renderEditor();
}

// ---------------------------------------------------------------- Claims tab
function renderClaims() {
  const host = $('claimsHost');
  host.replaceChildren();
  host.append(h('p', { class: 'small muted', text: t('claimAdvice') }));
  for (const cl of state.claims) host.append(claimCard(cl));
}

function claimCard(cl) {
  const lang = state.lang;
  const f = cl.fields;
  const refs = {};
  const verifyHost = h('div');
  const adv = h('div', { class: 'small warn' });
  const upd = () => {
    const chk = claimNumberCheck(f.Claim_as_written || '', f.Verbatim_sentence || '');
    adv.textContent = f.Claim_as_written && f.Verbatim_sentence && chk.missingInQuote.length ? `${t('claimNumbers')}: ${chk.missingInQuote.join(', ')}` : '';
    const needs = f.Claim_support_verdict === 'VERIFIED' && f.Strict_match !== STATUS.PASS && f.Strict_match !== STATUS.MANUAL;
    warnV.textContent = needs ? 'VERIFIED needs a Pass, or a Manual check you completed by eye.' : '';
  };
  const warnV = h('div', { class: 'small warn' });
  const bind = (k, kind = 'text', opts) => {
    let el;
    const on = () => {
      f[k] = el.value;
      if (k === 'Verbatim_sentence' || k === 'PDF_page' || k === 'Ref_ID') { f.Strict_match = ''; refs.Strict_match.value = ''; verifyHost.replaceChildren(); }
      touch(); upd();
    };
    if (kind === 'area') { el = h('textarea', { rows: 3, oninput: on }); }
    else if (kind === 'select') { el = h('select', { onchange: on }, h('option', { value: '', text: '' }), opts.map((o) => h('option', { value: o, text: o }))); }
    else el = h('input', { type: 'text', oninput: on });
    el.value = f[k] ?? '';
    refs[k] = el;
    return el;
  };
  const strict = bind('Strict_match', 'select', ['Pass', 'Fail', 'Manual check (extraction/OCR)']);
  strict.disabled = true;
  const paperSel = h('select', { onchange: (e) => {
    const p = paperById(e.target.value);
    f.Ref_ID = p ? p.fields.Ref_ID || '' : '';
    f.Author_Year = p ? p.fields.Author_Year || '' : '';
    f.DOI_or_Link = p ? p.fields.DOI_or_Link || '' : '';
    f.Strict_match = ''; strict.value = '';
    f._paperId = p ? p.id : '';
    touch();
  } }, h('option', { value: '', text: '' }), state.papers.map((p) => h('option', { value: p.id, text: `${p.fields.Ref_ID || ''} ${p.fields.Author_Year || p.pdfName || ''}` })));
  paperSel.value = f._paperId || '';
  const field = (k, label, el, wide) => h('label', { class: 'fld' + (wide ? ' wide' : '') }, h('span', { class: 'lbl', text: label }), el);
  const card = h('div', { class: 'card' },
    h('div', { class: 'editor-bar' }, h('strong', { text: f.Trace_ID }),
      h('button', { type: 'button', class: 'mini danger', text: t('deleteRow'), onclick: () => { state.claims = state.claims.filter((c) => c !== cl); touch(); renderClaims(); } })),
    h('div', { class: 'grid' },
      field('Ch2_section', 'Ch2_section', bind('Ch2_section')),
      field('paper', t('linkPaper'), paperSel),
      field('Claim_as_written', 'Claim_as_written', bind('Claim_as_written', 'area'), true),
      field('PDF_page', 'PDF_page', bind('PDF_page')),
      field('Verbatim_sentence', 'Verbatim_sentence', bind('Verbatim_sentence', 'area'), true)),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'mini', text: t('useSelection'), onclick: () => {
        if (!lastSel.text) return toast(t('noSelection'));
        const p = paperById(lastSel.paperId);
        f.Verbatim_sentence = lastSel.text; refs.Verbatim_sentence.value = lastSel.text;
        f.PDF_page = String(lastSel.page); refs.PDF_page.value = f.PDF_page;
        if (p && !f._paperId) { paperSel.value = p.id; paperSel.dispatchEvent(new Event('change')); }
        f.Strict_match = ''; strict.value = ''; verifyHost.replaceChildren();
        touch(); upd();
      } }),
      h('button', { type: 'button', class: 'mini', text: t('pullQuote'), onclick: () => {
        const p = paperById(f._paperId);
        if (!p) return toast(t('selectPaper'));
        f.Verbatim_sentence = p.fields.Quote_for_check || ''; refs.Verbatim_sentence.value = f.Verbatim_sentence;
        f.PDF_page = p.fields.Quote_page || ''; refs.PDF_page.value = f.PDF_page;
        f.Strict_match = ''; strict.value = ''; verifyHost.replaceChildren();
        touch(); upd();
      } }),
      h('button', { type: 'button', class: 'mini primary', text: t('verify'), onclick: () => {
        if (!f._paperId) return toast(t('selectPaper'));
        runVerify(f._paperId, f.Verbatim_sentence || '', f.PDF_page || '', verifyHost, (s) => { f.Strict_match = s; strict.value = s; upd(); });
      } })),
    adv, verifyHost,
    h('div', { class: 'grid' },
      field('Strict_match', 'Strict_match', strict),
      field('Claim_support_verdict', 'Claim_support_verdict', bind('Claim_support_verdict', 'select', VERDICTS)),
      field('Verified_by', 'Verified_by', bind('Verified_by')),
      field('Verified_date', 'Verified_date', h('div', { class: 'row' }, bind('Verified_date'), h('button', { type: 'button', class: 'mini', text: t('today'), onclick: () => { const d = new Date().toISOString().slice(0, 10); f.Verified_date = d; refs.Verified_date.value = d; touch(); } })))),
    warnV);
  upd();
  return card;
}

// ---------------------------------------------------------------- Search tab
function renderSearch() {
  const host = $('searchHost');
  host.replaceChildren();
  for (const s of state.searches) {
    const grid = h('div', { class: 'grid' });
    for (const k of SEARCH_COLUMNS) {
      const area = k === 'Full_search_string' || k === 'Notes';
      const el = area ? h('textarea', { rows: 2 }) : h('input', { type: 'text' });
      el.value = s.fields[k] ?? '';
      el.addEventListener('input', () => { s.fields[k] = el.value; touch(); });
      grid.append(h('label', { class: 'fld' + (area ? ' wide' : '') }, h('span', { class: 'lbl', text: k }), el));
    }
    host.append(h('div', { class: 'card' },
      h('div', { class: 'editor-bar' }, h('button', { type: 'button', class: 'mini danger', text: t('deleteRow'), onclick: () => { state.searches = state.searches.filter((x) => x !== s); touch(); renderSearch(); } })),
      grid));
  }
}

// ---------------------------------------------------------------- Settings tab
function renderSettings() {
  const host = $('settingsHost');
  host.replaceChildren();
  const langSel = h('select', { onchange: (e) => { state.lang = e.target.value; touch(); renderAll(); } },
    h('option', { value: 'en', text: 'English' }), h('option', { value: 'ms', text: 'Bahasa Melayu' }));
  langSel.value = state.lang;
  const aiHost = h('div');
  renderAiSettings(aiHost);
  host.append(
    h('h3', { text: t('language') }), langSel,
    aiHost,
    h('h3', { text: t('rulesTitle') }),
    h('ul', {}, t('rules').map((r) => h('li', { text: r }))),
    h('h3', { text: t('privacyTitle') }),
    h('p', { text: t('privacy') }),
    h('h3', { text: t('dataTitle') }),
    h('button', { type: 'button', class: 'danger', text: t('clearAll'), onclick: async () => {
      if (!confirm(t('confirmClear'))) return;
      state = emptyState(); runtime.clear(); view.paperId = null;
      await saveState(state); renderAll(); renderPage();
    } }),
    h('p', { class: 'small muted', text: `${t('version')} ${APP_VERSION}` }));
}

// ---------------------------------------------------------------- shell
function applyChrome() {
  document.documentElement.lang = state.lang;
  document.title = t('appTitle');
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  $('addClaimBtn').textContent = t('addClaim');
  $('addSearchBtn').textContent = t('addRow');
  $('addPaperBtn').textContent = t('addPaper');
  $('emptyReader').textContent = t('noPdf');
}

function renderAll() {
  applyChrome();
  renderPapers();
  renderClaims();
  renderSearch();
  renderSettings();
  showTab(activeTab);
}

function showTab(name) {
  activeTab = name;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.pane').forEach((p) => { p.hidden = p.id !== 'pane-' + name; });
}

function download(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const stamp = () => new Date().toISOString().slice(0, 10).replace(/-/g, '');

async function init() {
  state = await loadState();
  // Papers that had a PDF in an earlier session need it re-attached.
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  $('openPdf').addEventListener('change', async (e) => { await openFiles([...e.target.files]); e.target.value = ''; });
  $('addPaperBtn').addEventListener('click', () => { const p = newPaper(); state.selectedPaperId = p.id; touch(); renderPapers(); });
  $('addClaimBtn').addEventListener('click', () => { state.claims.push({ id: uid(), fields: { Trace_ID: nextTrace() } }); touch(); renderClaims(); });
  $('addSearchBtn').addEventListener('click', () => { state.searches.push({ id: uid(), fields: { Date: new Date().toISOString().slice(0, 10) } }); touch(); renderSearch(); });
  $('prev').addEventListener('click', () => { view.page -= 1; renderPage(); });
  $('next').addEventListener('click', () => { view.page += 1; renderPage(); });
  $('pageNum').addEventListener('change', (e) => { view.page = Number(e.target.value) || 1; renderPage(); });
  $('zoomIn').addEventListener('click', () => { view.fit = false; view.scale = Math.min(3, view.scale + 0.2); renderPage(); });
  $('zoomOut').addEventListener('click', () => { view.fit = false; view.scale = Math.max(0.6, view.scale - 0.2); renderPage(); });
  $('exportXlsx').addEventListener('click', async () => {
    const wb = buildWorkbook(globalThis.ExcelJS, state);
    const out = await blankProperties(globalThis.JSZip, await wb.xlsx.writeBuffer());
    download(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `LR_Evidence_Workbook_${stamp()}.xlsx`);
    toast(t('exportDone'));
  });
  $('exportCsv').addEventListener('click', () => { download(new Blob([matrixCsv(state)], { type: 'text/csv;charset=utf-8' }), `LR_Matrix_${stamp()}.csv`); toast(t('exportDone')); });
  $('backup').addEventListener('click', () => { download(new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' }), `LR_Backup_${stamp()}.json`); });
  $('restore').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (!Array.isArray(j.papers) || !Array.isArray(j.claims)) throw new Error('shape');
      state = { ...emptyState(), ...j };
      runtime.clear(); view.paperId = null;
      await saveState(state); renderAll(); renderPage(); toast(t('restored'));
    } catch (_) { toast(t('badBackup'), 4000); }
  });
  renderAll();
  renderPage();
}

init();
