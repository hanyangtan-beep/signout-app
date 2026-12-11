// generators/gallbladder_carcinoma.js — wording-pinned tests for the gallbladder carcinoma
// resection synoptic template (QMH GI-Gallbladder page, AJCC 8th edition). Assertions are
// inline exact strings; any wording change is deliberate and edits this file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, generate, isVisible } from '../src/engine.js';
const schema = schemaSync('gallbladder_carcinoma');
const benignSchema = schemaSync('gallbladder');
import * as gen from '../generators/gallbladder_carcinoma.js';
import * as benignGen from '../generators/gallbladder.js';
import { UPGRADE_TO } from '../generators/gallbladder.js';
import { schemaSync } from './_schema.js';

const run = (c) => generate(schema, gen, c);
const flat = (t) => t.replace(/\s+/g, ' ');
const part = (over = {}) => ({ label: 'A', templateId: 'gallbladder_carcinoma', values: { ...schema.example.parts[0].values, ...over } });
const runP = (over, options = schema.example.options) => generate(schema, gen, { case: schema.example.case, parts: [part(over)], options });

test('schema shape: metadata key order, layout and field census', () => {
  assert.equal(schema.kind, 'cancer resection');
  assert.equal(schema.system, 'Hepatobiliary');
  assert.equal(schema.defaultParts, 1);
  assert.equal(schema.version, '2026.10');
  assert.equal(schema.source.stagingProtocol, 'gallbladder');
  assert.deepEqual(Object.keys(schema).slice(0, 11), ['id', 'version', 'name', 'shortName', 'label', 'organ', 'system', 'kind', 'layout', 'rank', 'aliases']);
  assert.deepEqual(schema.layout, { macroGroups: ['Specimen and tumour'], macroFields: ['specimenName'], pack: true });
  assert.deepEqual(schema.fields.filter((f) => f.type === 'multiselect').map((f) => f.id), ['tumourSite', 'tumourExtension', 'distantMets', 'additionalFindings']);
  assert.equal(schema.fields[0].id, 'specimenName');
  assert.equal(schema.fields[schema.fields.length - 1].id, 'additionalNotes');
  assert.ok(schema.options.some((o) => o.id === 'macro' && o.default === true));
  assert.ok(schema.options.some((o) => o.id === 'printPTNM' && o.default === false));
  // WHO 2019 gallbladder histologic types in the QMH page order.
  const types = schema.fields.find((f) => f.id === 'histType').options;
  assert.equal(types.length, 18);
  assert.ok(types[14] === 'Small cell neuroendocrine carcinoma' && !/^ /.test(types[14]), 'no leading space on the small cell option');
  for (const t of ['Adenocarcinoma, biliary type', 'Adenocarcinoma, intestinal type', 'Mucinous adenocarcinoma', 'Clear cell adenocarcinoma', 'Poorly cohesive carcinoma', 'Signet-ring cell carcinoma', 'Mucinous cystic neoplasm with an associated invasive carcinoma', 'Intracholecystic papillary neoplasm with associated invasive carcinoma', 'Intracholecystic tubular neoplasm with associated invasive carcinoma', 'Squamous cell carcinoma', 'Undifferentiated carcinoma, NOS', 'Large cell neuroendocrine carcinoma', 'Mixed neuroendocrine-non-neuroendocrine tumour (Mixed adenoneuroendocrine carcinoma) (specify components)']) assert.ok(types.includes(t), t);
  const ext = schema.fields.find((f) => f.id === 'tumourExtension').options;
  assert.equal(ext.length, 17);
  assert.ok(ext.includes('Directly invades other adjacent organ(s) or structure(s): Main portal vein'));
  assert.ok(!ext.some((t) => /carcinoma in situ/i.test(t)));
  const ids = new Set(schema.fields.map((f) => f.id));
  for (const k of Object.keys(schema.example.parts[0].values)) assert.ok(ids.has(k), `example key ${k} is a field`);
});

test('specimens, macro and block key', () => {
  const c = runP();
  assert.equal(c.specimens, 'Gallbladder, fundus, radical cholecystectomy (with liver resection and lymphadenectomy)');
  assert.equal(flat(c.macro), 'Received in formalin is a radical cholecystectomy (with liver resection and lymphadenectomy) specimen measuring 90 x 45 x 25 mm. A liver wedge measuring 50 x 40 x 30 mm is attached. There is a tumour in the fundus measuring 35 x 30 x 18 mm. The mucosa is otherwise granular and shows intestinal metaplasia grossly. Representative sections are taken; see block key.');
  assert.equal(flat(c.blockKey), '(1-4) Tumour with serosa and hepatic bed. (5) Cystic duct margin.');
});

test('synoptic: example case, hepatic-side pT2b pN0, stage IIB', () => {
  const c = runP();
  const t = flat(c.microscopy);
  assert.ok(t.includes('- Procedure: Radical cholecystectomy (with liver resection and lymphadenectomy)'));
  assert.ok(t.includes('- Tumour size: 3.5 cm (unifocal invasive carcinoma, greatest dimension)'));
  assert.ok(t.includes('The tumour is a moderately differentiated adenocarcinoma, biliary type, invading the perimuscular connective tissue on the hepatic side, without liver involvement.'));
  assert.ok(t.includes('desmoplastic stroma'));
  assert.ok(t.includes('- Radial margin: Uninvolved by invasive carcinoma, 2 mm'));
  assert.ok(t.includes('- Regional lymph nodes: 6 examined; 0 involved'));
  assert.ok(t.includes('Pathological stage (AJCC 8th edition)'));
  assert.ok(t.includes('- pTNM: pT2b pN0'));
  assert.ok(t.includes('- Stage group (if cM0): IIB'));
  assert.ok(t.includes('- Cholelithiasis'));
});

test('diagnosis: example case clauses', () => {
  const c = runP();
  assert.ok(c.diagnosis.startsWith('GALLBLADDER, fundus'));
  const t = flat(c.diagnosis);
  assert.ok(t.includes('ADENOCARCINOMA, biliary type, moderately differentiated, 3.5 cm, invading the perimuscular connective tissue on the hepatic side, without liver involvement'));
  assert.ok(t.includes('perineural invasion present; other margins clear (closest 2 mm); see synoptic report'));
  assert.ok(t.includes('0 of 6 regional lymph nodes involved'));
  assert.ok(t.includes('pT2b pN0 (AJCC 8th edition), stage IIB (if cM0)'));
});

test('T4 via main portal vein or hepatic artery', () => {
  const c = runP({ tumourExtension: ['Directly invades other adjacent organ(s) or structure(s): Main portal vein'], nodesExamined: 6, nodesInvolved: 1 });
  assert.ok(flat(c.microscopy).includes('- pTNM: pT4 pN1'));
  assert.ok(flat(c.diagnosis).includes('directly invading the main portal vein'));
});

test('adjacent-organ counts: one extrahepatic organ T3, two or more T4', () => {
  const organ = 'Directly invades other adjacent organ(s) or structure(s): ';
  const c2 = runP({ tumourExtension: [`${organ}Duodenum`, `${organ}Colon`] });
  assert.ok(flat(c2.microscopy).includes('- pTNM: pT4 pN0'));
  // Serosa perforation plus one extrahepatic organ still grades T3 (stage IIIA).
  const c3 = runP({ tumourExtension: ['Perforates serosa (visceral peritoneum)', `${organ}Duodenum`] });
  assert.ok(flat(c3.microscopy).includes('- pTNM: pT3 pN0'));
  assert.ok(flat(c3.microscopy).includes('- Stage group (if cM0): IIIA'));
});

test('treatment effect adds the y descriptor and complete response flags', () => {
  const c = runP({ treatmentEffect: 'Present, with no viable cancer cells (complete response, score 0)', tumourExtension: ['No evidence of primary tumour'], histType: 'Adenocarcinoma' });
  const t = flat(c.microscopy);
  assert.ok(t.includes('- pTNM: ypT0 ypN0'));
  assert.ok(gen.validate(part({ treatmentEffect: 'Present, with no viable cancer cells (complete response, score 0)' }), {}).length > 0);
  assert.ok(flat(c.diagnosis).includes('NO RESIDUAL CARCINOMA following therapy'));
});

test('checks: T2b radial margin, simple cholecystectomy beyond muscular layer, cystic duct involvement, node counts', () => {
  const T2B = 'Invades perimuscular connective tissue on the hepatic side without liver involvement';
  const SIMPLE = 'Simple cholecystectomy (laparoscopic or open)';
  // radial not assessed
  let iss = gen.validate(part({ tumourExtension: [T2B], radialMargin: 'Cannot be assessed' }), {});
  assert.ok(iss.some((i) => /Hepatic-side \(pT2b\) disease/.test(i.message)));
  // simple cholecystectomy + T2b -> completion warn
  iss = gen.validate(part({ tumourExtension: [T2B], procedure: SIMPLE }), {});
  assert.ok(iss.some((i) => /completion radical cholecystectomy/.test(i.message)));
  // cystic duct margin involved
  iss = gen.validate(part({ cysticDuctMargin: 'Involved by invasive carcinoma' }), {});
  assert.ok(iss.some((i) => /Cystic duct margin involved/.test(i.message)));
  // fewer than 6 nodes, node-positive without ENE
  iss = gen.validate(part({ nodesExamined: 2, nodesInvolved: 1, ene: 'Not applicable' }), {});
  assert.ok(iss.some((i) => /Fewer than 6 regional lymph nodes/.test(i.message)));
  assert.ok(iss.some((i) => /Extranodal extension is not recorded/.test(i.message)));
  // errors
  iss = gen.validate(part({ tumourExtension: [], nodesExamined: '', nodesInvolved: '' }), {});
  const msgs = iss.map((i) => i.message).join(' | ');
  assert.ok(/Tumour extension is required/.test(msgs));
  assert.ok(/Number of regional lymph nodes examined is required/.test(msgs));
  iss = gen.validate(part({ nodesExamined: 2, nodesInvolved: 3 }), {});
  assert.ok(iss.some((i) => /exceed the number examined/.test(i.message)));
});

test('typed histology notes suppress the derived sentences', () => {
  const c = runP({ histologyNotes: 'Custom sentence entered by the pathologist' });
  assert.ok(flat(c.microscopy).includes('Custom sentence entered by the pathologist.'));
  assert.ok(!flat(c.microscopy).includes('The tumour is a'));
});

test('typed specimen name wins; pTNM hidden without the printPTNM option', () => {
  const c = runP({ specimenName: 'Gallbladder, cholecystectomy' }, { ...schema.example.options, printPTNM: false });
  assert.ok(c.diagnosis.startsWith('GALLBLADDER, cholecystectomy'));
  assert.ok(!flat(c.microscopy).includes('pTNM:'));
  assert.ok(!flat(c.diagnosis).includes('AJCC 8th edition'));
});

test('override: typed pTNM wins, echo keeps the derived pair and the reason', () => {
  const c = runP({ tnmOverride: 'pT3 pN1', tnmOverrideReason: 'direct duodenal involvement seen in one block' });
  assert.ok(flat(c.microscopy).includes('- pTNM: pT3 pN1 [pathologist override; derived T2b/N0 - direct duodenal involvement seen in one block]'));
});

test('upgrade: benign cholecystectomy maps to the synoptic', () => {
  assert.ok(!UPGRADE_TO.when({ neoplasia: 'No dysplasia or malignancy' }));
  assert.ok(!UPGRADE_TO.when({ neoplasia: 'Low grade dysplasia' }));
  assert.ok(UPGRADE_TO.when({ neoplasia: 'Adenocarcinoma – see comment' }));
  assert.ok(UPGRADE_TO.when({ neoplasia: 'Intracholecystic papillary neoplasm' }));
  assert.equal(UPGRADE_TO.to, 'gallbladder_carcinoma');
  const m = UPGRADE_TO.map({
    specimenName: '',
    neoplasia: 'Adenocarcinoma – see comment',
    cysticMargin: 'Involved by dysplasia',
    cysticNodeResult: 'Metastatic',
    stones: 'Present – multiple',
    cholecystitis: 'Chronic',
    intestinalMetaplasia: 'Present'
  });
  assert.equal(m.histType, 'Adenocarcinoma, biliary type');
  assert.deepEqual(m.tumourSite, ['Not specified']);
  assert.equal(m.hgIEN, 'High-grade intraepithelial neoplasia present at the bile duct margin');
  assert.equal(m.nodesInvolved, 1);
  assert.deepEqual(m.additionalFindings.sort(), ['Cholelithiasis', 'Chronic cholecystitis', 'Intestinal metaplasia'].sort());
  const icpn = UPGRADE_TO.map({ neoplasia: 'Intracholecystic papillary neoplasm', stones: 'Absent', cholecystitis: 'None – unremarkable', intestinalMetaplasia: 'Absent' });
  assert.equal(icpn.histType, 'Intracholecystic papillary neoplasm with associated invasive carcinoma');
});

const runBenign = (over = {}) => {
  const c = createCase(benignSchema, 1);
  c.parts[0].values = { ...c.parts[0].values, ...over };
  return generate(benignSchema, benignGen, c);
};

test('benign gallbladder: progressive neoplasia fields, defaults and showIf visibility', () => {
  const field = (id) => benignSchema.fields.find((f) => f.id === id);
  assert.equal(field('bilinExtent').default, 'Not specified');
  assert.equal(field('rasDysplasia').default, 'Not stated');
  assert.equal(field('caGrade').default, 'Not specified');
  assert.equal(field('caDepth').default, 'Not specified');
  assert.equal(field('caSide').default, 'Not specified');
  assert.deepEqual(field('caFeatures').default, []);
  assert.equal(benignSchema.fields[benignSchema.fields.length - 1].id, 'additionalNotes');

  // Example values cover all schema fields with neutral defaults
  const ids = new Set(benignSchema.fields.map((f) => f.id));
  for (const id of ids) assert.ok(id in benignSchema.example.parts[0].values, `example has ${id}`);

  // Visibility gates
  assert.equal(isVisible(field('bilinExtent'), { neoplasia: 'No dysplasia or malignancy' }), false);
  assert.equal(isVisible(field('bilinExtent'), { neoplasia: 'Low grade dysplasia' }), true);
  assert.equal(isVisible(field('rasDysplasia'), { neoplasia: 'High grade dysplasia (BilIN-3)' }), true);
  assert.equal(isVisible(field('caGrade'), { neoplasia: 'High grade dysplasia (BilIN-3)' }), false);
  assert.equal(isVisible(field('caGrade'), { neoplasia: 'Adenocarcinoma – see comment' }), true);
  assert.equal(isVisible(field('caSide'), { neoplasia: 'Adenocarcinoma – see comment', caDepth: 'Muscular layer (pT1b)' }), false);
  assert.equal(isVisible(field('caSide'), { neoplasia: 'Adenocarcinoma – see comment', caDepth: 'Perimuscular connective tissue (pT2)' }), true);
  assert.equal(isVisible(field('caSide'), { neoplasia: 'No dysplasia or malignancy', caDepth: 'Perimuscular connective tissue (pT2)' }), false);
});

test('benign gallbladder: ICPN, BilIN progressive fields, and incidental adenocarcinoma microscopy', () => {
  // Default benign case stays unchanged and has zero validation issues
  const ben = runBenign();
  assert.ok(ben.microscopy.includes('There is no evidence of dysplasia or malignancy.'));
  assert.equal(ben.issues.length, 0);

  // Rich ICPN description
  const icpn = runBenign({ neoplasia: 'Intracholecystic papillary neoplasm' });
  assert.ok(icpn.microscopy.includes('intraluminal papillary and tubulopapillary neoplasm'));
  assert.ok(icpn.microscopy.includes('dysplastic mucinous and biliary-type epithelium'));
  assert.ok(icpn.diagnosis.includes('INTRACHOLECYSTIC PAPILLARY NEOPLASM'));

  // BilIN neutral defaults keep original sentence
  const hgdBase = runBenign({ neoplasia: 'High grade dysplasia (BilIN-3)' });
  assert.ok(hgdBase.microscopy.includes('The epithelium shows high grade dysplasia (BilIN-3) with marked nuclear pleomorphism, loss of polarity and architectural complexity.'));
  assert.ok(!hgdBase.microscopy.includes('Rokitansky-Aschoff sinuses without stromal'));

  // BilIN with extent + RAS dysplasia
  const hgdRich = runBenign({
    neoplasia: 'High grade dysplasia (BilIN-3)',
    bilinExtent: 'Multifocal / extensive',
    rasDysplasia: 'Present (Rokitansky-Aschoff sinus involvement)'
  });
  assert.ok(hgdRich.microscopy.includes('The epithelium shows multifocal to extensive high grade dysplasia (BilIN-3)'));
  assert.ok(hgdRich.microscopy.includes('Dysplastic epithelium extends into Rokitansky-Aschoff sinuses without stromal desmoplasia or definite destructive invasion.'));

  const lgdFocal = runBenign({ neoplasia: 'Low grade dysplasia', bilinExtent: 'Focal', rasDysplasia: 'Absent' });
  assert.ok(lgdFocal.microscopy.includes('The epithelium shows focal low grade dysplasia (BilIN-1/2)'));
  assert.ok(lgdFocal.microscopy.includes('No extension of dysplasia into Rokitansky-Aschoff sinuses is identified.'));

  // Adenocarcinoma neutral defaults preserve baseline prose
  const caBase = runBenign({ neoplasia: 'Adenocarcinoma – see comment' });
  assert.ok(caBase.microscopy.includes('Infiltrating malignant glands are present within the gallbladder wall, in keeping with adenocarcinoma; see comment.'));

  // Adenocarcinoma with grade, pT2 hepatic side, and additional features
  const caRich = runBenign({
    neoplasia: 'Adenocarcinoma – see comment',
    caGrade: 'Moderately differentiated',
    caDepth: 'Perimuscular connective tissue (pT2)',
    caSide: 'Hepatic side (pT2b)',
    caFeatures: ['Rokitansky-Aschoff sinus involvement', 'Perineural invasion', 'Lymphovascular invasion', 'Mucinous / intestinal features']
  });
  assert.ok(caRich.microscopy.includes('Infiltrating malignant glands invade the perimuscular connective tissue on the hepatic side of the gallbladder wall, in keeping with moderately differentiated adenocarcinoma; see comment.'));
  assert.ok(caRich.microscopy.includes('Focal mucinous and intestinal-type features are present.'));
  assert.ok(caRich.microscopy.includes('Extension into Rokitansky-Aschoff sinuses is also seen.'));
  assert.ok(caRich.microscopy.includes('Lymphovascular and perineural invasion are identified.'));
  assert.ok(!caRich.microscopy.includes('gallbladder_carcinoma'));
  assert.ok(!caRich.microscopy.includes('pT2b'));
});

test('benign gallbladder: validate() Checks for adenocarcinoma, high-grade BilIN, ICPN and cystic duct margin', () => {
  const mk = (values) => ({ label: 'A', values });
  assert.deepEqual(benignGen.validate(mk({ neoplasia: 'No dysplasia or malignancy', cysticMargin: 'Unremarkable' })), []);

  const caIssues = benignGen.validate(mk({ neoplasia: 'Adenocarcinoma – see comment', cysticMargin: 'Unremarkable' }));
  assert.ok(caIssues.some((i) => i.level === 'info' && /gallbladder_carcinoma/.test(i.message) && /hepatic.*peritoneal/i.test(i.message)));

  const hgdIssues = benignGen.validate(mk({ neoplasia: 'High grade dysplasia (BilIN-3)', cysticMargin: 'Unremarkable' }));
  assert.ok(hgdIssues.some((i) => i.level === 'info' && /complete submission/i.test(i.message)));
  assert.ok(!hgdIssues.some((i) => i.level === 'warn'));

  const icpnIssues = benignGen.validate(mk({ neoplasia: 'Intracholecystic papillary neoplasm', cysticMargin: 'Unremarkable' }));
  assert.ok(icpnIssues.some((i) => i.level === 'info' && /complete submission/i.test(i.message)));

  const marginHgd = benignGen.validate(mk({ neoplasia: 'High grade dysplasia (BilIN-3)', cysticMargin: 'Involved by dysplasia' }));
  assert.ok(marginHgd.some((i) => i.level === 'warn' && /Cystic duct margin/i.test(i.message)));

  const marginCa = benignGen.validate(mk({ neoplasia: 'Adenocarcinoma – see comment', cysticMargin: 'Involved by dysplasia' }));
  assert.ok(marginCa.some((i) => i.level === 'warn' && /Cystic duct margin/i.test(i.message)));

  // Engine surfaces validate() issues cleanly without printing guidance in report text
  const out = runBenign({ neoplasia: 'Adenocarcinoma – see comment', cysticMargin: 'Involved by dysplasia' });
  assert.ok(out.issues.some((i) => i.level === 'info' && /gallbladder_carcinoma/.test(i.message)));
  assert.ok(out.issues.some((i) => i.level === 'warn' && /Cystic duct margin/i.test(i.message)));
  assert.ok(!out.report.includes('gallbladder_carcinoma'));
});
