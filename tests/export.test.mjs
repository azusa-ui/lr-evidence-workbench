import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildWorkbook, matrixCsv, blankProperties } from '../js/export.js';
import { COLUMNS } from '../js/columns.js';
const require = createRequire(import.meta.url);
const ExcelJS = require('exceljs');

const state = {
  papers: [{ id: 'p1', fields: { Ref_ID: 'R001', Author_Year: 'Lungu 2022', Key_result_verbatim: 'He said "x", then\nleft' } }],
  claims: [{ id: 'c1', fields: { Trace_ID: 'T-001', Claim_as_written: 'claim', Strict_match: 'Pass' } }],
  searches: [{ id: 's1', fields: { Date: '2026-12-01', Records_found: '14' } }],
};

test('workbook has expected sheets and cell values', async () => {
  const wb = buildWorkbook(ExcelJS, state);
  const buf = await wb.xlsx.writeBuffer();
  const wb2 = new ExcelJS.Workbook();
  await wb2.xlsx.load(buf);
  assert.deepEqual(wb2.worksheets.map((w) => w.name), ['README', 'Matrix_IMRaD', 'Claim_Trace', 'Search_Log']);
  const m = wb2.getWorksheet('Matrix_IMRaD');
  assert.equal(m.getCell(2, 1).value, 'Ref_ID');
  assert.equal(m.getCell(4, 1).value, 'R001');
  assert.equal(m.getCell(2, COLUMNS.length).value, 'Notes');
});

test('document properties carry no author or tool name', async () => {
  const wb = buildWorkbook(ExcelJS, state);
  const JSZip = require('jszip');
  const buf = await blankProperties(JSZip, await wb.xlsx.writeBuffer());
  const z = await JSZip.loadAsync(buf);
  const core = await z.file('docProps/core.xml').async('string');
  const app = await z.file('docProps/app.xml').async('string');
  assert.match(core, /<dc:creator><\/dc:creator>/);
  assert.match(core, /<cp:lastModifiedBy><\/cp:lastModifiedBy>/);
  assert.ok(!/exceljs|python|claude|unknown|microsoft excel/i.test(core + app));
  // the patched file must still open
  const ExcelJS2 = require('exceljs');
  const w = new ExcelJS2.Workbook();
  await w.xlsx.load(buf);
  assert.equal(w.worksheets.length, 4);
});

test('csv escapes quotes and newlines', () => {
  const csv = matrixCsv(state);
  assert.ok(csv.includes('"He said ""x"", then\nleft"'));
});

test('csv guards against formula injection but keeps negative numbers', () => {
  const st = { papers: [{ id: 'x', fields: { Title: '=HYPERLINK("http://x")', Estimate: '-22', Notes: '@cmd' } }], claims: [], searches: [] };
  const csv = matrixCsv(st);
  assert.ok(csv.includes("\"'=HYPERLINK(\"\"http://x\"\")\""));
  assert.ok(csv.includes(',-22,') || csv.includes(',-22\r') );
  assert.ok(csv.includes("'@cmd"));
});

test('claim identifiers follow the linked paper at export time', async () => {
  const st = {
    papers: [{ id: 'p1', fields: { Ref_ID: 'R007', Author_Year: 'Osei 2023', DOI_or_Link: 'https://doi.org/x' } }],
    claims: [{ id: 'c1', fields: { Trace_ID: 'T-001', _paperId: 'p1', Ref_ID: 'OLD', Author_Year: 'OLD' } }],
    searches: [],
  };
  const wb = buildWorkbook(ExcelJS, st);
  const c = wb.getWorksheet('Claim_Trace');
  assert.equal(c.getCell(2, 4).value, 'R007');
  assert.equal(c.getCell(2, 5).value, 'Osei 2023');
});
