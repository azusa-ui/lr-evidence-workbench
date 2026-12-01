// Deterministic quote verifier. No network, no AI. Used by the browser app and by the Node tests.
//
// Rules
// 1. A quote passes only on an exact substring match after artefact-only normalisation.
// 2. Normalisation touches extraction artefacts (Unicode form, ligatures, curly quotes, dash and minus
//    variants, soft hyphens, non-breaking spaces, line-break hyphens, whitespace, letter case).
//    It never touches digits, decimal points, percent signs or words.
// 3. Fuzzy similarity only lists near misses for a human to read. It never sets Pass.
// 4. Cases the script cannot judge (no text layer, very short quote, spacing damage) return Manual check.

export const STATUS = {
  PASS: 'Pass',
  FAIL: 'Fail',
  MANUAL: 'Manual check (extraction/OCR)',
};

export const MIN_QUOTE_WORDS = 8;
export const MIN_SEGMENT_WORDS = 4;
export const MIN_PAGE_CHARS = 200;

const DASHES = /[‐‑‒–—―−﹘﹣－]/g;

export function normalize(s) {
  return String(s ?? '')
    .normalize('NFKC')
    .replace(/[­​-‍﻿]/g, '')
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(DASHES, '-')
    .replace(/[  -   　]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// Build the raw page text from pdf.js text items. Two joins are kept because PDFs differ in how
// they store spaces: "joined" trusts the stored strings, "spaced" puts a space between items.
export function itemsToRaw(items) {
  let joined = '';
  let spaced = '';
  for (const it of items) {
    if (!it || typeof it.str !== 'string') continue;
    joined += it.str;
    spaced += it.str;
    if (it.hasEOL) {
      joined += '\n';
      spaced += '\n';
    } else {
      spaced += ' ';
    }
  }
  return { joined, spaced };
}

const EOL_HYPHEN = /([A-Za-z])[-‐‑­]\s*\n\s*([A-Za-z])/g;

// Normalised variants of one page (or of several pages joined). A quote may match any one variant.
export function textVariants(raw) {
  const out = new Set();
  for (const t of [raw.joined, raw.spaced]) {
    out.add(normalize(t));
    out.add(normalize(t.replace(EOL_HYPHEN, '$1$2')));
  }
  return [...out];
}

export function joinRaw(a, b) {
  return { joined: a.joined + '\n' + b.joined, spaced: a.spaced + '\n' + b.spaced };
}

export function splitSegments(quote) {
  return String(quote)
    .split(/\[\s*(?:\.\.\.|…)\s*\]|\.\.\.|…/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function wordCount(s) {
  const t = normalize(s);
  return t ? t.split(' ').length : 0;
}

// Every segment must occur, in order, in one variant.
function matchInOrder(segments, variants) {
  const segs = segments.map(normalize);
  for (const v of variants) {
    let pos = 0;
    let ok = true;
    for (const s of segs) {
      const i = v.indexOf(s, pos);
      if (i < 0) {
        ok = false;
        break;
      }
      pos = i + s.length;
    }
    if (ok) return true;
  }
  return false;
}

function squash(s) {
  return s.replace(/[\s]/g, '');
}

// ---------- tokens ----------
export function numberTokens(s) {
  const t = normalize(s).replace(/(\d),(?=\d{3}\b)/g, '$1');
  return (t.match(/[-+]?\d+(?:\.\d+)?/g) || []).map((x) => x);
}

export function negationTokens(s) {
  const t = normalize(s);
  return t.match(/\b(?:not|no|non|never|without|neither|nor|cannot|none)\b|n't\b/g) || [];
}

function sortedEq(a, b) {
  const x = [...a].sort();
  const y = [...b].sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

function multisetDiff(a, b) {
  const c = new Map();
  for (const v of b) c.set(v, (c.get(v) || 0) + 1);
  const out = [];
  for (const v of a) {
    const n = c.get(v) || 0;
    if (n > 0) c.set(v, n - 1);
    else out.push(v);
  }
  return out;
}

// Advisory only: numbers written in a claim that do not occur in the supporting quote.
// Compares absolute values, so a claim "22% below" is not flagged against a quote "-22%".
export function claimNumberCheck(claim, quote) {
  const abs = (arr) => arr.map((x) => x.replace(/^[-+]/, ''));
  const c = abs(numberTokens(claim));
  const q = abs(numberTokens(quote));
  return { missingInQuote: multisetDiff(c, q), claimNumbers: c, quoteNumbers: q };
}

// ---------- fuzzy candidates (never a pass) ----------
function lev(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  let cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

// Approximate substring search (Sellers): best place in text t where query q almost occurs.
function approxSearch(q, t) {
  const m = q.length;
  let prev = new Uint16Array(m + 1);
  let cur = new Uint16Array(m + 1);
  for (let i = 0; i <= m; i++) prev[i] = i;
  let best = Infinity;
  let end = -1;
  for (let j = 0; j < t.length; j++) {
    cur[0] = 0;
    const cj = t.charCodeAt(j);
    for (let i = 1; i <= m; i++) {
      const cost = q.charCodeAt(i - 1) === cj ? 0 : 1;
      const v = Math.min(prev[i] + 1, cur[i - 1] + 1, prev[i - 1] + cost);
      cur[i] = v;
    }
    if (cur[m] < best) {
      best = cur[m];
      end = j + 1;
    }
    [prev, cur] = [cur, prev];
  }
  return { dist: best, end };
}

// Closest passage to the quote. For a human to read; it never sets Pass.
export function fuzzyCandidates(quote, raw, floor = 0.5) {
  const q = normalize(quote);
  const m = q.length;
  if (!m || m > 1500) return [];
  let best = null;
  for (const t of textVariants(raw)) {
    const { dist, end } = approxSearch(q, t);
    if (end < 0) continue;
    if (!best || dist < best.dist) best = { dist, end, t };
  }
  if (!best) return [];
  let start = Math.max(0, best.end - m);
  if (m <= 400) {
    let bd = Infinity;
    const lo = Math.max(0, best.end - Math.ceil(m * 1.3));
    const hi = best.end - Math.max(1, Math.floor(m * 0.7));
    for (let s0 = lo; s0 <= hi; s0++) {
      const d = lev(q, best.t.slice(s0, best.end));
      if (d < bd) {
        bd = d;
        start = s0;
      }
    }
  }
  const text = best.t.slice(start, best.end);
  const score = 1 - lev(q, text) / Math.max(m, text.length);
  if (score < floor) return [];
  const qn = numberTokens(quote);
  const cn = numberTokens(text);
  return [
    {
      score: Math.round(score * 1000) / 1000,
      text,
      note: 'normalised text',
      numbersMatch: sortedEq(qn, cn),
      numberDiff: { onlyInQuote: multisetDiff(qn, cn), onlyInSource: multisetDiff(cn, qn) },
      negationsMatch: sortedEq(negationTokens(quote), negationTokens(text)),
    },
  ];
}

// ---------- main entry ----------
// getRaw(pageNumber) -> Promise<{joined, spaced}>, numPages -> total pages.
export async function verifyQuote({ quote, page, getRaw, numPages }) {
  const notes = [];
  const result = (status, code, extra = {}) => ({ status, code, page, notes, ...extra });

  if (!quote || !String(quote).trim()) return result(STATUS.MANUAL, 'empty');
  const segments = splitSegments(quote);
  if (wordCount(quote) < MIN_QUOTE_WORDS) return result(STATUS.MANUAL, 'too_short');
  if (segments.length > 1 && segments.some((s) => wordCount(s) < MIN_SEGMENT_WORDS)) {
    return result(STATUS.MANUAL, 'segment_too_short');
  }
  const p = Number(page);
  if (!Number.isInteger(p) || p < 1 || p > numPages) return result(STATUS.MANUAL, 'bad_page');

  const rawP = await getRaw(p);
  const variantsP = textVariants(rawP);
  if (Math.max(...variantsP.map((v) => v.length)) < MIN_PAGE_CHARS) {
    return result(STATUS.MANUAL, 'no_text_layer');
  }

  if (matchInOrder(segments, variantsP)) {
    return result(STATUS.PASS, segments.length > 1 ? 'pass_segments' : 'pass');
  }

  // Quote that sits wholly on another page.
  const elsewhere = [];
  for (let n = 1; n <= numPages; n++) {
    if (n === p) continue;
    if (matchInOrder(segments, textVariants(await getRaw(n)))) elsewhere.push(n);
  }
  if (elsewhere.length) {
    return result(STATUS.FAIL, 'wrong_page', { matchedPages: elsewhere });
  }

  // Quote that crosses a page break (matches only when two pages are joined).
  for (const [a, b] of [[p, p + 1], [p - 1, p]]) {
    if (a < 1 || b > numPages) continue;
    const joined = joinRaw(await getRaw(a), await getRaw(b));
    if (matchInOrder(segments, textVariants(joined))) {
      notes.push(`pages ${a}-${b}`);
      return result(STATUS.PASS, 'pass_spans_pages', { matchedPages: [a, b] });
    }
  }

  // Words intact but spacing damaged by extraction: a person must look.
  if (segments.length === 1) {
    const sq = squash(normalize(segments[0]));
    if (variantsP.some((v) => squash(v).includes(sq))) {
      return result(STATUS.MANUAL, 'spacing');
    }
  }

  const candidates = fuzzyCandidates(quote, rawP);
  return result(STATUS.FAIL, 'not_found', { candidates });
}
