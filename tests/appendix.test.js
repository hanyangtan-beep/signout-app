// generators/appendix_carcinoma.js — wording-pinned tests for the appendiceal tumour
// resection synoptic template (QMH GI-Appendix page, AJCC 8th edition). Assertions are
// inline exact strings; any wording change is deliberate and edits this file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, generate, isVisible } from '../src/engine.js';
const schema = schemaSync('appendix_carcinoma');
import * as gen from '../generators/appendix_carcinoma.js';
const benignSchema = schemaSync('appendix');
import * as benignGen from '../generators/appendix.js';
import { schemaSync } from './_schema.js';

const run = (c) => generate(schema, gen, c);
const flat = (t) => t.replace(/\s+/g, ' ');
const part = (over = {}) => ({ label: 'A', templateId: 'appendix_carcinoma', values: { ...schema.example.parts[0].values, ...over } });
const runP = (over, options = schema.example.options) => run({ case: schema.example.case, parts: [part(over)], options });

test('schema shape: metadata key order, layout and field census', () => {
  assert.equal(schema.kind, 'cancer resection');
  assert.equal(schema.system, 'GI');
  assert.equal(schema.defaultParts, 1);
  assert.equal(schema.version, '2026.10');
  assert.equal(schema.source.stagingProtocol, 'appendix');
  assert.deepEqual(Object.keys(schema).slice(0, 11), ['id', 'version', 'name', 'shortName', 'label', 'organ', 'system', 'kind', 'layout', 'rank', 'aliases']);
  assert.deepEqual(schema.layout, { macroGroups: ['Specimen and tumour'], macroFields: ['specimenName'], pack: true });
  assert.deepEqual(schema.fields.filter((f) => f.type === 'multiselect').map((f) => f.id), ['tumourSite', 'tumourExtension', 'distantMets', 'additionalFindings']);
  assert.equal(schema.fields[0].id, 'specimenName');
  assert.equal(schema.fields[schema.fields.length - 1].id, 'additionalNotes');
  assert.ok(schema.options.some((o) => o.id === 'macro' && o.default === true));
  assert.ok(schema.options.some((o) => o.id === 'printPTNM' && o.default === false));
  // WHO 2019 appendix histologic types in the QMH page order ('goblet cell carcinoid' is
  // the house-renamed goblet cell adenocarcinoma).
  const types = schema.fields.find((f) => f.id === 'histType').options;
  assert.equal(types.length, 15);
  assert.ok(types.includes('Goblet cell adenocarcinoma'));
  assert.ok(!types.some((t) => /carcinoid/i.test(t)));
  for (const t of ['Adenocarcinoma', 'Mucinous adenocarcinoma', 'Low-grade appendiceal mucinous neoplasm', 'High-grade appendiceal mucinous neoplasm', 'Signet-ring cell carcinoma (poorly cohesive carcinoma)', 'Large cell neuroendocrine carcinoma', 'Mixed neuroendocrine-non-neuroendocrine neoplasm (Mixed adenoneuroendocrine carcinoma)', 'Medullary carcinoma', 'Adenosquamous carcinoma', 'Undifferentiated carcinoma']) assert.ok(types.includes(t), t);
  const ext = schema.fields.find((f) => f.id === 'tumourExtension').options;
  assert.equal(ext.length, 12);
  assert.ok(ext.includes('pTis') === false);
  assert.ok(ext.includes('Acellular mucin invades the visceral peritoneum (serosa)'));
  const ids = new Set(schema.fields.map((f) => f.id));
  for (const k of Object.keys(schema.example.parts[0].values)) assert.ok(ids.has(k), `example key ${k} is a field`);
});

test('example report: pinned wording (appendectomy, T2 N0)', () => {
  const out = runP({});
  assert.equal(out.issues.filter((i) => i.level === 'error').length, 0);
  const r = out.report;
  assert.ok(r.startsWith('Appendix, distal half of the appendix, appendectomy'));
  assert.ok(r.includes('Received in formalin is an appendectomy specimen measuring 60 x 8 x 8 mm. The appendix measures 60 mm in length and the attached mesoappendix measures 45 x 25 x 5 mm.'));
  assert.ok(r.includes('There is a tumour in the distal half of the appendix measuring 20 x 15 x 12 mm.'));
  assert.ok(r.includes('(1-4) Tumour with mesoappendix.\n(5) Base margin.'));
  assert.ok(r.includes('- Procedure: Appendectomy'));
  assert.ok(r.includes('- Tumour site: Distal half of appendix'));
  assert.ok(r.includes('- Tumour size: 20 x 15 x 12 mm (greatest dimension 20 mm)'));
  assert.ok(r.includes('- Histologic type: Adenocarcinoma'));
  assert.ok(r.includes('- Histologic grade: G2, moderately differentiated'));
  assert.ok(r.includes('- Tumour deposits: Not identified'));
  assert.ok(r.includes('- Tumour extension: Tumour invades muscularis propria'));
  assert.ok(r.includes('- Lymphovascular invasion: Not identified'));
  assert.ok(r.includes('- Proximal margin: Uninvolved by invasive carcinoma, 15 mm'));
  assert.ok(r.includes('- Mesenteric margin: Uninvolved by invasive carcinoma, 3 mm'));
  assert.ok(r.includes('- Regional lymph nodes: 12 examined; 0 involved'));
  assert.ok(!r.includes('Distant metastasis'), 'no distant metastasis section without a recorded metastasis (Phase 67)');
  assert.ok(r.includes('- pTNM: pT2 pN0'));
  assert.ok(r.includes('- Stage group (if cM0): I'));
  assert.ok(r.includes('- Appendicitis'));
  assert.ok(r.includes('APPENDIX, distal half of the appendix, appendectomy'));
  assert.ok(r.includes('- ADENOCARCINOMA, moderately differentiated, 20 mm, invading the muscularis\n  propria; other margins clear (closest 3 mm); see synoptic report'));
  assert.ok(r.includes('- 0 of 12 regional lymph nodes involved'));
  assert.ok(r.includes('pT2 pN0 (AJCC 8th edition), stage I (if cM0)'));
});

test('deepest extension tick governs; acellular mucin rows phrase as mucin', () => {
  const out = runP({
    histType: 'Mucinous adenocarcinoma',
    grade: 'G3, poorly differentiated',
    tumourExtension: ['Tumour invades submucosa', 'Acellular mucin invades the visceral peritoneum (serosa)']
  });
  const r = flat(out.report);
  assert.ok(r.includes('The tumour is a poorly differentiated mucinous adenocarcinoma, acellular mucin extending to the visceral peritoneum (serosa).'));
  assert.ok(r.includes('- Tumour extension: Tumour invades submucosa and Acellular mucin invades the visceral peritoneum'));
  assert.ok(r.includes('- pTNM: pT4a pN0'));
  assert.ok(r.includes('- Stage group (if cM0): IIB'));
});

test('T4b detail interpolates into the extension phrase and synoptic line', () => {
  const out = runP({
    tumourExtension: ['Tumour invades muscularis propria', 'Tumour directly invades adjacent organs or structures (specify)'],
    extensionDetail: 'caecal wall'
  });
  const r = flat(out.report);
  assert.ok(r.includes('directly invading the caecal wall.'));
  assert.ok(r.includes('Tumour directly invades adjacent organs or structures (caecal wall)'));
  assert.ok(r.includes('- pTNM: pT4b pN0'));
  assert.ok(r.includes('- Stage group (if cM0): IIC'));
});

test('LAMN confined by the muscularis propria is pTis(LAMN)', () => {
  const out = runP({
    histType: 'Low-grade appendiceal mucinous neoplasm',
    grade: 'Not applicable',
    tumourExtension: ['Acellular mucin invades submucosa', 'Acellular mucin invades muscularis propria']
  });
  const r = flat(out.report);
  assert.ok(r.includes('The tumour is a low-grade appendiceal mucinous neoplasm, acellular mucin extending into the muscularis propria.'));
  assert.ok(r.includes('villous to flat proliferation of mucinous epithelium shows abundant apical mucin, elongated nuclei and low-grade nuclear atypia'));
  assert.ok(r.includes('- Histologic grade: G2, moderately differentiated') === false, 'no grade line when Not applicable');
  assert.ok(r.includes('- pTNM: pTis(LAMN) pN0'));
  assert.ok(r.includes('- Stage group (if cM0): 0'));
  assert.ok(r.includes('LOW-GRADE APPENDICEAL MUCINOUS NEOPLASM, 20 mm, acellular mucin extending into the muscularis propria; other margins clear (closest 3 mm); see synoptic report'));
  assert.ok(r.includes('pTis(LAMN) pN0 (AJCC 8th edition), stage 0 (if cM0)'));
});

test('goblet cell adenocarcinoma: Tang group prints and grades G3 for stage IVB', () => {
  const out = runP({
    histType: 'Goblet cell adenocarcinoma',
    grade: 'Not applicable',
    gobletGrade: 'Tang / WHO group 3 (high grade)',
    distantMets: ['Intraperitoneal metastasis only (including peritoneal mucinous deposits containing tumour cells) (specify)'],
    distantDetail: 'omentum'
  });
  const r = flat(out.report);
  assert.ok(r.includes('- Goblet cell adenocarcinoma group: Tang / WHO group 3 (high grade)'));
  assert.ok(r.includes('The tumour is a goblet cell adenocarcinoma, Tang group C (WHO grade 3, high grade), invading the muscularis propria.'));
  assert.ok(r.includes('only focal goblet-cell morphology (Tang group C).'));
  assert.ok(r.includes('- Distant metastasis: Intraperitoneal metastasis only (including peritoneal mucinous deposits containing tumour cells) (omentum)'));
  assert.ok(r.includes('- pTNM: pT2 pN0 pM1b'));
  assert.ok(r.includes('- Stage group: IVB'));
});

test('tumour deposits without positive nodes grade pN1c', () => {
  const out = runP({
    nodesExamined: 0,
    nodesInvolved: '',
    tumourDeposits: 'Present (specify number)',
    tumourDepositsN: 3
  });
  const r = flat(out.report);
  assert.ok(r.includes('- Regional lymph nodes: None submitted (0 examined)'));
  assert.ok(r.includes('- Tumour deposits: Present, n = 3'));
  assert.ok(r.includes('- pTNM: pT2 pN1c'));
  assert.ok(r.includes('3 tumour deposits'));
});

test('synoptic order: histology paragraph after grade; damages before extension', () => {
  const r = runP({}).report;
  const gi = r.indexOf('- Histologic grade:');
  const hi = r.indexOf('- Tumour histology:');
  const di = r.indexOf('- Tumour deposits:');
  const ei = r.indexOf('- Tumour extension:');
  const li = r.indexOf('- Lymphovascular invasion:');
  assert.ok(gi > 0 && hi > gi && di > hi && ei > di && li > ei);
});

test('histology notes typed free text wins over the derived paragraph', () => {
  const out = runP({ histologyNotes: 'The glands are lined by ciliated columnar cells.' });
  assert.ok(out.report.includes('- Tumour histology:\n  The glands are lined by ciliated columnar cells.'));
  assert.ok(!out.report.includes('The tumour is a moderately differentiated'));
});

test('validate: missing pieces and specific hints', () => {
  let out = runP({ nodesExamined: '', nodesInvolved: '' });
  assert.ok(out.issues.some((i) => i.level === 'error' && /regional lymph nodes examined is required/.test(i.message)));
  out = runP({ nodesExamined: 5, nodesInvolved: '' });
  assert.ok(out.issues.some((i) => i.level === 'error' && /involved lymph nodes is required/.test(i.message)));
  out = runP({ nodesExamined: 5, nodesInvolved: 7 });
  assert.ok(out.issues.some((i) => i.level === 'error' && /Involved nodes exceed/.test(i.message)));
  out = runP({ tumourDeposits: 'Present (specify number)', tumourDepositsN: '' });
  assert.ok(out.issues.some((i) => i.level === 'warn' && /record the number/.test(i.message)));
  out = runP({ tumourExtension: [], nodesExamined: 5, nodesInvolved: 0 });
  assert.ok(out.issues.some((i) => i.level === 'error' && /Tumour extension is required/.test(i.message)));
  out = runP({
    tumourExtension: ['Tumour directly invades adjacent organs or structures (specify)'], extensionDetail: ''
  });
  assert.ok(out.issues.some((i) => i.level === 'warn' && /specify them/i.test(i.message)));
});

test('validate: LAMN with infiltrative invasion upgrades the type', () => {
  const out = runP({
    histType: 'Low-grade appendiceal mucinous neoplasm',
    tumourExtension: ['Acellular mucin invades submucosa', 'Tumour invades submucosa']
  });
  assert.ok(out.issues.some((i) => i.level === 'warn' && /invasive mucinous adenocarcinoma rather than a LAMN/.test(i.message)));
});

test('validate: acellular-mucin rows on a non-mucinous type prompt review', () => {
  const out = runP({
    tumourExtension: ['Acellular mucin invades submucosa']
  });
  assert.ok(out.issues.some((i) => i.level === 'warn' && /acellular-mucin extension row/.test(i.message)));
});

test('validate: margins with involved mucinous neoplasm prompt further-surgery note', () => {
  const out = runP({ proximalMargin: 'Involved by low-grade appendiceal mucinous neoplasm', proximalMarginMm: '' });
  assert.ok(out.issues.some((i) => i.level === 'warn' && /further surgery is needed/.test(i.message)));
});

test('typed override wins and is echoed with its reason', () => {
  const out = runP({ tnmOverride: 'pT4a pN1b pM1a', tnmOverrideReason: 'resection after pseudomyxoma peritonei' });
  const r = flat(out.report);
  assert.ok(r.includes('pT4a pN1b pM1a [pathologist override; derived T2/N0 - resection after pseudomyxoma peritonei]'));
});

test('printPTNM off: no stage lines in synoptic or diagnosis', () => {
  const out = runP({}, { ...schema.example.options, printPTNM: false });
  assert.ok(!out.report.includes('pTNM'));
  assert.ok(!out.report.includes('Stage group'));
  assert.ok(!out.report.includes('AJCC 8th edition'), 'AJCC');
});

test('macro off: no macro and block key', () => {
  const out = runP({}, { ...schema.example.options, macro: false });
  assert.ok(!out.report.includes('Received in formalin'));
  assert.ok(!out.report.includes('Tumour with mesoappendix.'));
});

test('site prose: base involvement qualifies the proximal half', () => {
  const out = runP({ tumourSite: ['Proximal half of appendix + base of appendix involved by tumour'] });
  assert.ok(out.report.includes('Appendix, proximal half of the appendix + base of appendix involved by tumour, appendectomy'));
  assert.ok(out.report.includes('There is a tumour in the proximal half of the appendix + base of appendix involved by tumour'));
});

// ---------- benign appendix resection (schemas/appendix.json + generators/appendix.js) ----------

const runBenign = (values, options = {}) => {
  const c = createCase(benignSchema, 1);
  c.parts[0].values = { ...c.parts[0].values, ...values };
  c.options = { ...c.options, ...options };
  return generate(benignSchema, benignGen, c);
};

test('benign appendix schema: preserves all existing neoplasia options, adds HAMN and progressive neoplasia fields', () => {
  const fMap = Object.fromEntries(benignSchema.fields.map((f) => [f.id, f]));
  for (const f of benignSchema.fields) assert.ok('default' in f, `${f.id} has default`);
  const neo = fMap.neoplasia.options;
  for (const opt of [
    'No dysplasia or malignancy',
    'Low grade appendiceal mucinous neoplasm (LAMN) - see comment',
    'High grade appendiceal mucinous neoplasm (HAMN) - see comment',
    'Well differentiated neuroendocrine tumour - see comment',
    'Sessile serrated lesion',
    'Adenocarcinoma - see comment',
    'Goblet cell adenocarcinoma - see comment'
  ]) assert.ok(neo.includes(opt), opt);

  assert.equal(isVisible(fMap.adenoGrade, { neoplasia: 'No dysplasia or malignancy' }), false);
  assert.equal(isVisible(fMap.adenoGrade, { neoplasia: 'Adenocarcinoma - see comment' }), true);
  assert.equal(isVisible(fMap.adenoType, { neoplasia: 'Adenocarcinoma - see comment' }), true);
  for (const id of ['netGrade', 'netKi67', 'netDepth', 'netIhc']) {
    assert.equal(isVisible(fMap[id], { neoplasia: 'No dysplasia or malignancy' }), false);
    assert.equal(isVisible(fMap[id], { neoplasia: 'Well differentiated neuroendocrine tumour - see comment' }), true);
  }
  assert.equal(isVisible(fMap.lamnMucin, { neoplasia: 'Low grade appendiceal mucinous neoplasm (LAMN) - see comment' }), true);
  assert.equal(isVisible(fMap.lamnMucin, { neoplasia: 'High grade appendiceal mucinous neoplasm (HAMN) - see comment' }), true);
  assert.equal(isVisible(fMap.lamnMucin, { neoplasia: 'Adenocarcinoma - see comment' }), false);
  assert.equal(typeof benignGen.default.validate, 'function');
});

test('benign appendix: default acute appendicitis has 0 issues; HAMN and LAMN mucin extent enrich microscopy and diagnosis', () => {
  const def = runBenign({});
  assert.equal(def.issues.length, 0);
  assert.ok(def.diagnosis.includes('ACUTE SUPPURATIVE APPENDICITIS'));

  const lamnDefault = runBenign({
    inflammation: 'No acute inflammation - unremarkable',
    neoplasia: 'Low grade appendiceal mucinous neoplasm (LAMN) - see comment',
    tumourSize: '1.5 cm'
  });
  assert.ok(lamnDefault.microscopy.includes('low grade appendiceal mucinous neoplasm measuring 1.5 cm'));
  assert.equal(lamnDefault.diagnosis, 'APPENDIX, appendicectomy - LOW GRADE APPENDICEAL MUCINOUS NEOPLASM (LAMN) (1.5 cm); mesoappendiceal margin uninvolved; see comment');
  assert.ok(lamnDefault.issues.some((i) => i.level === 'info' && /appendix_carcinoma/.test(i.message)));

  const lamnSub = runBenign({
    inflammation: 'No acute inflammation - unremarkable',
    neoplasia: 'Low grade appendiceal mucinous neoplasm (LAMN) - see comment',
    lamnMucin: 'Acellular mucin in subserosa / mesoappendix'
  });
  assert.ok(lamnSub.microscopy.includes('Acellular mucin dissects through the muscularis propria into the subserosa / mesoappendix'));
  assert.ok(lamnSub.diagnosis.includes('acellular mucin in subserosa / mesoappendix'));

  const hamn = runBenign({
    inflammation: 'No acute inflammation - unremarkable',
    neoplasia: 'High grade appendiceal mucinous neoplasm (HAMN) - see comment',
    tumourSize: '2.0 cm',
    lamnMucin: 'Cellular mucin on visceral peritoneal surface'
  });
  assert.ok(hamn.microscopy.includes('high grade appendiceal mucinous neoplasm measuring 2.0 cm'));
  assert.ok(hamn.microscopy.includes('high grade cytological atypia without infiltrative destructive stromal invasion'));
  assert.ok(hamn.microscopy.includes('cellular mucin) involves the visceral peritoneal (serosal) surface'));
  assert.ok(hamn.diagnosis.includes('HIGH GRADE APPENDICEAL MUCINOUS NEOPLASM (HAMN) (2.0 cm); cellular mucin on visceral peritoneal surface'));
  assert.equal(benignGen.UPGRADE_TO.when({ neoplasia: 'High grade appendiceal mucinous neoplasm (HAMN) - see comment' }), true);
  assert.equal(benignGen.UPGRADE_TO.map({ neoplasia: 'High grade appendiceal mucinous neoplasm (HAMN) - see comment', proximalMargin: 'Involved' }).histType, 'High-grade appendiceal mucinous neoplasm');
});

test('benign appendix: incidental adenocarcinoma subtypes and grades generate rich morphology prose', () => {
  const conv = runBenign({
    inflammation: 'No acute inflammation - unremarkable',
    neoplasia: 'Adenocarcinoma - see comment',
    adenoType: 'Conventional',
    adenoGrade: 'Moderately differentiated',
    tumourSize: '1.8 cm'
  });
  assert.ok(conv.microscopy.includes('moderately differentiated adenocarcinoma measuring 1.8 cm, composed of irregular infiltrating neoplastic glands and cribriform nests'));
  assert.ok(conv.diagnosis.includes('ADENOCARCINOMA, moderately differentiated (1.8 cm)'));

  const muc = runBenign({
    inflammation: 'No acute inflammation - unremarkable',
    neoplasia: 'Adenocarcinoma - see comment',
    adenoType: 'Mucinous',
    adenoGrade: 'Well differentiated'
  });
  assert.ok(muc.microscopy.includes('well differentiated mucinous adenocarcinoma'));
  assert.ok(muc.microscopy.includes('abundant pools of extracellular mucin'));
  assert.ok(muc.diagnosis.includes('MUCINOUS ADENOCARCINOMA, well differentiated'));

  const src = runBenign({
    inflammation: 'No acute inflammation - unremarkable',
    neoplasia: 'Adenocarcinoma - see comment',
    adenoType: 'Signet-ring cell',
    adenoGrade: 'Poorly differentiated'
  });
  assert.ok(src.microscopy.includes('discohesive signet-ring cells with intracytoplasmic mucin displacing hyperchromatic eccentric nuclei'));
  assert.ok(src.diagnosis.includes('SIGNET-RING CELL CARCINOMA, poorly differentiated'));
});

test('benign appendix: incidental NET progressive fields and validate() Checks', () => {
  const netDefault = runBenign({
    inflammation: 'No acute inflammation - unremarkable',
    neoplasia: 'Well differentiated neuroendocrine tumour - see comment',
    tumourSize: '0.8 cm'
  });
  assert.ok(netDefault.microscopy.includes('well differentiated neuroendocrine tumour measuring 0.8 cm, composed of nests of uniform cells with finely granular chromatin infiltrating the wall (see comment).'));
  assert.equal(netDefault.diagnosis, 'APPENDIX, appendicectomy - WELL DIFFERENTIATED NEUROENDOCRINE TUMOUR (0.8 cm); mesoappendiceal margin uninvolved; see comment');
  assert.ok(netDefault.issues.some((i) => i.level === 'info' && /GI NET|synoptic/.test(i.message)));
  assert.ok(!netDefault.issues.some((i) => /right hemicolectomy/i.test(i.message)));

  const netRich = runBenign({
    inflammation: 'No acute inflammation - unremarkable',
    neoplasia: 'Well differentiated neuroendocrine tumour - see comment',
    tumourSize: '1.2 cm',
    netGrade: 'Grade 1 (G1)',
    netKi67: '2',
    netDepth: 'Subserosa / mesoappendix',
    netIhc: ['Synaptophysin positive', 'Chromogranin A positive', 'INSM1 positive'],
    proximalMargin: 'Involved'
  });
  assert.ok(netRich.microscopy.includes('WHO Grade 1 (G1)'));
  assert.ok(netRich.microscopy.includes('into the subserosa / mesoappendix'));
  assert.ok(netRich.microscopy.includes('positive for synaptophysin, chromogranin A and INSM1.'));
  assert.ok(netRich.microscopy.includes('The Ki-67 proliferation index is 2%.'));
  assert.ok(netRich.diagnosis.includes('WELL DIFFERENTIATED NEUROENDOCRINE TUMOUR, Grade 1 (G1) (1.2 cm); invading subserosa / mesoappendix'));
  assert.ok(netRich.issues.some((i) => i.level === 'warn' && /Proximal resection margin is involved/.test(i.message)));
  assert.ok(netRich.issues.some((i) => i.level === 'info' && /right hemicolectomy/i.test(i.message)));
  assert.ok(!netRich.report.includes('right hemicolectomy'), 'clinical surgical criteria stay in Checks panel only');

  const netDiscordant = runBenign({
    neoplasia: 'Well differentiated neuroendocrine tumour - see comment',
    tumourSize: '2.5 cm',
    netGrade: 'Grade 2 (G2)',
    netKi67: '25%'
  });
  assert.ok(netDiscordant.issues.some((i) => i.level === 'warn' && /WHO grade vs Ki-67 discordance/.test(i.message)));
  assert.ok(netDiscordant.issues.some((i) => i.level === 'info' && /right hemicolectomy/i.test(i.message)));

  const netG3 = runBenign({
    neoplasia: 'Well differentiated neuroendocrine tumour - see comment',
    tumourSize: '1.0 cm',
    netGrade: 'Grade 3 (G3)',
    netKi67: '25%'
  });
  assert.ok(!netG3.issues.some((i) => i.level === 'warn' && /discordance/.test(i.message)));

  const ssl = runBenign({ neoplasia: 'Sessile serrated lesion' });
  assert.ok(!ssl.issues.some((i) => /synoptic/i.test(i.message)));
});
