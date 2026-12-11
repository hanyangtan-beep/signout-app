import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, createCase, toggleOption, isVisible, defaultValues, snippetsFor } from '../src/engine.js';
import { loadAll } from '../src/registry.js';
import { patternPhrase, patternDx, adenoPatterns } from '../generators/lung.js';

const registry = await loadAll();
const { schema, generator } = registry.lung_biopsy;
const field = schema.fields.find((f) => f.id === 'adenoPattern');
const predominant = schema.fields.find((f) => f.id === 'adenoPredominant');

test('multiselect field defaults to an empty array and toggles in option order', () => {
  assert.deepEqual(defaultValues(schema).adenoPattern, []);
  let v = toggleOption(field, [], 'Acinar');
  v = toggleOption(field, v, 'Lepidic');
  assert.deepEqual(v, ['Lepidic', 'Acinar']);
  v = toggleOption(field, v, 'Acinar');
  assert.deepEqual(v, ['Lepidic']);
});

test('invasive mucinous is exclusive', () => {
  let v = toggleOption(field, ['Lepidic', 'Acinar'], 'Invasive mucinous');
  assert.deepEqual(v, ['Invasive mucinous']);
  v = toggleOption(field, v, 'Solid');
  assert.deepEqual(v, ['Solid']);
});

test('predominant pattern appears only with two or more patterns; lepidic auto-ticks the caveat', () => {
  assert.equal(isVisible(predominant, { adenoPattern: ['Acinar'] }), false);
  assert.equal(isVisible(predominant, { adenoPattern: ['Acinar', 'Solid'] }), true);
  const caveat = schema.snippets.find((s) => s.id === 'lung_small_biopsy');
  const c = createCase(schema, 1);
  c.parts[0].values.neoplasia = 'Adenocarcinoma';
  c.parts[0].values.adenoPattern = ['Lepidic', 'Acinar'];
  const sn = snippetsFor({ [schema.id]: { schema, generator } }, { ...c, schemaId: schema.id }).find((x) => x.id === caveat.id);
  assert.equal(sn.suggested, true);
  c.parts[0].values.adenoPattern = ['Acinar'];
  const sn2 = snippetsFor({ [schema.id]: { schema, generator } }, { ...c, schemaId: schema.id }).find((x) => x.id === caveat.id);
  assert.equal(sn2.suggested, false);
});

test('pattern prose: single, mixed with predominant, mixed without predominant, none', () => {
  assert.equal(patternPhrase({ adenoPattern: ['Acinar'] }), ' with an acinar pattern');
  assert.equal(patternPhrase({ adenoPattern: ['Solid'] }), ' with a solid pattern');
  assert.equal(patternPhrase({ adenoPattern: ['Lepidic', 'Acinar'], adenoPredominant: 'Acinar' }), ' with mixed lepidic and acinar patterns (acinar predominant)');
  assert.equal(patternPhrase({ adenoPattern: ['Lepidic', 'Acinar', 'Micropapillary'], adenoPredominant: 'Not specified' }), ' with mixed lepidic, acinar and micropapillary patterns');
  assert.equal(patternPhrase({ adenoPattern: ['Lepidic', 'Acinar'], adenoPredominant: 'Solid' }), ' with mixed lepidic and acinar patterns');
  assert.equal(patternPhrase({ adenoPattern: [] }), '');
  assert.equal(patternDx({ adenoPattern: ['Acinar', 'Micropapillary'], adenoPredominant: 'Acinar' }), ', mixed acinar and micropapillary patterns (acinar predominant)');
  // Older saved cases stored a single string.
  assert.deepEqual(adenoPatterns({ adenoPattern: 'Acinar' }), ['Acinar']);
  assert.deepEqual(adenoPatterns({ adenoPattern: 'Not specified' }), []);
});

test('generated report: mixed patterns and invasive mucinous adenocarcinoma', () => {
  const c = createCase(schema, 1);
  Object.assign(c.parts[0].values, { specimenType: 'Transbronchial biopsy', site: 'right upper lobe', neoplasia: 'Adenocarcinoma', adenoPattern: ['Lepidic', 'Acinar'], adenoPredominant: 'Acinar' });
  let out = generate(schema, generator, c);
  assert.match(out.microscopy, /adenocarcinoma composed of atypical glandular cells with mixed lepidic and acinar patterns \(acinar predominant\), with enlarged/);
  assert.match(out.diagnosis, /LUNG, right upper lobe, transbronchial biopsy - ADENOCARCINOMA, mixed lepidic and acinar patterns \(acinar predominant\)/);
  c.parts[0].values.adenoPattern = ['Invasive mucinous'];
  out = generate(schema, generator, c);
  assert.match(out.microscopy, /in keeping with invasive mucinous adenocarcinoma\./);
  assert.match(out.diagnosis, /biopsy - INVASIVE MUCINOUS ADENOCARCINOMA/);
  assert.doesNotMatch(out.diagnosis, /ADENOCARCINOMA,/);
});

test('example case renders the mixed-pattern sentence', () => {
  const out = generate(schema, generator, { schemaId: schema.id, ...JSON.parse(JSON.stringify(schema.example)) });
  assert.match(out.diagnosis, /ADENOCARCINOMA, mixed lepidic and acinar patterns \(acinar predominant\)/);
  assert.deepEqual(out.issues, []);
});

const fieldById = (id) => schema.fields.find((f) => f.id === id);

test('progressive visibility for all new morphology, cross-tumour, and SMARCA4 fields', () => {
  assert.equal(isVisible(fieldById('adenoFeatures'), { neoplasia: 'Adenocarcinoma' }), true);
  assert.equal(isVisible(fieldById('adenoFeatures'), { neoplasia: 'Squamous cell carcinoma' }), false);
  assert.equal(isVisible(fieldById('nuclearAtypia'), { neoplasia: 'Adenocarcinoma' }), true);
  assert.equal(isVisible(fieldById('nuclearAtypia'), { neoplasia: 'None' }), false);

  assert.equal(isVisible(fieldById('sccGrade'), { neoplasia: 'Squamous cell carcinoma' }), true);
  assert.equal(isVisible(fieldById('sccGrade'), { neoplasia: 'Adenocarcinoma' }), false);
  assert.equal(isVisible(fieldById('sccSubtype'), { neoplasia: 'Squamous cell carcinoma' }), true);
  assert.equal(isVisible(fieldById('sccSubtype'), { neoplasia: 'Small cell carcinoma' }), false);

  assert.equal(isVisible(fieldById('carcinoidMitoses'), { neoplasia: 'Carcinoid / neuroendocrine tumour' }), true);
  assert.equal(isVisible(fieldById('carcinoidMitoses'), { neoplasia: 'Small cell carcinoma' }), false);

  assert.equal(isVisible(fieldById('tumourNecrosis'), { neoplasia: 'Adenocarcinoma' }), true);
  assert.equal(isVisible(fieldById('tumourNecrosis'), { neoplasia: 'None' }), false);
  assert.equal(isVisible(fieldById('tumourNecrosis'), { neoplasia: 'Atypical lymphoid infiltrate (lymphoma suspected)' }), false);
  assert.equal(isVisible(fieldById('lviBiopsy'), { neoplasia: 'Squamous cell carcinoma' }), true);
  assert.equal(isVisible(fieldById('lviBiopsy'), { neoplasia: 'None' }), false);

  const smarca4 = fieldById('smarca4');
  assert.equal(isVisible(smarca4, { neoplasia: 'SMARCA4-deficient undifferentiated tumour' }), true);
  assert.equal(isVisible(smarca4, { neoplasia: 'Non-small cell carcinoma, not further classifiable' }), true);
  assert.equal(isVisible(smarca4, { neoplasia: 'Pleomorphic / sarcomatoid carcinoma' }), true);
  assert.equal(isVisible(smarca4, { neoplasia: 'Adenocarcinoma' }), false);
  assert.equal(isVisible(smarca4, { neoplasia: 'None' }), false);
});

test('WHO 2021 biopsy entities: adenosquamous, pleomorphic/sarcomatoid, and SMARCA4-deficient undifferentiated tumour', () => {
  const c1 = createCase(schema, 1);
  Object.assign(c1.parts[0].values, {
    specimenType: 'CT-guided core biopsy',
    site: 'left upper lobe',
    neoplasia: 'Adenosquamous carcinoma',
    ttf1: 'Focal positive',
    p40: 'Focal positive'
  });
  const out1 = generate(schema, generator, c1);
  assert.match(out1.microscopy, /both malignant glandular and squamous components/);
  assert.match(out1.microscopy, /definitive classification as adenosquamous carcinoma requires examination of the resection specimen/);
  assert.match(out1.diagnosis, /NON-SMALL CELL CARCINOMA with glandular and squamous differentiation \(possible adenosquamous carcinoma; definitive classification requires resection\)/);
  assert.doesNotMatch(out1.microscopy, /10%|WHO 2021/);

  const c2 = createCase(schema, 1);
  Object.assign(c2.parts[0].values, {
    specimenType: 'CT-guided core biopsy',
    site: 'right lower lobe',
    neoplasia: 'Pleomorphic / sarcomatoid carcinoma',
    smarca4: 'Retained',
    ihcOther: 'AE1/AE3 positive'
  });
  const out2 = generate(schema, generator, c2);
  assert.match(out2.microscopy, /pleomorphic malignant spindle cells and\/or bizarre neoplastic giant cells/);
  assert.match(out2.microscopy, /epithelial non-small cell carcinoma component/);
  assert.match(out2.microscopy, /SMARCA4 \(BRG1\) nuclear expression is retained\./);
  assert.match(out2.microscopy, /AE1\/AE3 positive\./);
  assert.match(out2.diagnosis, /NON-SMALL CELL CARCINOMA with spindle and\/or giant cell features \(possible pleomorphic carcinoma; definitive classification requires resection\)/);
  assert.doesNotMatch(out2.microscopy, /10%|WHO 2021/);

  const c3 = createCase(schema, 1);
  Object.assign(c3.parts[0].values, {
    specimenType: 'EBUS-guided core biopsy (mass)',
    site: 'right hilum',
    neoplasia: 'SMARCA4-deficient undifferentiated tumour',
    ttf1: 'Negative',
    p40: 'Negative',
    smarca4: 'Loss (deficient)',
    ki67: '85'
  });
  const out3 = generate(schema, generator, c3);
  assert.match(out3.microscopy, /discohesive large epithelioid and rhabdoid cells with vesicular nuclei, prominent nucleoli, brisk mitotic activity and geographic necrosis/);
  assert.match(out3.microscopy, /negative for TTF-1 and p40\./);
  assert.match(out3.microscopy, /SMARCA4 \(BRG1\) shows loss of nuclear expression in the tumour cells\./);
  assert.match(out3.microscopy, /Ki-67 proliferation index is approximately 85%\./);
  assert.match(out3.diagnosis, /THORACIC SMARCA4-DEFICIENT UNDIFFERENTIATED TUMOUR/);
  assert.deepEqual(out3.issues, []);
});

test('adenocarcinoma progressive modifiers: adenoFeatures, nuclearAtypia, tumourNecrosis, and lviBiopsy', () => {
  const c = createCase(schema, 1);
  Object.assign(c.parts[0].values, {
    specimenType: 'CT-guided core biopsy',
    site: 'right middle lobe',
    neoplasia: 'Adenocarcinoma',
    adenoPattern: ['Acinar'],
    adenoFeatures: [
      'Cribriform / complex glandular pattern',
      'Signet-ring cell features',
      'Spread through air spaces (STAS-like clusters)'
    ],
    nuclearAtypia: 'Marked pleomorphism',
    tumourNecrosis: 'Focal',
    lviBiopsy: 'Present'
  });
  const out = generate(schema, generator, c);
  assert.match(out.microscopy, /markedly pleomorphic, enlarged hyperchromatic nuclei, prominent nucleoli and frequent mitoses/);
  assert.match(out.microscopy, /cribriform and complex fused glandular architecture/);
  assert.match(out.microscopy, /signet-ring cell features/);
  assert.match(out.microscopy, /alveolar air spaces \(STAS-like clusters\)/);
  assert.match(out.microscopy, /Focal tumour necrosis is present\./);
  assert.match(out.microscopy, /Lymphovascular invasion is present\./);

  const c2 = createCase(schema, 1);
  Object.assign(c2.parts[0].values, {
    neoplasia: 'Adenocarcinoma',
    adenoFeatures: ['Clear cell features', 'Enteric-like morphology'],
    nuclearAtypia: 'Mild to moderate',
    tumourNecrosis: 'Absent',
    lviBiopsy: 'Not identified'
  });
  const out2 = generate(schema, generator, c2);
  assert.match(out2.microscopy, /mild to moderate nuclear atypia/);
  assert.match(out2.microscopy, /clear cell change/);
  assert.match(out2.microscopy, /enteric-like glands/);
  assert.match(out2.microscopy, /No tumour necrosis is identified\./);
  assert.match(out2.microscopy, /Lymphovascular invasion is not identified\./);
});

test('squamous cell carcinoma progressive modifiers: sccGrade and basaloid sccSubtype', () => {
  const c1 = createCase(schema, 1);
  Object.assign(c1.parts[0].values, {
    specimenType: 'Endobronchial biopsy',
    site: 'left main bronchus',
    neoplasia: 'Squamous cell carcinoma',
    sccType: 'Keratinising',
    sccGrade: 'Moderately differentiated',
    sccSubtype: 'Conventional'
  });
  const out1 = generate(schema, generator, c1);
  assert.match(out1.microscopy, /moderately differentiated keratinising squamous cell carcinoma/);
  assert.match(out1.diagnosis, /SQUAMOUS CELL CARCINOMA, keratinising type, moderately differentiated/);

  const c2 = createCase(schema, 1);
  Object.assign(c2.parts[0].values, {
    specimenType: 'Endobronchial biopsy',
    site: 'right main bronchus',
    neoplasia: 'Squamous cell carcinoma',
    sccType: 'Non-keratinising',
    sccGrade: 'Poorly differentiated',
    sccSubtype: 'Basaloid'
  });
  const out2 = generate(schema, generator, c2);
  assert.match(out2.microscopy, /poorly differentiated basaloid squamous cell carcinoma composed of solid lobules and nests/);
  assert.match(out2.microscopy, /peripheral palisading, comedo-type necrosis/);
  assert.match(out2.diagnosis, /SQUAMOUS CELL CARCINOMA, basaloid type, poorly differentiated/);
});

test('carcinoid mitoses weave cleanly into microscopy prose', () => {
  const c = createCase(schema, 1);
  Object.assign(c.parts[0].values, {
    neoplasia: 'Carcinoid / neuroendocrine tumour',
    carcinoidType: 'Atypical carcinoid',
    carcinoidMitoses: '4 per 2 mm2',
    ki67: '12'
  });
  const out = generate(schema, generator, c);
  assert.match(out.microscopy, /with focal necrosis and a mitotic count of 4 per 2 mm2\./);
  assert.match(out.diagnosis, /NEUROENDOCRINE TUMOUR, favour atypical carcinoid/);
  assert.deepEqual(out.issues, []);

  c.parts[0].values.carcinoidType = 'Typical carcinoid';
  c.parts[0].values.carcinoidMitoses = '<2 per 2 mm2';
  c.parts[0].values.ki67 = '2';
  const out2 = generate(schema, generator, c);
  assert.match(out2.microscopy, /without necrosis and with a mitotic count of <2 per 2 mm2\./);
  assert.deepEqual(out2.issues, []);
});

test('SMARCA4 IHC prints standalone when no other lineage IHC is performed', () => {
  const c = createCase(schema, 1);
  Object.assign(c.parts[0].values, {
    neoplasia: 'SMARCA4-deficient undifferentiated tumour',
    smarca4: 'Loss (deficient)'
  });
  const out = generate(schema, generator, c);
  assert.match(out.microscopy, /On immunohistochemistry, SMARCA4 \(BRG1\) shows loss of nuclear expression in the tumour cells\./);
  assert.deepEqual(out.issues, []);
});

test('Checks panel validate() catches IHC discordance, missing minimal IHC, carcinoid red flags, resection caveats, and SMARCA4 loss', () => {
  // 1. Adenocarcinoma with p40 Positive and TTF-1 Negative -> warn
  const cAdeno = createCase(schema, 1);
  Object.assign(cAdeno.parts[0].values, { neoplasia: 'Adenocarcinoma', p40: 'Positive', ttf1: 'Negative' });
  const iAdeno = generate(schema, generator, cAdeno).issues;
  assert.ok(iAdeno.some((i) => i.level === 'warn' && /p40 positive and TTF-1 negative/i.test(i.message)));

  // 2. Squamous cell carcinoma with TTF-1 Positive and p40 Negative -> warn
  const cScc = createCase(schema, 1);
  Object.assign(cScc.parts[0].values, { neoplasia: 'Squamous cell carcinoma', ttf1: 'Positive', p40: 'Negative' });
  const iScc = generate(schema, generator, cScc).issues;
  assert.ok(iScc.some((i) => i.level === 'warn' && /TTF-1 positive and p40 negative/i.test(i.message)));

  // 3. NSCLC-NOS (and favour adeno/SCC) with neither TTF-1 nor p40 -> info
  for (const entity of [
    'Non-small cell carcinoma, not further classifiable',
    'Non-small cell carcinoma, favour adenocarcinoma',
    'Non-small cell carcinoma, favour squamous cell carcinoma'
  ]) {
    const cNsclc = createCase(schema, 1);
    cNsclc.parts[0].values.neoplasia = entity;
    const issues = generate(schema, generator, cNsclc).issues;
    assert.ok(issues.some((i) => i.level === 'info' && /TTF-1 and p40/i.test(i.message)), `expected info for ${entity}`);
    cNsclc.parts[0].values.ttf1 = 'Positive';
    assert.equal(generate(schema, generator, cNsclc).issues.length, 0);
  }

  // 4. Small cell carcinoma or LCNEC without NE markers or Ki-67 -> info
  for (const entity of ['Small cell carcinoma', 'Large cell neuroendocrine carcinoma']) {
    const cNec = createCase(schema, 1);
    cNec.parts[0].values.neoplasia = entity;
    const issues = generate(schema, generator, cNec).issues;
    assert.ok(issues.some((i) => i.level === 'info' && /neuroendocrine IHC/i.test(i.message)), `expected info for ${entity}`);
    cNec.parts[0].values.ki67 = '80';
    assert.equal(generate(schema, generator, cNec).issues.length, 0);
  }

  // 5. Typical carcinoid with Ki-67 > 20% or extensive necrosis -> warn
  const cCarcKi = createCase(schema, 1);
  Object.assign(cCarcKi.parts[0].values, {
    neoplasia: 'Carcinoid / neuroendocrine tumour',
    carcinoidType: 'Typical carcinoid',
    ki67: '35'
  });
  assert.ok(generate(schema, generator, cCarcKi).issues.some((i) => i.level === 'warn' && /atypical carcinoid or high-grade neuroendocrine/i.test(i.message)));

  const cCarcNec = createCase(schema, 1);
  Object.assign(cCarcNec.parts[0].values, {
    neoplasia: 'Carcinoid / neuroendocrine tumour',
    carcinoidType: 'Typical carcinoid',
    tumourNecrosis: 'Extensive / geographic'
  });
  const outCarcNec = generate(schema, generator, cCarcNec);
  assert.ok(outCarcNec.issues.some((i) => i.level === 'warn' && /necrosis/i.test(i.message)));
  assert.doesNotMatch(outCarcNec.microscopy, /without necrosis/);
  assert.match(outCarcNec.microscopy, /Extensive geographic tumour necrosis is present\./);

  // 6. Adenosquamous and Pleomorphic carcinoma -> info noting resection required
  for (const entity of ['Adenosquamous carcinoma', 'Pleomorphic / sarcomatoid carcinoma']) {
    const cRes = createCase(schema, 1);
    cRes.parts[0].values.neoplasia = entity;
    assert.ok(generate(schema, generator, cRes).issues.some((i) => i.level === 'info' && /resection/i.test(i.message)));
  }

  // 7. SMARCA4-deficient undifferentiated tumour without SMARCA4 loss -> warn
  const cSm = createCase(schema, 1);
  cSm.parts[0].values.neoplasia = 'SMARCA4-deficient undifferentiated tumour';
  assert.ok(generate(schema, generator, cSm).issues.some((i) => i.level === 'warn' && /SMARCA4 \(BRG1\)/i.test(i.message)));
  cSm.parts[0].values.smarca4 = 'Retained';
  assert.ok(generate(schema, generator, cSm).issues.some((i) => i.level === 'warn' && /SMARCA4 \(BRG1\)/i.test(i.message)));
  cSm.parts[0].values.smarca4 = 'Loss (deficient)';
  assert.equal(generate(schema, generator, cSm).issues.length, 0);
});

test('backward compatibility: legacy saved case_json without new fields generates cleanly', () => {
  const legacyCase = {
    schemaId: 'lung_biopsy',
    options: { includeHeader: false, summary: true, molecularLine: true },
    parts: [
      {
        label: 'A',
        values: {
          specimenType: 'Transbronchial biopsy',
          site: 'right upper lobe',
          pieces: '3',
          tissue: 'Bronchial mucosa and alveolated lung parenchyma',
          benign: 'None',
          squamousDysplasia: 'Absent',
          granuloma: 'Absent',
          specialStains: 'Not performed',
          organisms: 'None',
          neoplasia: 'Squamous cell carcinoma',
          sccType: 'Non-keratinising',
          ttf1: 'Negative',
          p40: 'Positive'
        }
      }
    ]
  };
  const out = generate(schema, generator, legacyCase);
  assert.match(out.microscopy, /infiltrated by non-keratinising squamous cell carcinoma composed of nests of atypical polygonal cells with dense eosinophilic cytoplasm and hyperchromatic nuclei\./);
  assert.match(out.diagnosis, /LUNG, right upper lobe, transbronchial biopsy - SQUAMOUS CELL CARCINOMA, non-keratinising type$/);
  assert.deepEqual(out.issues, []);
});

