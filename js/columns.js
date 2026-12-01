// Matrix columns. Keys are stable identifiers used in the exported workbook (English, never translated).
// type: 'text' | 'area' | 'select'; capture: field can take the current PDF selection.

export const GROUPS = [
  { id: 'ID', en: 'Identification', ms: 'Pengenalan', color: '#44546A' },
  { id: 'INTRODUCTION', en: 'Introduction', ms: 'Pengenalan kajian', color: '#2E75B6' },
  { id: 'METHODS', en: 'Methods', ms: 'Kaedah', color: '#548235' },
  { id: 'RESULTS', en: 'Results', ms: 'Keputusan', color: '#C55A11' },
  { id: 'DISCUSSION', en: 'Discussion', ms: 'Perbincangan', color: '#7030A0' },
  { id: 'APPRAISAL', en: 'Appraisal', ms: 'Penilaian kritis', color: '#BF8F00' },
  { id: 'SYNTHESIS', en: 'Synthesis', ms: 'Sintesis', color: '#00808C' },
  { id: 'VERIFICATION', en: 'Verification', ms: 'Pengesahan', color: '#C00000' },
];

const DIR = ['Supports', 'Null', 'Contradicts', 'Mixed', 'Descriptive only'];
const MEASURE = ['OR', 'aOR', 'RR', 'HR', 'IRR', 'PR', 'MD', 'Prevalence', 'Incidence', 'Other'];

// [group, key, type, options, captureTarget, en label, en hint, ms label, ms hint]
const C = (group, key, type, opts, capture, enL, enH, msL, msH) => ({
  group, key, type, options: opts, capture, en: { label: enL, hint: enH }, ms: { label: msL, hint: msH },
});

export const COLUMNS = [
  C('ID', 'Ref_ID', 'text', null, null, 'Reference ID', 'Stable ID from your reference library, e.g. R001.', 'ID rujukan', 'ID tetap daripada perpustakaan rujukan, cth. R001.'),
  C('ID', 'Study_ID', 'text', null, null, 'Study ID', 'One study may have several reports; give them the same Study ID.', 'ID kajian', 'Satu kajian boleh ada beberapa laporan; guna ID yang sama.'),
  C('ID', 'Author_Year', 'text', null, null, 'Author, year', 'First author and year as printed.', 'Pengarang, tahun', 'Pengarang pertama dan tahun seperti dicetak.'),
  C('ID', 'Title', 'area', null, null, 'Title', 'Full title as printed.', 'Tajuk', 'Tajuk penuh seperti dicetak.'),
  C('ID', 'Journal', 'text', null, null, 'Journal', 'Journal or report series.', 'Jurnal', 'Jurnal atau siri laporan.'),
  C('ID', 'DOI_or_Link', 'text', null, null, 'DOI or link', 'Click-tested DOI or PubMed/PMC URL. Never built from a pattern.', 'DOI atau pautan', 'DOI atau URL PubMed/PMC yang telah diuji klik. Jangan bina daripada corak.'),
  C('ID', 'Full_text_read', 'select', ['Yes', 'No (pending list)'], null, 'Full text read', 'Yes only if the full text (not the abstract) was read.', 'Teks penuh dibaca', 'Ya hanya jika teks penuh (bukan abstrak) dibaca.'),
  C('ID', 'Full_text_source', 'text', null, null, 'Full text source', 'PMC, publisher open access, library PDF, own PDF.', 'Sumber teks penuh', 'PMC, akses terbuka penerbit, PDF perpustakaan, PDF sendiri.'),
  C('ID', 'Retraction_check', 'select', ['Clear', 'Notice found', 'Not checked'], null, 'Retraction check', 'Result of the retraction or correction check.', 'Semakan penarikan balik', 'Keputusan semakan penarikan balik atau pembetulan.'),
  C('ID', 'Extractor', 'text', null, null, 'Extractor', 'Initials.', 'Pengekstrak', 'Inisial.'),
  C('ID', 'Extraction_date', 'text', null, null, 'Extraction date', 'YYYY-MM-DD.', 'Tarikh ekstrak', 'TTTT-BB-HH.'),

  C('INTRODUCTION', 'Stated_purpose_verbatim', 'area', null, 'Stated_purpose_verbatim', 'Stated purpose (verbatim)', 'Authors\' aim sentence, copied exactly.', 'Tujuan dinyatakan (verbatim)', 'Ayat objektif pengarang, disalin tepat.'),
  C('INTRODUCTION', 'Rationale_or_gap_stated', 'area', null, null, 'Rationale or gap stated', 'Gap the authors say they address (short paraphrase).', 'Rasional atau jurang', 'Jurang yang dinyatakan pengarang (parafrasa ringkas).'),
  C('INTRODUCTION', 'Framework_or_theory', 'text', null, null, 'Framework or theory', 'Named framework or theory, else "None stated".', 'Kerangka atau teori', 'Kerangka atau teori yang dinamakan, jika tiada tulis "None stated".'),

  C('METHODS', 'Design', 'text', null, null, 'Design', 'Cross-sectional, cohort, case-control, RCT, ITS, ecological, review, other.', 'Reka bentuk', 'Keratan rentas, kohort, kes-kawalan, RCT, ITS, ekologi, ulasan, lain-lain.'),
  C('METHODS', 'Country_setting', 'text', null, null, 'Country, setting', 'Country, region, facility level.', 'Negara, lokasi', 'Negara, wilayah, peringkat kemudahan.'),
  C('METHODS', 'Study_period', 'text', null, null, 'Study period', 'Enrolment or data period; follow-up length.', 'Tempoh kajian', 'Tempoh pendaftaran atau data; tempoh susulan.'),
  C('METHODS', 'Sampling_method', 'text', null, null, 'Sampling method', 'Recruitment and sampling procedure.', 'Kaedah persampelan', 'Prosedur pengambilan dan persampelan.'),
  C('METHODS', 'Sample_size_n', 'text', null, null, 'Sample size (n)', 'Number enrolled and, if different, analysed.', 'Saiz sampel (n)', 'Bilangan didaftar dan, jika berbeza, dianalisis.'),
  C('METHODS', 'Population_eligibility', 'area', null, null, 'Population, eligibility', 'Inclusion and exclusion criteria; key baseline features.', 'Populasi, kelayakan', 'Kriteria kemasukan dan pengecualian; ciri asas utama.'),
  C('METHODS', 'Exposure_measurement', 'area', null, null, 'Exposure measurement', 'Exposure (or intervention) and how it was measured.', 'Pengukuran pendedahan', 'Pendedahan (atau intervensi) dan cara ia diukur.'),
  C('METHODS', 'Outcome_measurement', 'area', null, null, 'Outcome measurement', 'Outcome definition, instrument, threshold, timing.', 'Pengukuran hasil', 'Takrifan hasil, instrumen, ambang, masa.'),
  C('METHODS', 'Covariates_adjusted', 'area', null, null, 'Covariates adjusted', 'Variables in the adjusted model; "Unadjusted" if none.', 'Kovariat diselaraskan', 'Pemboleh ubah dalam model terlaras; "Unadjusted" jika tiada.'),
  C('METHODS', 'Statistical_analysis', 'area', null, null, 'Statistical analysis', 'Main test or model; software if stated.', 'Analisis statistik', 'Ujian atau model utama; perisian jika dinyatakan.'),
  C('METHODS', 'Funding_COI', 'text', null, null, 'Funding, conflicts', 'Funding source and declared conflicts.', 'Pembiayaan, konflik kepentingan', 'Sumber pembiayaan dan konflik yang diisytiharkan.'),

  C('RESULTS', 'Key_result_verbatim', 'area', null, 'Key_result_verbatim', 'Key result (verbatim)', 'Sentence reporting the main result, copied exactly.', 'Keputusan utama (verbatim)', 'Ayat yang melaporkan keputusan utama, disalin tepat.'),
  C('RESULTS', 'Result_page', 'text', null, null, 'Result locator', 'PDF page, or section or table if no pages.', 'Lokasi keputusan', 'Halaman PDF, atau bahagian atau jadual jika tiada halaman.'),
  C('RESULTS', 'Effect_measure', 'select', MEASURE, null, 'Effect measure', 'Type of estimate.', 'Ukuran kesan', 'Jenis anggaran.'),
  C('RESULTS', 'Estimate', 'text', null, null, 'Estimate', 'Number exactly as printed.', 'Anggaran', 'Nombor tepat seperti dicetak.'),
  C('RESULTS', 'CI_95_lower', 'text', null, null, '95% CI lower', 'Exactly as printed.', 'SK 95% bawah', 'Tepat seperti dicetak.'),
  C('RESULTS', 'CI_95_upper', 'text', null, null, '95% CI upper', 'Exactly as printed.', 'SK 95% atas', 'Tepat seperti dicetak.'),
  C('RESULTS', 'P_value', 'text', null, null, 'P value', 'Exactly as printed, e.g. <0.001.', 'Nilai p', 'Tepat seperti dicetak, cth. <0.001.'),
  C('RESULTS', 'n_analysed', 'text', null, null, 'n analysed', 'Number in the analysis behind the estimate.', 'n dianalisis', 'Bilangan dalam analisis di sebalik anggaran.'),
  C('RESULTS', 'Subgroup_or_sensitivity', 'area', null, null, 'Subgroup or sensitivity', 'Relevant subgroup or sensitivity result, with location.', 'Subkumpulan atau sensitiviti', 'Keputusan subkumpulan atau sensitiviti yang relevan, dengan lokasi.'),

  C('DISCUSSION', 'Authors_conclusion', 'area', null, 'Authors_conclusion', 'Authors\' conclusion', 'Main conclusion in the authors\' words (short).', 'Kesimpulan pengarang', 'Kesimpulan utama dalam kata pengarang (ringkas).'),
  C('DISCUSSION', 'Authors_stated_limitations', 'area', null, 'Authors_stated_limitations', 'Authors\' stated limitations', 'Limitations the authors state.', 'Limitasi dinyatakan pengarang', 'Limitasi yang dinyatakan oleh pengarang.'),

  C('APPRAISAL', 'Appraisal_tool', 'text', null, null, 'Appraisal tool', 'Design-matched tool (RoB 2, ROBINS-I, ROBINS-E, JBI, AXIS, NOS).', 'Alat penilaian', 'Alat yang sepadan dengan reka bentuk (RoB 2, ROBINS-I, ROBINS-E, JBI, AXIS, NOS).'),
  C('APPRAISAL', 'Overall_judgement', 'text', null, null, 'Overall judgement', 'The tool\'s own category. No summed score unless the tool defines one.', 'Penilaian keseluruhan', 'Kategori asal alat. Tiada skor dijumlah melainkan alat menetapkannya.'),
  C('APPRAISAL', 'Tier', 'select', ['1', '2', '3'], null, 'Tier', '1 low, some concerns or moderate; 2 high, serious or unclear; 3 critical.', 'Tahap', '1 rendah, sedikit kebimbangan atau sederhana; 2 tinggi, serius atau tidak jelas; 3 kritikal.'),
  C('APPRAISAL', 'Appraisal_reason', 'area', null, null, 'Reason for tier', 'Failed domains driving the tier.', 'Sebab tahap', 'Domain gagal yang menentukan tahap.'),

  C('SYNTHESIS', 'Objective_code', 'text', null, null, 'Objective code', 'Specific objective served (SO1, SO2 ...).', 'Kod objektif', 'Objektif khusus yang dilayani (SO1, SO2 ...).'),
  C('SYNTHESIS', 'Concept_or_variable', 'text', null, null, 'Concept or variable', 'Concept or variable from your objective map.', 'Konsep atau pemboleh ubah', 'Konsep atau pemboleh ubah daripada peta objektif.'),
  C('SYNTHESIS', 'Direction_vs_expectation', 'select', DIR, null, 'Direction vs expectation', 'Result against your expected direction.', 'Arah berbanding jangkaan', 'Keputusan berbanding arah yang dijangka.'),
  C('SYNTHESIS', 'Theme_code', 'text', null, null, 'Theme code', 'Theme label used in the synthesis grid.', 'Kod tema', 'Label tema dalam grid sintesis.'),
  C('SYNTHESIS', 'Chapter2_section', 'text', null, null, 'Chapter 2 section', 'Section where the row is cited, e.g. 2.7.1.', 'Bahagian Bab 2', 'Bahagian tempat baris dirujuk, cth. 2.7.1.'),
  C('SYNTHESIS', 'Relevance_to_RQ', 'select', ['High', 'Medium', 'Low'], null, 'Relevance to question', 'Fit with the research question.', 'Kerelevanan', 'Kesesuaian dengan soalan kajian.'),
  C('SYNTHESIS', 'Why_it_differs', 'area', null, null, 'Why it differs', 'If it disagrees: design, population, measurement, period, analysis.', 'Sebab berbeza', 'Jika bercanggah: reka bentuk, populasi, pengukuran, tempoh, analisis.'),

  C('VERIFICATION', 'Quote_for_check', 'area', null, 'Quote_for_check', 'Quote for check', 'Exact quote that supports the claim you will write.', 'Petikan untuk semakan', 'Petikan tepat yang menyokong tuntutan yang akan anda tulis.'),
  C('VERIFICATION', 'Quote_page', 'text', null, null, 'Quote page', 'PDF page of that quote.', 'Halaman petikan', 'Halaman PDF bagi petikan itu.'),
  C('VERIFICATION', 'Strict_match', 'select', ['Pass', 'Fail', 'Manual check (extraction/OCR)'], null, 'Strict match', 'Set by the Verify button. Do not type a pass.', 'Padanan ketat', 'Ditetapkan oleh butang Sahkan. Jangan taip "Pass".'),
  C('VERIFICATION', 'Claim_support_verdict', 'select', ['VERIFIED', 'PARTIALLY VERIFIED', 'UNVERIFIED', 'CONTRADICTED'], null, 'Claim support verdict', 'Your judgement: does the sentence support the claim as written?', 'Keputusan sokongan tuntutan', 'Pertimbangan anda: adakah ayat menyokong tuntutan seperti ditulis?'),
  C('VERIFICATION', 'Verified_by', 'text', null, null, 'Verified by', 'Initials of the person who read the sentence in the PDF.', 'Disahkan oleh', 'Inisial orang yang membaca ayat dalam PDF.'),
  C('VERIFICATION', 'Verified_date', 'text', null, null, 'Verified date', 'YYYY-MM-DD.', 'Tarikh pengesahan', 'TTTT-BB-HH.'),
  C('VERIFICATION', 'Notes', 'area', null, null, 'Notes', '', 'Catatan', ''),
];

export const CLAIM_COLUMNS = [
  'Trace_ID', 'Ch2_section', 'Claim_as_written', 'Ref_ID', 'Author_Year', 'DOI_or_Link', 'PDF_page',
  'Verbatim_sentence', 'Strict_match', 'Claim_support_verdict', 'Verified_by', 'Verified_date',
];

export const SEARCH_COLUMNS = [
  'Date', 'Database_or_platform', 'Interface', 'Full_search_string', 'Limits_filters', 'Records_found',
  'Records_after_dedup', 'Records_retained', 'Searcher', 'Notes',
];

export const VERDICTS = ['VERIFIED', 'PARTIALLY VERIFIED', 'UNVERIFIED', 'CONTRADICTED'];
export const STRICT_VALUES = ['Pass', 'Fail', 'Manual check (extraction/OCR)'];
