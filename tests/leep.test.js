// Cervical excision (LEEP / cone / top-hat) template tests:
// baseline rendering, enriched SCC grades/variants/HPV-status/necrosis/PNI,
// WHO 2020 glandular carcinoma subtypes, Silva pattern, Checks, progressive visibility,
// UPGRADE_TO mapping, and backward compatibility.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, generate, isVisible } from '../src/engine.js';
import { loadAll } from '../src/registry.js';
import { UPGRADE_TO, glandularRank, squamousRank } from '../generators/leep.js';

const registry = await loadAll();
const leep = registry.cervical_excision;
const run = (c) => generate(leep.schema, leep.generator, c);
const example = () => ({ ...JSON.parse(JSON.stringify(leep.schema.example)), schemaId: leep.schema.id });
const one = (values) => {
  const c = createCase(leep.schema, 1);
  c.parts[0].values = { ...c.parts[0].values, ...values };
  return c;
};
const field = (id) => leep.schema.fields.find((f) => f.id === id);

test('LEEP template is registered and example case renders cleanly', () => {
  assert.ok(leep);
  const out = run(example());
  assert.equal(out.specimens, '(A) Cervix, LEEP\n(B) Endocervical curettings');
  assert.match(out.diagnosis, /^\(A\) CERVIX, LEEP - HIGH GRADE SQUAMOUS INTRAEPITHELIAL LESION \(HSIL \/ CIN III\) with endocervical gland involvement; background LSIL \(CIN I\); no stromal invasion identified; ectocervical margin involved at 8 o'clock; endocervical and deep stromal margins clear/);
  assert.match(out.diagnosis, /SUMMARY: highest grade squamous lesion HSIL \(CIN III\) in \(A\); ectocervical margin involved at 8 o'clock; endocervical and deep stromal margins clear in \(A\); endocervical curettings \(B\) negative\.$/);
  // Involved ectocervical margin on HSIL surfaces an info Check
  assert.equal(out.issues.length, 1);
  assert.equal(out.issues[0].level, 'info');
  assert.match(out.issues[0].message, /Margin involvement noted \(ectocervical\)/);
});

test('ranking helpers cover all WHO 2020 glandular carcinoma subtypes', () => {
  assert.equal(squamousRank({ squamous: 'Squamous cell carcinoma' }), 4);
  assert.equal(glandularRank({ glandular: 'Adenocarcinoma in situ, HPV-associated' }), 1);
  for (const g of [
    'Adenocarcinoma, HPV-associated',
    'Adenocarcinoma, HPV-associated (mucinous / intestinal type)',
    'Adenocarcinoma, HPV-independent (gastric type)',
    'Adenocarcinoma, HPV-independent (clear cell type)',
    'Adenocarcinoma, HPV-independent (mesonephric type)',
    'Adenosquamous carcinoma',
    'High-grade neuroendocrine carcinoma',
  ]) {
    assert.equal(glandularRank({ glandular: g }), 2, g);
  }
  assert.equal(glandularRank({ specimenType: 'Endocervical curettings', eccContent: 'Mucus and blood only (inadequate)', glandular: 'Adenosquamous carcinoma' }), 0);
});

test('progressive visibility on LEEP / cone form', () => {
  for (const id of ['sccType', 'sccGrade', 'sccVariant', 'hpvStatus']) {
    assert.ok(!isVisible(field(id), { specimenType: 'LEEP', squamous: 'HSIL (CIN III)', glandular: 'Negative' }), `${id} hidden on HSIL`);
    assert.ok(isVisible(field(id), { specimenType: 'LEEP', squamous: 'Squamous cell carcinoma', glandular: 'Negative' }), `${id} visible on SCC`);
    assert.ok(!isVisible(field(id), { specimenType: 'LEEP', squamous: 'Negative', glandular: 'Adenocarcinoma, HPV-associated' }), `${id} hidden on pure adenocarcinoma`);
  }
  for (const id of ['invasionDepth', 'horizontalExtent', 'lvi', 'pni', 'tumourNecrosis']) {
    assert.ok(!isVisible(field(id), { specimenType: 'LEEP', squamous: 'HSIL (CIN III)', glandular: 'Negative' }), `${id} hidden on HSIL`);
    assert.ok(!isVisible(field(id), { specimenType: 'LEEP', squamous: 'Negative', glandular: 'Adenocarcinoma in situ, HPV-associated' }), `${id} hidden on AIS`);
    assert.ok(isVisible(field(id), { specimenType: 'LEEP', squamous: 'Squamous cell carcinoma', glandular: 'Negative' }), `${id} visible on SCC`);
    assert.ok(isVisible(field(id), { specimenType: 'LEEP', squamous: 'Negative', glandular: 'Adenocarcinoma, HPV-independent (mesonephric type)' }), `${id} visible on invasive adenocarcinoma`);
  }
  // p16 shows for squamous OR glandular lesions
  assert.ok(!isVisible(field('p16'), { squamous: 'Negative', glandular: 'Negative' }));
  assert.ok(isVisible(field('p16'), { squamous: 'Negative', glandular: 'Adenocarcinoma, HPV-associated' }));
  assert.ok(isVisible(field('p16'), { squamous: 'HSIL (CIN III)', glandular: 'Negative' }));

  // Silva pattern shows ONLY for HPV-associated invasive adenocarcinoma on non-ECC excisions
  assert.ok(isVisible(field('silvaPattern'), { specimenType: 'LEEP', glandular: 'Adenocarcinoma, HPV-associated' }));
  assert.ok(isVisible(field('silvaPattern'), { specimenType: 'Cone biopsy', glandular: 'Adenocarcinoma, HPV-associated (mucinous / intestinal type)' }));
  assert.ok(!isVisible(field('silvaPattern'), { specimenType: 'Endocervical curettings', glandular: 'Adenocarcinoma, HPV-associated' }), 'hidden on ECC');
  assert.ok(!isVisible(field('silvaPattern'), { specimenType: 'LEEP', glandular: 'Adenocarcinoma in situ, HPV-associated' }), 'hidden on AIS');
  assert.ok(!isVisible(field('silvaPattern'), { specimenType: 'LEEP', glandular: 'Adenocarcinoma, HPV-independent (gastric type)' }), 'hidden on HPV-independent');
  assert.ok(!isVisible(field('silvaPattern'), { specimenType: 'LEEP', glandular: 'Adenocarcinoma, HPV-independent (clear cell type)' }), 'hidden on clear cell');
  assert.ok(!isVisible(field('silvaPattern'), { specimenType: 'LEEP', glandular: 'Adenosquamous carcinoma' }), 'hidden on adenosquamous');
  assert.ok(!isVisible(field('silvaPattern'), { specimenType: 'LEEP', glandular: 'High-grade neuroendocrine carcinoma' }), 'hidden on NEC');
});

test('enriched SCC on LEEP / cone: grades, variants, HPV status, necrosis, PNI and backward compatibility', () => {
  const full = run(one({
    specimenType: 'Cone biopsy',
    orientation: "stitch at 12 o'clock",
    blocks: '12',
    squamous: 'Squamous cell carcinoma',
    positions: "3 to 6 o'clock",
    sccType: 'Non-keratinising',
    sccGrade: 'Poorly differentiated',
    sccVariant: 'Lymphoepithelioma-like',
    hpvStatus: 'HPV-associated',
    invasionDepth: '2.5',
    horizontalExtent: '6',
    lvi: 'Present',
    pni: 'Present',
    tumourNecrosis: 'Extensive',
    p16: 'Block positive',
  }));
  assert.equal(full.diagnosis, 'CERVIX, cone biopsy - INVASIVE SQUAMOUS CELL CARCINOMA, poorly differentiated, non-keratinising type, lymphoepithelioma-like variant, HPV-associated; depth of invasion 2.5 mm; horizontal extent 6 mm; lymphovascular invasion present; perineural invasion present; resection margins clear');
  assert.match(full.microscopy, /Invasive HPV-associated poorly differentiated non-keratinising squamous cell carcinoma is present at 3 to 6 o'clock/);
  assert.match(full.microscopy, /lymphoepithelioma-like features.*syncytial sheets.*dense lymphoplasmacytic stroma/);
  assert.match(full.microscopy, /Lymphovascular invasion is present\. Perineural invasion is present\. Extensive tumour necrosis is present\./);
  assert.deepEqual(full.issues, []);

  // Avoid duplicate "basaloid type, basaloid variant"
  const basaloid = run(one({ squamous: 'Squamous cell carcinoma', sccType: 'Basaloid', sccVariant: 'Basaloid', invasionDepth: '2' }));
  assert.match(basaloid.diagnosis, /INVASIVE SQUAMOUS CELL CARCINOMA, basaloid type;/);
  assert.doesNotMatch(basaloid.diagnosis, /basaloid type, basaloid variant/);
  assert.match(basaloid.microscopy, /basaloid features .* peripheral palisading/);

  // Other variants + negative PNI/necrosis
  for (const [variant, re] of [
    ['Warty', /warty \(condylomatous\) features/],
    ['Verrucous', /verrucous features .* pushing bulbous rete ridges/],
    ['Papillary', /papillary architecture with fibrovascular cores/],
  ]) {
    const out = run(one({ squamous: 'Squamous cell carcinoma', sccVariant: variant, invasionDepth: '1.5', pni: 'Not identified', tumourNecrosis: 'Absent' }));
    assert.match(out.microscopy, re, variant);
    assert.match(out.microscopy, /No perineural invasion is identified\. No tumour necrosis is identified\./);
  }

  // Backward compatibility: legacy saved LEEP SCC without new fields
  const legacy = {
    schemaId: leep.schema.id,
    options: { includeHeader: false, summary: true },
    parts: [{ label: 'A', values: { specimenType: 'LEEP', squamous: 'Squamous cell carcinoma', sccType: 'Keratinising', invasionDepth: '2', horizontalExtent: '4', lvi: 'Not identified', glandular: 'Negative', ectoMargin: 'Clear', endoMargin: 'Clear', deepMargin: 'Clear' } }],
  };
  const legacyOut = run(legacy);
  assert.equal(legacyOut.diagnosis, 'CERVIX, LEEP - INVASIVE SQUAMOUS CELL CARCINOMA, keratinising type; depth of invasion 2 mm; horizontal extent 4 mm; no lymphovascular invasion; resection margins clear');
  assert.doesNotMatch(legacyOut.microscopy, /undefined|necrosis|perineural/i);
});

test('WHO 2020 glandular carcinoma subtypes and Silva patterns A, B, C on LEEP / cone', () => {
  const silvaCases = [
    ['Pattern A (well-demarcated glands, no destructive invasion)', /Silva pattern A growth pattern with well-demarcated glands and no destructive stromal invasion\./, /Silva pattern a/],
    ['Pattern B (early/focal destructive stromal invasion)', /Silva pattern B growth pattern with early, focal destructive stromal invasion/, /Silva pattern b/],
    ['Pattern C (diffuse destructive stromal invasion)', /Silva pattern C growth pattern with diffuse destructive stromal invasion\./, /Silva pattern c/],
  ];
  for (const [silvaPattern, microRe, dxRe] of silvaCases) {
    const out = run(one({
      specimenType: 'Cone biopsy',
      glandular: 'Adenocarcinoma, HPV-associated (mucinous / intestinal type)',
      silvaPattern,
      invasionDepth: '3',
      horizontalExtent: '5',
      p16: 'Block positive',
    }));
    assert.match(out.microscopy, /intracytoplasmic mucin and scattered goblet cells/, silvaPattern);
    assert.match(out.microscopy, microRe, silvaPattern);
    assert.match(out.microscopy, /The depth of invasion is 3 mm and the horizontal extent is 5 mm\./);
    assert.match(out.microscopy, /Immunostain confirms strong diffuse block positivity for p16 within the tumour\./);
    assert.match(out.diagnosis, dxRe, silvaPattern);
    assert.deepEqual(out.issues, []);
  }

  // Silva pattern not assessed omits sentence
  const noSilva = run(one({ glandular: 'Adenocarcinoma, HPV-associated', silvaPattern: 'Not assessed', invasionDepth: '2' }));
  assert.doesNotMatch(noSilva.microscopy, /Silva/);

  // Clear cell, mesonephric, adenosquamous, high-grade NEC
  const clearCell = run(one({ glandular: 'Adenocarcinoma, HPV-independent (clear cell type)', invasionDepth: '4', lvi: 'Present', pni: 'Present', tumourNecrosis: 'Focal' }));
  assert.match(clearCell.microscopy, /hyalinised fibrovascular cores .* hobnail cells/);
  assert.match(clearCell.microscopy, /Lymphovascular invasion is present\. Perineural invasion is present\. Focal tumour necrosis is present\./);
  assert.equal(clearCell.diagnosis, 'CERVIX, LEEP - INVASIVE ADENOCARCINOMA, HPV-independent (clear cell type); depth of invasion 4 mm; lymphovascular invasion present; perineural invasion present; resection margins clear');

  const meso = run(one({ glandular: 'Adenocarcinoma, HPV-independent (mesonephric type)', invasionDepth: '3.5' }));
  assert.match(meso.microscopy, /dense eosinophilic intraluminal secretions .* nuclear grooves/);
  assert.match(meso.diagnosis, /INVASIVE ADENOCARCINOMA, HPV-independent \(mesonephric type\); depth of invasion 3\.5 mm/);

  const adenosq = run(one({ glandular: 'Adenosquamous carcinoma', invasionDepth: '4' }));
  assert.match(adenosq.microscopy, /malignant mucin-producing glandular and malignant squamous components/);
  assert.match(adenosq.diagnosis, /ADENOSQUAMOUS CARCINOMA; depth of invasion 4 mm/);

  const nec = run(one({ glandular: 'High-grade neuroendocrine carcinoma', invasionDepth: '5' }));
  assert.match(nec.microscopy, /nuclear moulding, brisk mitotic activity/);
  assert.match(nec.diagnosis, /HIGH-GRADE NEUROENDOCRINE CARCINOMA; depth of invasion 5 mm/);
  assert.doesNotMatch(nec.microscopy, /synaptophysin|FIGO/i);

  // Multi-part summary names adenosquamous / NEC properly
  const multi = createCase(leep.schema, 2);
  multi.parts[0].values.glandular = 'Adenosquamous carcinoma';
  multi.parts[0].values.invasionDepth = '4';
  multi.parts[1].values.specimenType = 'Endocervical curettings';
  assert.match(run(multi).diagnosis, /SUMMARY: adenosquamous carcinoma in \(A\);/);
});

test('LEEP Checks (validate): missing depth of invasion, p16/HPV discordance, NEC IHC, and involved margins', () => {
  // Missing invasionDepth on invasive SCC or adenocarcinoma -> warn
  const sccNoDepth = run(one({ squamous: 'Squamous cell carcinoma', invasionDepth: '' }));
  assert.ok(sccNoDepth.issues.some((i) => i.level === 'warn' && /depth of invasion \(mm\) for FIGO IA1\/IA2\/IB staging/.test(i.message)));

  const adenoNoDepth = run(one({ glandular: 'Adenocarcinoma, HPV-associated', invasionDepth: '' }));
  assert.ok(adenoNoDepth.issues.some((i) => i.level === 'warn' && /depth of invasion \(mm\) for FIGO IA1\/IA2\/IB staging/.test(i.message)));

  // ECC with invasive carcinoma does NOT trigger excision depth warning
  const eccScc = run(one({ specimenType: 'Endocervical curettings', squamous: 'Squamous cell carcinoma', invasionDepth: '' }));
  assert.ok(!eccScc.issues.some((i) => /depth of invasion/.test(i.message)));

  // HPV-associated vs HPV-independent p16 discordance
  const sccDiscord1 = run(one({ squamous: 'Squamous cell carcinoma', hpvStatus: 'HPV-associated', p16: 'Negative', invasionDepth: '2' }));
  assert.ok(sccDiscord1.issues.some((i) => i.level === 'warn' && /HPV-associated squamous cell carcinoma .* p16 is not block positive/.test(i.message)));

  const sccDiscord2 = run(one({ squamous: 'Squamous cell carcinoma', hpvStatus: 'HPV-independent', p16: 'Block positive', invasionDepth: '2' }));
  assert.ok(sccDiscord2.issues.some((i) => i.level === 'warn' && /HPV-independent squamous cell carcinoma .* p16 is block positive/.test(i.message)));

  const glDiscord1 = run(one({ glandular: 'Adenocarcinoma, HPV-associated', p16: 'Patchy / focal', invasionDepth: '2' }));
  assert.ok(glDiscord1.issues.some((i) => i.level === 'warn' && /HPV-associated glandular lesion .* p16 is not block positive/.test(i.message)));

  const glDiscord2 = run(one({ glandular: 'Adenocarcinoma, HPV-independent (clear cell type)', p16: 'Block positive', invasionDepth: '2' }));
  assert.ok(glDiscord2.issues.some((i) => i.level === 'warn' && /HPV-independent glandular lesion .* p16 is block positive/.test(i.message)));

  // High-grade NEC IHC info
  const nec = run(one({ glandular: 'High-grade neuroendocrine carcinoma', invasionDepth: '3' }));
  assert.ok(nec.issues.some((i) => i.level === 'info' && /synaptophysin.*chromogranin.*INSM1.*Ki-67/.test(i.message)));

  // Involved margin on invasive carcinoma -> warn
  const invMargin = run(one({ squamous: 'Squamous cell carcinoma', invasionDepth: '3', endoMargin: 'Involved by invasive carcinoma', endoPositions: "12 o'clock" }));
  assert.ok(invMargin.issues.some((i) => i.level === 'warn' && /Invasive carcinoma with endocervical margin involvement/.test(i.message)));

  // Involved margin on HSIL -> info; clear margins on HSIL -> no issues
  const hsilMargin = run(one({ squamous: 'HSIL (CIN III)', endoMargin: 'Involved by HSIL' }));
  assert.ok(hsilMargin.issues.some((i) => i.level === 'info' && /Margin involvement noted \(endocervical\)/.test(i.message)));
  const hsilClear = run(one({ squamous: 'HSIL (CIN III)' }));
  assert.deepEqual(hsilClear.issues, []);
});

test('UPGRADE_TO maps new HPV status, glandular subtypes, Silva pattern, and invasive margins', () => {
  const sccInd = UPGRADE_TO.map({ specimenType: 'Cone biopsy', squamous: 'Squamous cell carcinoma', hpvStatus: 'HPV-independent', ectoMargin: 'Involved by invasive carcinoma', ectoPositions: "6 o'clock" });
  assert.equal(sccInd.histType, 'Squamous cell carcinoma, HPV-independent');
  assert.equal(sccInd.ectoMargin, 'Involved by invasive carcinoma');
  assert.equal(sccInd.ectoMarginSite, "6 o'clock");

  const cc = UPGRADE_TO.map({ specimenType: 'LEEP', squamous: 'Negative', glandular: 'Adenocarcinoma, HPV-independent (clear cell type)' });
  assert.equal(cc.histType, 'Adenocarcinoma, HPV-independent, clear cell type');

  const hpvaSilva = UPGRADE_TO.map({ specimenType: 'Cone biopsy', squamous: 'Negative', glandular: 'Adenocarcinoma, HPV-associated (mucinous / intestinal type)', silvaPattern: 'Pattern B (early/focal destructive stromal invasion)' });
  assert.equal(hpvaSilva.histType, 'Adenocarcinoma, HPV-associated');
  assert.equal(hpvaSilva.silva, 'Pattern B');
});
