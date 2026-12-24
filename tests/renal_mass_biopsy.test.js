// Renal mass biopsy (neoplastic).
// Grounding: docs/reference/renal_mass_biopsy-morphology.md (WHO 5e 2022, GUPS 2021 core-biopsy
// conservative oncocytic phrasing, RCPath G099 V3 Sept 2024, CAP Kidney 4.3.0.0).
// Macroscopy follows liver_lesion_biopsy (uses pasted LIS macro; microscopy + diagnosis + comment only).
// Fixtures: tests/fixtures/renal_mass_biopsy/*.json (golden; --update only after a deliberate change).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCase, generate } from '../src/engine.js';
import { parseIntake, matchParts, presetValues } from '../src/intake.js';
import { rankTemplates } from '../src/picker.js';
import { loadAll, loadManifest } from '../src/registry.js';
import { REF_ATLAS_SCHEMA, normaliseRefAtlas, resolveFieldReference } from '../src/refatlas.js';
import { findHospitalStain } from '../src/ihcinventory.js';
import {
  DX_CLEAR_CELL, DX_PAPILLARY, DX_CHROMOPHOBE, DX_CCPRCT, DX_MTSCC,
  DX_TUBULOCYSTIC, DX_ESC, DX_ACD, DX_COLLECTING_DUCT, DX_RCC_NOS,
  DX_ONCOCYTIC_FAVOUR_ONCO, DX_ONCOCYTIC_FAVOUR_CH, DX_ONCOCYTIC_NOS, DX_ONCOCYTOMA_DEF,
  DX_TFE3, DX_TFEB, DX_FH, DX_SDH, DX_RMC, DX_ALK, DX_ELOC,
  DX_AML, DX_METANEPHRIC, DX_MEST, DX_UROTHELIAL, DX_METASTASIS, DX_LYMPHOMA,
  DX_XGP, DX_NON_LESIONAL, DX_NECROTIC, DX_OTHER,
  parseIhc, allIhcResults, resultFor, UPGRADE_TO,
} from '../generators/renal_mass_biopsy.js';
import {
  RENAL_MASS_MATRIX_GROUPS,
  RENAL_MASS_ENTITIES,
  buildRenalMassAlgoView,
} from '../src/renalmassalgo.js';

const registry = await loadAll();
const manifest = await loadManifest();
const t = registry.renal_mass_biopsy;
const schema = t.schema;
const gen = t.generator;
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const FIX = path.join(here, 'fixtures', 'renal_mass_biopsy');
const UPDATE = process.argv.includes('--update');
const EXAMPLE = schema.example.parts[0].values;

const one = (values = {}) => {
  const c = createCase(schema, 1);
  c.parts[0].values = { ...c.parts[0].values, ...values };
  return c;
};
const run = (values = {}, options = {}) => {
  const c = one(values);
  c.options = { ...c.options, ...options };
  return generate(schema, gen, c);
};
const reportText = (res) => res.report || [res.macro, res.microscopy, res.diagnosis].filter(Boolean).join('\n\n');
const blockOf = (res, key) => {
  if (key === 'macroscopy') return res.macro || '';
  return res[key] || '';
};
const checksOf = (res) => res.issues || [];

// ---------- 1. Registration & picker ----------

test('manifest registration, system, kind, rank, and picker alias rmb', () => {
  const entry = manifest.find((x) => x.id === 'renal_mass_biopsy');
  assert.ok(entry, 'renal_mass_biopsy missing from templates/manifest.json');
  assert.equal(entry.system, 'GU');
  assert.equal(entry.kind, 'biopsy');
  assert.equal(entry.rank, 56.5);
  assert.ok(Array.isArray(entry.aliases) && entry.aliases.includes('rmb'), 'missing rmb alias');

  const ranked = rankTemplates(manifest, 'rmb');
  assert.equal(ranked[0]?.id, 'renal_mass_biopsy', `expected rmb to rank top-1, got ${ranked[0]?.id}`);
  assert.equal(gen.UPGRADE_TO?.to || UPGRADE_TO.to, 'kidney_carcinoma');
});

// ---------- 2. Blank / partial / legacy defaults ----------

test('blank and partial case_json payloads generate cleanly with safe defaults', () => {
  for (const vals of [{}, { side: 'Right', dx: DX_CLEAR_CELL }, { cores: 2, dx: '' }]) {
    const res = run(vals);
    const txt = reportText(res);
    assert.ok(txt.length > 20, 'expected non-empty report prose');
    assert.ok(!/undefined|NaN|\[object Object\]/.test(txt), `bad placeholder in report: ${txt}`);
    assert.equal(blockOf(res, 'macroscopy'), '', 'renal_mass_biopsy must not emit a generated macroscopy block');
  }
});

// ---------- 3. All major diagnostic branches ----------

test('major diagnostic branches: RCC subtypes, molecularly defined RCCs, GUPS oncocytic, benign and mimics', () => {
  // ccRCC with high-risk features
  const cc = run({
    side: 'Left',
    specimenName: 'lower pole mass',
    biopsyType: 'CT-guided core biopsy',
    cores: 3,
    coreLength: 28,
    dx: DX_CLEAR_CELL,
    grade: 'WHO/ISUP grade 3',
    sarcomatoid: 'Present',
    rhabdoid: 'Present',
    necrosis: 'Present',
    lvi: 'Present',
    perinephricFat: 'Involved',
  });
  const ccMicro = blockOf(cc, 'microscopy');
  const ccDx = blockOf(cc, 'diagnosis');
  assert.match(ccMicro, /clear cytoplasm/i);
  assert.match(ccMicro, /Sarcomatoid differentiation is present\./);
  assert.match(ccMicro, /Rhabdoid differentiation is present\./);
  assert.match(ccMicro, /Tumour necrosis is identified\./);
  assert.match(ccMicro, /Lymphovascular invasion is present\./);
  assert.match(ccMicro, /Involvement of perinephric adipose tissue is noted\./);
  assert.match(ccDx, /KIDNEY, left lower pole mass, CT-guided core biopsy - CLEAR CELL RENAL CELL CARCINOMA, WHO\/ISUP grade 3, with sarcomatoid differentiation, with rhabdoid differentiation, with tumour necrosis/);

  // Papillary RCC
  const pap = run({ dx: DX_PAPILLARY, grade: 'WHO/ISUP grade 2' });
  assert.match(blockOf(pap, 'microscopy'), /papillary and tubulopapillary/i);
  assert.match(blockOf(pap, 'diagnosis'), /PAPILLARY RENAL CELL CARCINOMA, WHO\/ISUP grade 2/);

  // Chromophobe classic & eosinophilic
  const chC = run({ dx: DX_CHROMOPHOBE, chromophobeVariant: 'Classic', grade: 'Not applicable' });
  assert.match(blockOf(chC, 'microscopy'), /plant-like cell membranes/i);
  assert.match(blockOf(chC, 'diagnosis'), /CHROMOPHOBE RENAL CELL CARCINOMA$/);
  const chE = run({ dx: DX_CHROMOPHOBE, chromophobeVariant: 'Eosinophilic', grade: 'Not applicable' });
  assert.match(blockOf(chE, 'microscopy'), /granular|eosinophilic/i);
  assert.match(blockOf(chE, 'diagnosis'), /CHROMOPHOBE RENAL CELL CARCINOMA, eosinophilic variant$/);

  // CCPRCT (ungraded, cup-shaped CA-IX)
  const ccprct = run({ dx: DX_CCPRCT, grade: 'Not applicable', caix: 'Cup-shaped (luminal-sparing)', ck7: 'Positive (diffuse)' });
  assert.match(blockOf(ccprct, 'microscopy'), /reverse nuclear polarity/i);
  assert.match(blockOf(ccprct, 'microscopy'), /cup-shaped, luminal-sparing/i);
  assert.match(blockOf(ccprct, 'diagnosis'), /CLEAR CELL PAPILLARY RENAL CELL TUMOUR$/);

  // Other WHO 5e RCC subtypes
  const subtypes = [
    [DX_MTSCC, /mucinous stroma/i],
    [DX_TUBULOCYSTIC, /hobnail/i],
    [DX_ESC, /coarse basophilic stippling/i],
    [DX_ACD, /calcium oxalate/i],
    [DX_COLLECTING_DUCT, /desmoplastic/i],
    [DX_RCC_NOS, /does not readily fit/i],
    [DX_TFE3, /psammoma/i],
    [DX_TFEB, /hyaline basement membrane/i],
    [DX_FH, /cherry-red/i],
    [DX_SDH, /flocculent vacuolated/i],
    [DX_RMC, /neutrophilic inflammation/i],
    [DX_ALK, /mucinous/i],
    [DX_ELOC, /fibromuscular stromal bands/i],
  ];
  for (const [dx, rx] of subtypes) {
    const res = run({ dx, grade: 'Not applicable' });
    assert.match(blockOf(res, 'microscopy'), rx, `${dx}: missing hallmark micro prose`);
    assert.ok(blockOf(res, 'diagnosis').includes(dx.toUpperCase()), `${dx}: missing uppercase dx head`);
  }

  // GUPS conservative oncocytic options + definitive oncocytoma
  const gOnc = run({ dx: DX_ONCOCYTIC_FAVOUR_ONCO, grade: 'Not applicable' });
  assert.match(blockOf(gOnc, 'diagnosis'), /LOW-GRADE ONCOCYTIC RENAL NEOPLASM, FAVOUR RENAL ONCOCYTOMA; see comment$/);
  assert.ok(gen.flags(one({ dx: DX_ONCOCYTIC_FAVOUR_ONCO }).parts).includes('oncocyticCaveat'));
  assert.ok(!checksOf(gOnc).some((c) => /GUPS 2021 recommends conservative phrasing/.test(c.message)));

  const gCh = run({ dx: DX_ONCOCYTIC_FAVOUR_CH, grade: 'Not applicable' });
  assert.match(blockOf(gCh, 'diagnosis'), /LOW-GRADE ONCOCYTIC RENAL NEOPLASM, FAVOUR CHROMOPHOBE RENAL CELL CARCINOMA; see comment$/);

  const gNos = run({ dx: DX_ONCOCYTIC_NOS, grade: 'Not applicable' });
  assert.match(blockOf(gNos, 'diagnosis'), /ONCOCYTIC RENAL NEOPLASM OF LOW MALIGNANT POTENTIAL, NOT FURTHER CLASSIFIED; see comment$/);
  assert.ok(gen.flags(one({ dx: DX_ONCOCYTIC_NOS }).parts).includes('hereditaryCounsel'));

  const defOnc = run({ dx: DX_ONCOCYTOMA_DEF, grade: 'Not applicable' });
  assert.match(blockOf(defOnc, 'diagnosis'), /RENAL ONCOCYTOMA; see comment$/);
  assert.ok(checksOf(defOnc).some((c) => c.level === 'warn' && /GUPS 2021 recommends conservative phrasing/.test(c.message)));

  // Benign & mimics
  const amlCl = run({ dx: DX_AML, amlVariant: 'Classic triphasic', grade: 'Not applicable' });
  assert.match(blockOf(amlCl, 'microscopy'), /triphasic/i);
  assert.match(blockOf(amlCl, 'diagnosis'), /ANGIOMYOLIPOMA$/);
  const amlFp = run({ dx: DX_AML, amlVariant: 'Fat-poor', grade: 'Not applicable' });
  assert.match(blockOf(amlFp, 'diagnosis'), /ANGIOMYOLIPOMA, fat-poor variant$/);
  const amlEp = run({ dx: DX_AML, amlVariant: 'Epithelioid', grade: 'Not applicable' });
  assert.match(blockOf(amlEp, 'diagnosis'), /EPITHELIOID ANGIOMYOLIPOMA$/);
  assert.ok(checksOf(amlEp).some((c) => /malignant potential/.test(c.message)));

  assert.match(blockOf(run({ dx: DX_METANEPHRIC, grade: 'Not applicable' }), 'microscopy'), /abortive glomeruloid/i);
  assert.match(blockOf(run({ dx: DX_MEST, grade: 'Not applicable' }), 'microscopy'), /ovarian-type stroma/i);
  assert.match(blockOf(run({ dx: DX_UROTHELIAL, grade: 'Not applicable' }), 'diagnosis'), /INVASIVE UROTHELIAL CARCINOMA INVOLVING RENAL PARENCHYMA$/);

  const met = run({ dx: DX_METASTASIS, primarySite: 'Lung', primaryBasis: 'Consistent with', grade: 'Not applicable' });
  assert.match(blockOf(met, 'diagnosis'), /METASTATIC MALIGNANCY, consistent with lung primary$/);
  assert.match(blockOf(run({ dx: DX_LYMPHOMA, grade: 'Not applicable' }), 'diagnosis'), /ATYPICAL LYMPHOID INFILTRATE; lymphoma work-up to follow$/);
  assert.ok(gen.flags(one({ dx: DX_LYMPHOMA }).parts).includes('lymphomaWorkup'));

  assert.match(blockOf(run({ dx: DX_XGP, grade: 'Not applicable' }), 'microscopy'), /foamy macrophages/i);
  assert.match(blockOf(run({ dx: DX_NON_LESIONAL, grade: 'Not applicable' }), 'diagnosis'), /NON-LESIONAL RENAL PARENCHYMA ONLY \(NON-DIAGNOSTIC FOR MASS LESION\); see comment$/);
  assert.match(blockOf(run({ dx: DX_NECROTIC, grade: 'Not applicable' }), 'diagnosis'), /NECROTIC \/ FIBROUS TISSUE ONLY \(NON-DIAGNOSTIC\); see comment$/);
  assert.match(blockOf(run({ dx: DX_OTHER, dxOther: 'Juxtaglomerular cell tumour', grade: 'Not applicable' }), 'diagnosis'), /JUXTAGLOMERULAR CELL TUMOUR$/);

  // Qualifiers
  assert.match(blockOf(run({ dx: DX_CLEAR_CELL, qualifier: 'Favour' }), 'diagnosis'), /- FAVOUR CLEAR CELL RENAL CELL CARCINOMA/);
  assert.match(blockOf(run({ dx: DX_CLEAR_CELL, qualifier: 'Suspicious for' }), 'diagnosis'), /- Suspicious for CLEAR CELL RENAL CELL CARCINOMA/);
});

// ---------- 4. parseIhc, allIhcResults, and ihcSentence grammar ----------

test('parseIhc, allIhcResults, and ihcSentence grammar across mixed reactivity, retained/lost, Ki-67 and unparsed text', () => {
  const parsed = parseIhc('PAX8+, ca9+, k7-, k903+, p504s focal, SDHB retained, FH lost, Ki-67 12%, unusual pattern');
  assert.equal(parsed.ki67, 12);
  assert.equal(parsed.results.find((r) => r.name === 'PAX8')?.result, 'pos');
  assert.equal(parsed.results.find((r) => r.name === 'CA-IX')?.result, 'pos');
  assert.equal(parsed.results.find((r) => r.name === 'CK7')?.result, 'neg');
  assert.equal(parsed.results.find((r) => r.name === '34betaE12')?.result, 'pos');
  assert.equal(parsed.results.find((r) => r.name === 'AMACR')?.result, 'focal');
  assert.equal(parsed.results.find((r) => r.name === 'SDHB')?.result, 'retained');
  assert.equal(parsed.results.find((r) => r.name === 'FH')?.result, 'lost');
  assert.deepEqual(parsed.unparsed, ['unusual pattern']);

  // Structured overrides shorthand duplicates
  const merged = allIhcResults({ pax8: 'Negative', ihc: 'PAX8+, SMA+' });
  assert.equal(merged.results.find((r) => r.name === 'PAX8')?.result, 'neg');
  assert.equal(resultFor({ pax8: 'Negative', ihc: 'PAX8+, SMA+' }, 'SMA'), 'pos');

  // Mixed positive + focal + negative + retained + lost + Ki-67 grammar check
  const mixed = run({
    dx: DX_CLEAR_CELL,
    pax8: 'Positive (diffuse)',
    ck7: 'Positive (focal / scattered)',
    gata3: 'Negative',
    sdhb: 'Retained (intact)',
    fh: 'Lost (deficient)',
    ihc: 'Ki-67 15%; bizarre focal rim',
  });
  const mText = blockOf(mixed, 'microscopy');
  assert.ok(!/are shows|and shows/.test(mText), `ungrammatical ihcSentence join: ${mText}`);
  assert.match(mText, /On immunohistochemistry, the lesional cells are positive for PAX8 \(diffuse\), focally positive for CK7 \(scattered\) and negative for GATA3, and show retained expression of SDHB and loss of FH, with a Ki-67 labelling index of approximately 15%\./);
  assert.match(mText, /bizarre focal rim\./);

  // Retained/lost only
  const intactOnly = blockOf(run({ dx: DX_SDH, sdhb: 'Lost (deficient)', fh: 'Retained (intact)', grade: 'Not applicable' }), 'microscopy');
  assert.match(intactOnly, /On immunohistochemistry, the lesional cells show retained expression of FH and loss of SDHB\./);

  // Ki-67 only
  const kiOnly = blockOf(run({ dx: DX_CLEAR_CELL, ihc: 'Ki-67 8%' }), 'microscopy');
  assert.match(kiOnly, /On immunohistochemistry, the Ki-67 labelling index is approximately 8%\./);
});

// ---------- 5. validate() Checks & zero textbook leakage ----------

test('validate() emits all clinical Checks warnings without leaking textbook rules into report prose', () => {
  const cases = [
    [{ dx: DX_CCPRCT, grade: 'WHO/ISUP grade 2' }, /NOT assigned a WHO\/ISUP nucleolar grade/],
    [{ dx: DX_CLEAR_CELL, grade: 'WHO/ISUP grade 2', sarcomatoid: 'Present' }, /automatically confers WHO\/ISUP grade 4/],
    [{ dx: DX_CLEAR_CELL, caix: 'Cup-shaped (luminal-sparing)' }, /CCPRCT/],
    [{ dx: DX_CLEAR_CELL, pax8: 'Negative', gata3: 'Positive' }, /urothelial carcinoma/],
    [{ dx: DX_CLEAR_CELL, pax8: 'Negative', hmb45: 'Positive' }, /angiomyolipoma/],
    [{ dx: DX_CLEAR_CELL, pax8: 'Negative', ihc: 'SF1+' }, /adrenal cortical/],
    [{ dx: DX_CLEAR_CELL, sdhb: 'Lost (deficient)' }, /SDH-deficient RCC/],
    [{ dx: DX_CLEAR_CELL, fh: 'Lost (deficient)' }, /FH-deficient RCC/],
    [{ dx: DX_CLEAR_CELL, ini1: 'Lost (deficient)' }, /renal medullary carcinoma/],
    [{ dx: DX_ONCOCYTOMA_DEF, grade: 'Not applicable' }, /GUPS 2021/],
    [{ dx: DX_AML, amlVariant: 'Epithelioid', grade: 'Not applicable' }, /malignant potential/],
    [{ dx: DX_XGP, grade: 'Not applicable' }, /CD68/],
    [{ dx: DX_NON_LESIONAL, adequacy: 'Non-diagnostic — non-lesional renal parenchyma only', grade: 'Not applicable' }, /Non-diagnostic core biopsy/],
    [{ dx: DX_CLEAR_CELL, ihc: 'mystery stain pattern' }, /Unparsed stain text/],
  ];
  for (const [vals, msgRx] of cases) {
    const res = run(vals);
    assert.ok(checksOf(res).some((c) => msgRx.test(c.message)), `missing check ${msgRx} for ${JSON.stringify(vals)}`);
    const prose = reportText(res);
    assert.ok(!/GUPS 2021|WHO 5th|NOT assigned|automatically confers|correlate with radiological targeting|Unparsed stain text/.test(prose), `textbook rule leaked into report: ${prose}`);
  }
});

// ---------- 6. UPGRADE_TO -> kidney_carcinoma ----------

test('UPGRADE_TO hands RCCs off to kidney_carcinoma and excludes benign/mimic/non-diagnostic entities', () => {
  assert.equal(UPGRADE_TO.to, 'kidney_carcinoma');
  assert.equal(UPGRADE_TO.when({ dx: DX_CLEAR_CELL }), true);
  assert.equal(UPGRADE_TO.when({ dx: DX_FH }), true);
  assert.equal(UPGRADE_TO.when({ dx: DX_AML }), false);
  assert.equal(UPGRADE_TO.when({ dx: DX_ONCOCYTIC_FAVOUR_ONCO }), false);
  assert.equal(UPGRADE_TO.when({ dx: DX_UROTHELIAL }), false);
  assert.equal(UPGRADE_TO.when({ dx: DX_NON_LESIONAL }), false);

  const mapped = UPGRADE_TO.map({
    side: 'Right',
    dx: DX_CLEAR_CELL,
    grade: 'WHO/ISUP grade 3',
    sarcomatoid: 'Present',
    rhabdoid: 'Present',
    necrosis: 'Present',
  });
  assert.equal(mapped.laterality, 'Right');
  assert.equal(mapped.histType, 'Clear cell renal cell carcinoma');
  assert.match(mapped.grade, /^G3:/);
  assert.equal(mapped.sarcomatoid, 'Present');
  assert.equal(mapped.rhabdoid, 'Present');
  assert.equal(mapped.necrosis, 'Present');
});

// ---------- 7. Intake routing (positive & negative guards) ----------

function routeOf(line, history = '') {
  const parts = parseIntake(line);
  const matched = matchParts(parts, history, manifest);
  return { id: matched[0]?.templateId, matched: matched[0] };
}

test('intake routing sends neoplastic renal core biopsies here without stealing medical renal or resection lines', () => {
  const positives = [
    'Left kidney, lower pole mass, core biopsy',
    'Right renal tumour, CT-guided core biopsy',
    'Kidney mass, needle core biopsy',
    'Right renal upper pole lesion, ultrasound-guided biopsy',
  ];
  for (const line of positives) {
    const r = routeOf(line);
    assert.equal(r.id, 'renal_mass_biopsy', `"${line}" routed to ${r.id}, expected renal_mass_biopsy`);
  }
  const parsedPreset = parseIntake('Left kidney, lower pole mass, CT-guided core biopsy');
  const mPreset = matchParts(parsedPreset, '', manifest)[0];
  const preset = presetValues(schema, parsedPreset.parts[0], mPreset);
  assert.equal(preset.side, 'Left');

  const negatives = [
    ['Left native kidney, medical renal biopsy', 'renal_biopsy'],
    ['Transplant kidney, allograft biopsy', 'renal_biopsy'],
    ['Left kidney, radical nephrectomy for renal cell carcinoma', 'kidney_carcinoma'],
    ['Right kidney, partial nephrectomy for renal mass', 'kidney_carcinoma'],
    ['Left kidney, simple nephrectomy', 'kidney_benign'],
    ['Renal pelvis tumour, nephroureterectomy', 'ureter_renal_pelvis_carcinoma'],
  ];
  for (const [line, expected] of negatives) {
    const r = routeOf(line);
    assert.equal(r.id, expected, `"${line}" routed to ${r.id}, expected ${expected}`);
  }
});

// ---------- 8. Reference galleries & Drive overlay ----------

test('reference gallery assets exist (< 150 KB), carry attribution metadata, and overlay cleanly with Drive atlas', () => {
  const refFields = schema.fields.filter((f) => f.reference);
  assert.ok(refFields.length >= 3, 'expected reference galleries on dx, grade, caix');

  let imageCount = 0;
  for (const f of refFields) {
    for (const g of f.reference.groups || []) {
      for (const img of g.images || []) {
        imageCount++;
        const full = path.join(root, img.src);
        assert.ok(fs.existsSync(full), `missing image asset: ${img.src}`);
        const size = fs.statSync(full).size;
        assert.ok(size > 1000 && size < 150 * 1024, `${img.src}: size ${size} B out of bounds (< 150 KB)`);
        assert.ok(img.caption && img.caption.trim().length > 10, `${img.src}: missing caption`);
        assert.ok(img.credit && img.credit.trim().length > 0, `${img.src}: missing credit`);
        assert.ok(img.license && img.license.trim().length > 0, `${img.src}: missing license`);
        assert.ok(img.url && /^https?:\/\//.test(img.url), `${img.src}: missing valid url`);
      }
    }
  }
  assert.ok(imageCount >= 12, `expected >= 12 reference images, found ${imageCount}`);

  // Drive overlay mock retains fallbackSrc on overlaid group
  const dxField = schema.fields.find((f) => f.id === 'dx');
  const mockAtlas = normaliseRefAtlas({
    schema: REF_ATLAS_SCHEMA,
    version: 1,
    templates: {
      renal_mass_biopsy: {
        fields: {
          dx: {
            columns: 2,
            groups: [
              {
                heading: 'Clear cell renal cell carcinoma',
                images: [
                  { driveId: 'MOCK_ID_12345', caption: 'Private ccRCC plate', source: 'ExpertPath', credit: 'ExpertPath' },
                ],
              },
            ],
          },
        },
      },
    },
  });
  const overlaid = resolveFieldReference('renal_mass_biopsy', dxField, mockAtlas);
  const ccGrp = overlaid.groups.find((g) => g.heading === 'Clear cell renal cell carcinoma');
  assert.equal(ccGrp.images[0].driveId, 'MOCK_ID_12345');
  assert.ok(ccGrp.images[0].fallbackSrc && ccGrp.images[0].fallbackSrc.startsWith('assets/reference/'), 'missing fallbackSrc after Drive overlay');
});

// ---------- 9. Algorithmic workstation (src/renalmassalgo.js) ----------

test('buildRenalMassAlgoView: 5 Funnel gates, 5 Matrix groups, IHC ranking, valid patches, and QMH Hold bundles', () => {
  assert.equal(RENAL_MASS_MATRIX_GROUPS.length, 5);
  assert.ok(RENAL_MASS_ENTITIES.length >= 20, `expected >= 20 entities, got ${RENAL_MASS_ENTITIES.length}`);

  const baseVals = one({}).parts[0].values;
  const baseView = buildRenalMassAlgoView(baseVals, {});
  assert.equal(baseView.funnelSteps.length, 5);
  assert.equal(baseView.badge, 'WHO 5e / GUPS Renal Mass Biopsy');

  // CA-IX cup-shaped + diffuse CK7 boosts CCPRCT over ccRCC
  const cupView = buildRenalMassAlgoView(
    one({ caix: 'Cup-shaped (luminal-sparing)', ck7: 'Positive (diffuse)', gata3: 'Positive', pax8: 'Positive (diffuse)' }).parts[0].values,
    {}
  );
  assert.equal(cupView.footer.headline, DX_CCPRCT);

  // Diffuse box-like CA-IX + CD10+ boosts ccRCC
  const boxView = buildRenalMassAlgoView(
    one({ caix: 'Diffuse membranous (box-like)', cd10: 'Positive', ck7: 'Negative', pax8: 'Positive (diffuse)' }).parts[0].values,
    {}
  );
  assert.equal(boxView.footer.headline, DX_CLEAR_CELL);

  // Oncocytic pattern ranks GUPS conservative oncocytic entities
  const oncView = buildRenalMassAlgoView(
    one({ pattern: 'Oncocytic / eosinophilic', cd117: 'Positive (membranous)', ck7: 'Positive (focal / scattered)' }).parts[0].values,
    {}
  );
  assert.equal(oncView.activeMatrixGroup, 'oncocytic');
  assert.ok(oncView.matrixCards.some((c) => c.entity === DX_ONCOCYTIC_FAVOUR_ONCO));

  // Selecting definitive oncocytoma without setting pattern still opens oncocytic group
  const defOncView = buildRenalMassAlgoView(
    one({ dx: DX_ONCOCYTOMA_DEF, pattern: 'Not selected' }).parts[0].values,
    {}
  );
  assert.equal(defOncView.activeMatrixGroup, 'oncocytic');
  assert.ok(defOncView.matrixCards.some((c) => c.entity === DX_ONCOCYTOMA_DEF && c.isSelected));

  // Explicit drawerState.matrixGroup override works
  const overrideView = buildRenalMassAlgoView(baseVals, { matrixGroup: 'benign_mimics' });
  assert.equal(overrideView.activeMatrixGroup, 'benign_mimics');

  // PAX8- GATA3+ boosts invasive urothelial carcinoma
  const uroView = buildRenalMassAlgoView(
    one({ pax8: 'Negative', gata3: 'Positive', p63: 'Positive' }).parts[0].values,
    {}
  );
  assert.equal(uroView.footer.headline, DX_UROTHELIAL);

  // PAX8- HMB45+ boosts AML
  const amlView = buildRenalMassAlgoView(
    one({ pax8: 'Negative', hmb45: 'Positive', melanA: 'Positive' }).parts[0].values,
    {}
  );
  assert.equal(amlView.footer.headline, DX_AML);

  // Deficient markers boost respective molecular RCCs
  assert.equal(buildRenalMassAlgoView(one({ sdhb: 'Lost (deficient)' }).parts[0].values, {}).footer.headline, DX_SDH);
  assert.equal(buildRenalMassAlgoView(one({ fh: 'Lost (deficient)' }).parts[0].values, {}).footer.headline, DX_FH);
  assert.equal(buildRenalMassAlgoView(one({ ini1: 'Lost (deficient)' }).parts[0].values, {}).footer.headline, DX_RMC);

  // Every Choose entity patch writes valid schema option values and round-trips to isSelected === true
  const fieldOpts = new Map(schema.fields.filter((f) => f.options).map((f) => [f.id, new Set(f.options)]));
  for (const ent of RENAL_MASS_ENTITIES) {
    assert.ok(ent.patch && ent.patch.dx, `${ent.entity}: missing patch.dx`);
    for (const [k, val] of Object.entries(ent.patch)) {
      if (fieldOpts.has(k)) {
        const vals = Array.isArray(val) ? val : [val];
        for (const item of vals) {
          assert.ok(fieldOpts.get(k).has(item), `${ent.entity}: invalid option ${k}="${item}"`);
        }
      }
    }
    const afterView = buildRenalMassAlgoView({ ...baseVals, ...ent.patch }, {});
    const chosenCard = afterView.matrixCards.find((c) => c.entity === ent.entity);
    assert.ok(chosenCard && chosenCard.isSelected, `${ent.entity}: after applying choosePatch, card must remain visible and selected (activeGroup=${afterView.activeMatrixGroup}, expected=${ent.group})`);
  }

  // Matrix cards must expose choosePatch (contract with src/app.js onChooseMatrixCard)
  assert.ok(baseView.matrixCards.length >= 2);
  for (const card of baseView.matrixCards) {
    assert.ok(card.choosePatch && card.choosePatch.dx === card.entity, `${card.entity}: missing choosePatch.dx`);
  }

  // Queue Hold bundles use valid QMH inventory stain names
  assert.ok(Array.isArray(baseView.footer.holdAction.recommendedIhc) && baseView.footer.holdAction.recommendedIhc.length >= 2);
  for (const st of baseView.footer.holdAction.recommendedIhc) {
    assert.ok(findHospitalStain(st), `hold stain "${st}" not found in QMH inventory`);
  }
});

// ---------- 10. Six byte-for-byte golden fixtures ----------

const GOLDEN = [
  {
    file: '01-ccrcc-core.json',
    description: 'Left kidney lower pole CT-guided core biopsy: clear cell RCC, WHO/ISUP grade 2 (example)',
    values: { ...EXAMPLE },
  },
  {
    file: '02-oncocytic-gups.json',
    description: 'Right kidney interpolar core biopsy: GUPS conservative low-grade oncocytic renal neoplasm, favour renal oncocytoma',
    values: {
      side: 'Right',
      specimenName: 'interpolar mass',
      biopsyType: 'Ultrasound-guided core biopsy',
      cores: 2,
      coreLength: 21,
      dx: DX_ONCOCYTIC_FAVOUR_ONCO,
      pattern: 'Oncocytic / eosinophilic',
      grade: 'Not applicable',
      pax8: 'Positive (diffuse)',
      cd117: 'Positive (membranous)',
      ck7: 'Positive (focal / scattered)',
      caix: 'Negative',
      backgroundKidney: 'Unremarkable renal parenchyma',
    },
  },
  {
    file: '03-ccprct-cup-caix.json',
    description: 'Left kidney upper pole core biopsy: CCPRCT (ungraded) with cup-shaped CA-IX, diffuse CK7 and GATA3+',
    values: {
      side: 'Left',
      specimenName: 'upper pole exophytic lesion',
      biopsyType: 'CT-guided core biopsy',
      cores: 2,
      coreLength: 18,
      dx: DX_CCPRCT,
      pattern: 'Clear cell / clear-to-papillary',
      architecture: ['Tubular / microcystic', 'Papillary / tubulopapillary'],
      cytoplasm: 'Clear',
      grade: 'Not applicable',
      pax8: 'Positive (diffuse)',
      caix: 'Cup-shaped (luminal-sparing)',
      ck7: 'Positive (diffuse)',
      gata3: 'Positive',
      cd10: 'Negative',
      amacr: 'Negative',
      ihc: '34betaE12+',
      backgroundKidney: 'Not sampled',
    },
  },
  {
    file: '04-fh-deficient-high-grade.json',
    description: 'Right kidney mass core biopsy: FH-deficient RCC with FH loss, sarcomatoid differentiation and necrosis',
    values: {
      side: 'Right',
      specimenName: 'mid-pole mass',
      biopsyType: 'CT-guided core biopsy',
      cores: 3,
      coreLength: 26,
      dx: DX_FH,
      pattern: 'High-grade infiltrative / medullary / sarcomatoid',
      architecture: ['Papillary / tubulopapillary', 'Solid / sheets'],
      cytoplasm: 'Eosinophilic / oncocytic',
      grade: 'WHO/ISUP grade 4',
      sarcomatoid: 'Present',
      necrosis: 'Present',
      pax8: 'Positive (diffuse)',
      fh: 'Lost (deficient)',
      sdhb: 'Retained (intact)',
      ihc: '2SC+; Ki-67 35%',
      molecular: 'Germline FH testing recommended pending clinical genetics review',
      backgroundKidney: 'Not sampled',
    },
  },
  {
    file: '05-fat-poor-aml.json',
    description: 'Left kidney cortical mass core biopsy: fat-poor angiomyolipoma (PAX8-, HMB45+, Melan-A+, SMA+)',
    values: {
      side: 'Left',
      specimenName: 'cortical nodule',
      biopsyType: 'Ultrasound-guided core biopsy',
      cores: 2,
      coreLength: 19,
      dx: DX_AML,
      amlVariant: 'Fat-poor',
      pattern: 'Spindled / biphasic / myoid / embryonal',
      architecture: ['Spindled / fascicular'],
      cytoplasm: 'Mixed clear and eosinophilic',
      grade: 'Not applicable',
      pax8: 'Negative',
      hmb45: 'Positive',
      melanA: 'Positive',
      cathepsinK: 'Positive',
      ihc: 'SMA+, AE1/AE3-',
      backgroundKidney: 'Unremarkable renal parenchyma',
    },
  },
  {
    file: '06-urothelial-mimic.json',
    description: 'Right kidney interpolar infiltrative mass core biopsy: invasive urothelial carcinoma involving renal parenchyma',
    values: {
      side: 'Right',
      specimenName: 'interpolar infiltrative mass',
      biopsyType: 'CT-guided core biopsy',
      cores: 3,
      coreLength: 24,
      dx: DX_UROTHELIAL,
      pattern: 'High-grade infiltrative / medullary / sarcomatoid',
      architecture: ['Desmoplastic infiltrative', 'Solid / sheets'],
      cytoplasm: 'Eosinophilic / oncocytic',
      grade: 'Not applicable',
      necrosis: 'Present',
      pax8: 'Negative',
      gata3: 'Positive',
      p63: 'Positive',
      ck7: 'Positive (diffuse)',
      ihc: '34betaE12+, CK20 focal',
      backgroundKidney: 'Chronic pyelonephritis / end-stage changes',
    },
  },
];

for (const fx of GOLDEN) {
  test(`golden fixture: ${fx.file}`, () => {
    const res = run(fx.values, { includeHeader: false });
    const actual = {
      description: fx.description,
      templateId: 'renal_mass_biopsy',
      values: one(fx.values).parts[0].values,
      report: reportText(res),
      checks: checksOf(res).map((c) => ({ level: c.level, field: c.field, msg: c.message })),
      flags: gen.flags(one(fx.values).parts),
    };
    const fp = path.join(FIX, fx.file);
    if (UPDATE) {
      fs.mkdirSync(FIX, { recursive: true });
      fs.writeFileSync(fp, `${JSON.stringify(actual, null, 2)}\n`);
    }
    assert.ok(fs.existsSync(fp), `missing golden fixture ${fp} — run with --update`);
    const expected = JSON.parse(fs.readFileSync(fp, 'utf8'));
    assert.deepEqual(actual, expected);
  });
}
