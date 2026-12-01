import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  verifyQuote, itemsToRaw, STATUS, normalize, claimNumberCheck, numberTokens, negationTokens, fuzzyCandidates,
} from '../js/verify.js';

const data = new Uint8Array(readFileSync(new URL('./fixtures/fixture.pdf', import.meta.url)));
const doc = await pdfjs.getDocument({ data, useSystemFonts: true }).promise;
const cache = new Map();
const getRaw = async (n) => {
  if (!cache.has(n)) {
    const pg = await doc.getPage(n);
    const tc = await pg.getTextContent();
    cache.set(n, itemsToRaw(tc.items));
  }
  return cache.get(n);
};
const run = (quote, page) => verifyQuote({ quote, page, getRaw, numPages: doc.numPages });
const M = '−';

test('normalize keeps digits and signs meaningful', () => {
  assert.equal(normalize('“A” − 22%'), '"a" - 22%');
  assert.notEqual(normalize('22%'), normalize('32%'));
});

test('exact quote passes (minus sign variants unified)', async () => {
  const r = await run(`the decrease represented a -22% (95% CI: -24 to -19) decline nationally relative to the counterfactual`, 1);
  assert.equal(r.status, STATUS.PASS);
});

test('quote with real Unicode minus passes', async () => {
  const r = await run(`In April 2020 the decrease represented a ${M}22% (95% CI: ${M}24 to ${M}19) decline nationally`, 1);
  assert.equal(r.status, STATUS.PASS);
});

test('line-break hyphen is handled', async () => {
  const r = await run('monitoring and evaluation team before final national-level aggregation. We did not find evidence of a difference by sex', 1);
  assert.equal(r.status, STATUS.PASS);
});

test('hyphen kept in a real compound is handled', async () => {
  const r = await run('checked by a monitoring and evaluation team before final national-level', 1);
  assert.equal(r.status, STATUS.PASS);
});

test('quote crossing a page break passes and reports pages', async () => {
  const r = await run('The authors concluded that a coordinated public health response was feasible and was associated with a return of notifications to pre-pandemic levels', 1);
  assert.equal(r.status, STATUS.PASS);
  assert.equal(r.code, 'pass_spans_pages');
});

test('one changed number fails strictly although fuzzy is high', async () => {
  const bad = `In April 2020 the decrease represented a ${M}32% (95% CI: ${M}24 to ${M}19) decline nationally relative to the counterfactual`;
  const r = await run(bad, 1);
  assert.equal(r.status, STATUS.FAIL);
  assert.equal(r.code, 'not_found');
  assert.ok(r.candidates.length >= 1);
  assert.ok(r.candidates[0].score > 0.9);
  assert.equal(r.candidates[0].numbersMatch, false);
});

test('dropped negation fails', async () => {
  const r = await run('We found evidence of a difference by sex in any period of the study.', 1);
  assert.equal(r.status, STATUS.FAIL);
});

test('quote on a different page is a Fail that names the page', async () => {
  const r = await run('Sex-disaggregated monthly data were not available for the interrupted time series analysis.', 1);
  assert.equal(r.status, STATUS.FAIL);
  assert.equal(r.code, 'wrong_page');
  assert.deepEqual(r.matchedPages, [2]);
});

test('ellipsis segments must appear in order', async () => {
  const ok = await run('Routine data were aggregated monthly [...] We did not find evidence of a difference by sex in any period', 1);
  assert.equal(ok.status, STATUS.PASS);
  const wrongOrder = await run('We did not find evidence of a difference by sex in any period [...] Routine data were aggregated monthly and checked', 1);
  assert.equal(wrongOrder.status, STATUS.FAIL);
});

test('short quote is a manual check, never a pass', async () => {
  const r = await run('Results', 1);
  assert.equal(r.status, STATUS.MANUAL);
  assert.equal(r.code, 'too_short');
});

test('page with no text layer is a manual check', async () => {
  const r = await run('Limitations were discussed. The design cannot show whether the rise was caused only by the', 3);
  assert.equal(r.status, STATUS.MANUAL);
  assert.equal(r.code, 'no_text_layer');
});

test('page out of range is a manual check', async () => {
  const r = await run('Limitations were discussed. The design cannot show whether the rise was caused only by the', 9);
  assert.equal(r.status, STATUS.MANUAL);
});

test('claim number check flags a wrong number but not a sign difference', () => {
  const quote = `The decrease represented a ${M}22% (95% CI: ${M}24 to ${M}19) decline`;
  assert.deepEqual(claimNumberCheck('The decline was 22% (95% CI 19% to 24%)', quote).missingInQuote, []);
  assert.deepEqual(claimNumberCheck('The decline was 32% (95% CI 19% to 24%)', quote).missingInQuote, ['32']);
});

test('thousands separators are unified in number tokens', () => {
  assert.deepEqual(numberTokens('a loss of 2,128 cases'), ['2128']);
});

test('negation tokens detected', () => {
  assert.deepEqual(negationTokens('There was no difference and it was not significant'), ['no', 'not']);
});

test('fuzzy never returns a pass status by itself', () => {
  const raw = { joined: 'The cat sat on the mat today. Another sentence about something else here.', spaced: 'The cat sat on the mat today. Another sentence about something else here.' };
  const c = fuzzyCandidates('The cat sat on the mat today.', raw);
  assert.ok(c[0].score === 1);
  assert.equal(c[0].status, undefined);
});
