import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { loadAll } from '../src/registry.js';
import { createCase, generate } from '../src/engine.js';
import { findHospitalStain } from '../src/ihcinventory.js';
import { COMMON_SPECIAL_STAINS } from '../src/holdstains.js';
import {
  FNA_ALGO_TEMPLATE_IDS,
  fnaAlgoSupported,
  parseCellBlockIhc,
  toggleCellBlockIhcPatch,
  toggleCellBlockSpecialStainPatch,
  THYROID_FNA_MATRIX_GROUPS,
  buildThyroidFnaMatrixCards,
  deriveThyroidFna,
  buildThyroidFnaAlgoView,
  renderThyroidFnaAlgoDrawer,
  SALIVARY_FNA_MATRIX_GROUPS,
  buildSalivaryFnaMatrixCards,
  deriveSalivaryFna,
  buildSalivaryFnaAlgoView,
  renderSalivaryFnaAlgoDrawer,
  resolveAtlasTarget,
} from '../src/fnaalgo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const registry = await loadAll();
const { schema: thySchema, generator: cytoGen } = registry.thyroid_fna;
const { schema: salSchema } = registry.salivary_fna;

const SPECIAL_NAMES = new Set(COMMON_SPECIAL_STAINS.map((s) => s.name));

const ALLOWED_PATCH_FIELDS = new Set([
  'adequacy',
  'inadequacyReason',
  'category',
  'benignDx',
  'ausSubtype',
  'fnSubtype',
  'suspSubtype',
  'malignantDx',
  'nonNeoplasticDx',
  'benignNeoplasmDx',
  'sumpDx',
  'suspDx',
  'features',
  'bethesdaFeatures',
  'milanFeatures',
  'ancillary',
]);

function runCytoCase(schema, patchValues = {}, options = {}) {
  const cs = createCase(schema, 1);
  cs.options = { ...cs.options, ...(schema.example?.options || {}), includeHeader: false, ...options };
  cs.parts[0].values = {
    ...cs.parts[0].values,
    ...(schema.example?.parts?.[0]?.values || {}),
    ...patchValues,
  };
  return generate(schema, cytoGen, cs);
}

function refsForSchema(sc) {
  return sc.fields
    .filter((f) => f.reference)
    .map((f) => ({
      field: f,
      label: f.label || f.id,
      ref: f.reference,
      photoCount: (f.reference.groups || []).reduce((n, g) => n + (g.images?.length || 0), 0),
    }));
}

function makeDomHelper() {
  const dom = new JSDOM('<!doctype html><html><body><div id="drawer"></div></body></html>');
  const doc = dom.window.document;
  const el = (tag, attrs = {}, ...children) => {
    const node = doc.createElement(tag);
    for (const [k, val] of Object.entries(attrs)) {
      if (k === 'class') node.className = val;
      else if (k === 'text') node.textContent = val;
      else if (k.startsWith('on') && typeof val === 'function') node.addEventListener(k.slice(2), val);
      else if (val !== undefined && val !== null && val !== false) node.setAttribute(k, val === true ? '' : val);
    }
    for (const ch of children.flat()) {
      if (ch !== null && ch !== undefined && ch !== false) {
        node.append(typeof ch === 'string' ? doc.createTextNode(ch) : ch);
      }
    }
    return node;
  };
  return { doc, el, container: doc.getElementById('drawer') };
}

function assertValidSchemaPatch(schema, patch, contextLabel) {
  assert.ok(patch && typeof patch === 'object', `${contextLabel}: patch must be an object`);
  const byId = new Map(schema.fields.map((f) => [f.id, f]));
  for (const [fid, val] of Object.entries(patch)) {
    assert.ok(ALLOWED_PATCH_FIELDS.has(fid), `${contextLabel}: field "${fid}" must be in allowed diagnostic/ancillary schema fields`);
    const field = byId.get(fid);
    assert.ok(field, `${contextLabel}: "${fid}" must exist on ${schema.id}`);
    if (field.type === 'select' && Array.isArray(field.options)) {
      assert.ok(
        field.options.includes(val),
        `${contextLabel}: value "${val}" is not a valid option for ${schema.id}.${fid}`
      );
    } else if (field.type === 'multiselect' && Array.isArray(field.options)) {
      assert.ok(Array.isArray(val), `${contextLabel}: ${fid} patch must be an array`);
      for (const item of val) {
        assert.ok(
          field.options.includes(item),
          `${contextLabel}: multiselect value "${item}" is not a valid option for ${schema.id}.${fid}`
        );
      }
    } else if (field.type === 'textarea' || field.type === 'text') {
      assert.equal(typeof val, 'string', `${contextLabel}: ${fid} must be a string`);
    }
  }
}

test('fnaalgo: zero-DOM module and strict British-English source audit', () => {
  const algoSrc = fs.readFileSync(path.join(root, 'src/fnaalgo.js'), 'utf8');
  assert.doesNotMatch(algoSrc, /\b(?:document|window)\b/, 'src/fnaalgo.js must have zero global document/window references');

  const usSpellingRe = /\b(tumors?|hemosiderin|characterize[sd]?|hyalinized|necrotizing|hemorrhag\w*|mucocele|centers\b|color\b|gray\b|hybridization|artifacts?\b|favors?\b|favored\b|polariz\w*|leukocytes?\b|fibers\b)\b/i;
  assert.doesNotMatch(algoSrc, usSpellingRe, 'src/fnaalgo.js uses strict British English throughout');

  assert.deepEqual(FNA_ALGO_TEMPLATE_IDS, ['thyroid_fna', 'salivary_fna']);
  assert.equal(fnaAlgoSupported('thyroid_fna'), true);
  assert.equal(fnaAlgoSupported(thySchema), true);
  assert.equal(fnaAlgoSupported('salivary_fna'), true);
  assert.equal(fnaAlgoSupported(salSchema), true);
  assert.equal(fnaAlgoSupported('lymph_node_fna'), false);
});

test('toggleCellBlockIhcPatch & toggleCellBlockSpecialStainPatch: round-trip formatting, custom text preservation, and single-paragraph cytology.js output without double periods', () => {
  // 1. Build multi-marker British-English IHC clause from empty ancillary
  let v = { ancillary: '' };
  v = toggleCellBlockIhcPatch(v, 'TTF-1', 'pos', { cellNoun: 'follicular cells' });
  assert.equal(
    v.ancillary,
    'Immunostaining on the cell block shows the follicular cells to be positive for TTF-1'
  );

  v = toggleCellBlockIhcPatch(v, 'PAX8', 'pos', { cellNoun: 'follicular cells' });
  v = toggleCellBlockIhcPatch(v, 'calcitonin', 'neg', { cellNoun: 'follicular cells' });
  assert.equal(
    v.ancillary,
    'Immunostaining on the cell block shows the follicular cells to be positive for TTF-1 and PAX8 and negative for calcitonin'
  );

  // 2. Switch PAX8 from pos -> focal, add Thyroglobulin pos, preserving noun when omitted
  v = toggleCellBlockIhcPatch(v, 'PAX8', 'focal');
  v = toggleCellBlockIhcPatch(v, 'Thyroglobulin', 'pos');
  assert.equal(
    v.ancillary,
    'Immunostaining on the cell block shows the follicular cells to be positive for TTF-1 and Thyroglobulin, focally positive for PAX8 and negative for calcitonin'
  );

  const parsed = parseCellBlockIhc(v);
  assert.equal(parsed.cellNoun, 'follicular cells');
  assert.deepEqual(parsed.pos, ['TTF-1', 'Thyroglobulin']);
  assert.deepEqual(parsed.focal, ['PAX8']);
  assert.deepEqual(parsed.neg, ['calcitonin']);

  // 3. Explicit clear ('') and toggle-off on same state
  v = toggleCellBlockIhcPatch(v, 'PAX8', '');
  assert.equal(
    v.ancillary,
    'Immunostaining on the cell block shows the follicular cells to be positive for TTF-1 and Thyroglobulin and negative for calcitonin'
  );
  v = toggleCellBlockIhcPatch(v, 'Calcitonin', 'neg'); // case-insensitive toggle-off
  v = toggleCellBlockIhcPatch(v, 'TTF-1', 'pos');
  v = toggleCellBlockIhcPatch(v, 'Thyroglobulin', 'pos');
  assert.equal(v.ancillary, '');

  // 4. Preserve leading & trailing custom sentences (including abbreviations and clone tokens) + special stains
  let customV = {
    ancillary: 'Needle-wash calcitonin (e.g. immunoassay) is markedly elevated. Flow cytometry is not indicated.',
  };
  customV = toggleCellBlockIhcPatch(customV, 'Calcitonin', 'pos', { cellNoun: 'tumour cells' });
  customV = toggleCellBlockIhcPatch(customV, 'mCEA', 'pos', { cellNoun: 'tumour cells' });
  customV = toggleCellBlockIhcPatch(customV, 'CAM 5.2', 'pos', { cellNoun: 'tumour cells' });
  customV = toggleCellBlockIhcPatch(customV, 'Thyroglobulin', 'neg', { cellNoun: 'tumour cells' });
  customV = toggleCellBlockSpecialStainPatch(customV, 'Congo red', 'pos');

  assert.match(customV.ancillary, /Needle-wash calcitonin \(e\.g\. immunoassay\) is markedly elevated/);
  assert.match(customV.ancillary, /Flow cytometry is not indicated/);
  assert.match(
    customV.ancillary,
    /Immunostaining on the cell block shows the tumour cells to be positive for Calcitonin, mCEA and CAM 5\.2 and negative for Thyroglobulin/
  );
  assert.match(customV.ancillary, /Congo red special stain on the cell block shows apple-green birefringence under polarised light/);

  // 5. Verify full report generation via generators/cytology.js produces a single microscopy paragraph without ".."
  const mtcOut = runCytoCase(thySchema, {
    category: 'VI. Malignant',
    malignantDx: 'Medullary thyroid carcinoma',
    features: ['Plasmacytoid cells with salt-and-pepper chromatin', 'Amyloid'],
    ancillary: customV.ancillary,
  });
  assert.equal(mtcOut.issues.filter((i) => i.level === 'error').length, 0);
  assert.ok(!mtcOut.microscopy.includes('\n'), 'cytology microscopy remains a single paragraph');
  assert.doesNotMatch(mtcOut.microscopy, /\.\./, 'no double periods in microscopy');
  assert.match(
    mtcOut.microscopy,
    /Congo red special stain on the cell block shows apple-green birefringence under polarised light\. Features are those of medullary thyroid carcinoma\./
  );

  // Removing all generated IHC and special stain restores custom sentences intact
  customV = toggleCellBlockSpecialStainPatch(customV, 'Congo red', '');
  customV = toggleCellBlockIhcPatch(customV, 'Calcitonin', '');
  customV = toggleCellBlockIhcPatch(customV, 'mCEA', '');
  customV = toggleCellBlockIhcPatch(customV, 'CAM 5.2', '');
  customV = toggleCellBlockIhcPatch(customV, 'Thyroglobulin', '');
  assert.equal(
    customV.ancillary,
    'Needle-wash calcitonin (e.g. immunoassay) is markedly elevated. Flow cytometry is not indicated'
  );
});

test('thyroid_fna: Bethesda 2023 3 adequacy exception rules, Hashimoto Hurthle trap, 2-arm AUS, and NIFTP exclusion gate', () => {
  // 4 exact Funnel gate IDs
  const base = deriveThyroidFna(thySchema.example.parts[0].values);
  assert.deepEqual(
    base.funnelSteps.map((s) => s.id),
    [
      'bethesda_adequacy_exceptions',
      'colloid_architecture_oncocytic',
      'nuclear_aus2023_niftp',
      'thyroid_cellblock_rom',
    ]
  );
  assert.ok(base.funnelSteps.every((s) => s.state === 'settled'));
  assert.equal(base.rom, '4% (2-7%)');

  // Adequacy Exception 1: Abundant / watery colloid overrides <6x10 follicular groups -> II. Benign (Colloid nodule)
  const colloidConflict = deriveThyroidFna({
    smearsAir: '2',
    adequacy: 'Inadequate',
    inadequacyReason: 'Fewer than six groups of ten follicular cells',
    category: 'I. Nondiagnostic',
    features: ['Abundant colloid', 'Watery colloid'],
  });
  assert.equal(colloidConflict.adequacyException, 'colloid_override');
  assert.equal(colloidConflict.funnelSteps[0].state, 'next');
  const colloidFix = colloidConflict.funnelSteps[0].quickPills.find((p) => p.id === 'fix_bethesda_colloid_exception');
  assert.ok(colloidFix, 'Gate 1 offers 1-click colloid exception fix pill');
  assert.deepEqual(colloidFix.patch, {
    adequacy: 'Adequate',
    category: 'II. Benign',
    benignDx: 'Colloid nodule',
  });

  // Adequacy Exception 2: Lymphocytic / granulomatous thyroiditis overrides 6x10 follicular minimum -> II. Benign
  const thyrConflict = deriveThyroidFna({
    smearsAir: '2',
    adequacy: 'Inadequate',
    inadequacyReason: 'Fewer than six groups of ten follicular cells',
    category: 'I. Nondiagnostic',
    features: ['Lymphocytes'],
  });
  assert.equal(thyrConflict.adequacyException, 'thyroiditis_override');
  const thyrFix = thyrConflict.funnelSteps[0].quickPills.find((p) => p.id === 'fix_bethesda_thyroiditis_exception');
  assert.ok(thyrFix);
  assert.deepEqual(thyrFix.patch, {
    adequacy: 'Adequate',
    category: 'II. Benign',
    benignDx: 'Lymphocytic (Hashimoto) thyroiditis',
  });

  // Adequacy Exception 3: Any cytological atypia precludes I. Nondiagnostic -> >= III. AUS
  const atypiaConflict = deriveThyroidFna({
    smearsAir: '1',
    adequacy: 'Inadequate',
    inadequacyReason: 'Cyst fluid only',
    category: 'I. Nondiagnostic',
    features: ['Haemosiderin-laden macrophages', 'Nuclear grooves'],
  });
  assert.equal(atypiaConflict.adequacyException, 'atypia_override');
  const atypiaFix = atypiaConflict.funnelSteps[0].quickPills.find((p) => p.id === 'fix_bethesda_atypia_exception');
  assert.ok(atypiaFix);
  assert.equal(atypiaFix.patch.adequacy, 'Adequate');
  assert.equal(atypiaFix.patch.category, 'III. Atypia of undetermined significance');
  assert.equal(atypiaFix.patch.ausSubtype, 'Nuclear atypia');

  // Hashimoto Hurthle metaplasia trap vs pure Oncocytic follicular neoplasm
  const hashimotoTrap = deriveThyroidFna({
    smearsAir: '2',
    adequacy: 'Adequate',
    category: 'IV. Follicular neoplasm',
    fnSubtype: 'Oncocytic follicular neoplasm',
    features: ['Oncocytic (Hurthle) cells', 'Lymphocytes'],
  });
  assert.equal(hashimotoTrap.oncocyticHashimotoTrap, true);
  assert.equal(hashimotoTrap.derivedCategory, 'II. Benign');
  assert.equal(hashimotoTrap.derivedPatch.benignDx, 'Lymphocytic (Hashimoto) thyroiditis');

  const pureOncocytic = deriveThyroidFna({
    smearsAir: '2',
    adequacy: 'Adequate',
    category: 'IV. Follicular neoplasm',
    fnSubtype: 'Oncocytic follicular neoplasm',
    features: ['Oncocytic (Hurthle) cells', 'Scant colloid'],
  });
  assert.equal(pureOncocytic.oncocyticHashimotoTrap, false);
  assert.equal(pureOncocytic.derivedCategory, 'IV. Follicular neoplasm');
  assert.equal(pureOncocytic.derivedPatch.fnSubtype, 'Oncocytic follicular neoplasm');

  // Bethesda 2023 2-arm AUS: Nuclear atypia vs Other (architectural atypia)
  const ausNuclear = deriveThyroidFna({
    smearsAir: '2',
    adequacy: 'Adequate',
    category: 'III. Atypia of undetermined significance',
    ausSubtype: 'Nuclear atypia',
    features: ['Follicular cells in flat sheets', 'Nuclear enlargement and pallor'],
  });
  assert.equal(ausNuclear.derivedCategory, 'III. Atypia of undetermined significance');
  assert.equal(ausNuclear.derivedPatch.ausSubtype, 'Nuclear atypia');
  assert.match(ausNuclear.funnelSteps[2].summary, /28\u201330% ROM/);

  const ausArch = deriveThyroidFna({
    smearsAir: '2',
    adequacy: 'Adequate, limited by low cellularity',
    category: 'III. Atypia of undetermined significance',
    ausSubtype: 'Other (architectural atypia)',
    features: ['Microfollicles', 'Scant colloid'],
  });
  assert.equal(ausArch.derivedCategory, 'III. Atypia of undetermined significance');
  assert.equal(ausArch.derivedPatch.ausSubtype, 'Other (architectural atypia)');
  assert.match(ausArch.funnelSteps[2].summary, /15% ROM/);

  // NIFTP Exclusion Gate: microfollicles + mild nuclear pallor/grooves -> IV NIFTP cannot be excluded
  const niftpFit = deriveThyroidFna({
    smearsAir: '2',
    adequacy: 'Adequate',
    category: 'IV. Follicular neoplasm',
    fnSubtype: 'Follicular neoplasm',
    features: ['Microfollicles', 'Scant colloid', 'Nuclear enlargement and pallor', 'Nuclear grooves'],
  });
  assert.equal(niftpFit.hasNiftpExcluder, false);
  assert.equal(niftpFit.derivedCategory, 'IV. Follicular neoplasm');
  assert.equal(
    niftpFit.derivedPatch.fnSubtype,
    'Follicular neoplasm with nuclear features suggestive of papillary carcinoma (NIFTP cannot be excluded)'
  );

  // Adding Papillary architecture or Psammoma bodies EXCLUDES NIFTP -> VI. Malignant (PTC)
  const niftpExcluded = deriveThyroidFna({
    smearsAir: '2',
    adequacy: 'Adequate',
    category: 'IV. Follicular neoplasm',
    fnSubtype: 'Follicular neoplasm with nuclear features suggestive of papillary carcinoma (NIFTP cannot be excluded)',
    features: ['Microfollicles', 'Scant colloid', 'Nuclear enlargement and pallor', 'Nuclear grooves', 'Papillary architecture', 'Psammoma bodies'],
  });
  assert.equal(niftpExcluded.hasNiftpExcluder, true);
  assert.equal(niftpExcluded.derivedCategory, 'VI. Malignant');
  assert.equal(niftpExcluded.derivedPatch.malignantDx, 'Papillary thyroid carcinoma');
  assert.equal(niftpExcluded.funnelSteps[2].state, 'next', 'NIFTP excluder on Bethesda IV NIFTP flags unsettled conflict');
});

test('thyroid_fna: all 5 Matrix groups (>=18 cards) resolve Atlas targets, validate patches against thyroid_fna.json, and generate clean reports', () => {
  const thyRefs = refsForSchema(thySchema);
  assert.deepEqual(
    THYROID_FNA_MATRIX_GROUPS.map((g) => g.id),
    [
      'benign_thyroiditis',
      'aus_follicular_niftp',
      'oncocytic_parathyroid',
      'papillary_spectrum',
      'medullary_highgrade_other',
    ]
  );

  // Verify Gate 1 atlasTarget resolves cleanly
  const d0 = deriveThyroidFna(thySchema.example.parts[0].values);
  for (const step of d0.funnelSteps) {
    const stepHit = resolveAtlasTarget(step.atlasTarget, thyRefs);
    assert.ok(stepHit && stepHit.count >= 1, `Thyroid ${step.id} atlasTarget resolves to >= 1 plate`);
    for (const qp of step.quickPills || []) {
      assertValidSchemaPatch(thySchema, qp.patch, `Thyroid ${step.id}.${qp.id}`);
    }
  }

  let totalCards = 0;
  for (const grp of THYROID_FNA_MATRIX_GROUPS) {
    const cards = buildThyroidFnaMatrixCards(grp.id, thySchema.example.parts[0].values);
    assert.ok(cards.length >= 3, `${grp.id} has >= 3 cards`);
    totalCards += cards.length;

    for (const card of cards) {
      assert.ok(card.criteria.length >= 3, `${card.entity} has >= 3 live criteria`);
      for (const crit of card.criteria) {
        assert.ok([-1, 0, 1].includes(crit.state), `${card.entity} criterion "${crit.label}" state in {-1, 0, 1}`);
      }
      const atlasHit = resolveAtlasTarget(card.atlasTarget, thyRefs);
      assert.ok(atlasHit && atlasHit.count >= 1, `${card.entity} atlasTarget resolves to >= 1 plate`);
      assertValidSchemaPatch(thySchema, card.choosePatch, `Thyroid card "${card.entity}"`);

      // Applying card.choosePatch makes that card selected and generates 0 errors
      const patchedValues = {
        ...thySchema.example.parts[0].values,
        features: [],
        bethesdaFeatures: [],
        ...card.choosePatch,
      };
      const afterCards = buildThyroidFnaMatrixCards(grp.id, patchedValues);
      const matchingAfter = afterCards.find((c) => c.entity === card.entity);
      assert.equal(matchingAfter.isSelected, true, `Applying choosePatch selects "${card.entity}"`);

      const rep = runCytoCase(thySchema, card.choosePatch);
      const errs = rep.issues.filter((i) => i.level === 'error');
      assert.deepEqual(errs, [], `${card.entity} generates 0 validation errors`);
    }
  }
  assert.ok(totalCards >= 18, `expected >= 18 Thyroid FNA Matrix cards, got ${totalCards}`);
});

test('salivary_fna: Milan 2023 mucinous-cyst I->III/IVb override, normal-acini rule, hyaline-globule & Warthin vs oncocytic SUMP gates', () => {
  const base = deriveSalivaryFna(salSchema.example.parts[0].values);
  assert.deepEqual(
    base.funnelSteps.map((s) => s.id),
    [
      'milan_adequacy_cyst_override',
      'milan_matrix_background',
      'milan_sump_highgrade',
      'milan_cellblock_rom',
    ]
  );
  assert.ok(base.funnelSteps.every((s) => s.state === 'settled'));
  assert.equal(base.rom, 'less than 3%');

  // 1. Milan 2023 Mucinous-Cyst Override: I. Non-diagnostic + Mucinous background / Mucous cells -> conflict + 1-click upgrade
  const mucinConflict = deriveSalivaryFna({
    smearsAir: '2',
    adequacy: 'Inadequate',
    inadequacyReason: 'Non-mucinous cyst contents only',
    category: 'I. Non-diagnostic',
    features: ['Mucinous background', 'Cystic debris'],
  });
  assert.equal(mucinConflict.milanAdequacyConflict, 'mucinous_cyst_override');
  assert.equal(mucinConflict.funnelSteps[0].state, 'next');
  assert.match(mucinConflict.funnelSteps[0].summary, /NEVER I\. Non-diagnostic/);
  const fixAus = mucinConflict.funnelSteps[0].quickPills.find((p) => p.id === 'fix_milan_mucinous_iii');
  const fixIvb = mucinConflict.funnelSteps[0].quickPills.find((p) => p.id === 'fix_milan_mucinous_ivb');
  assert.ok(fixAus && fixIvb, 'Gate 1 offers 1-click Milan III AUS and Milan IVb Low-grade mucinous SUMP upgrade pills');
  assert.deepEqual(fixAus.patch, {
    adequacy: 'Adequate, limited by low cellularity',
    category: 'III. Atypia of undetermined significance',
  });
  assert.deepEqual(fixIvb.patch, {
    adequacy: 'Adequate, limited by low cellularity',
    category: 'IVb. Salivary gland neoplasm of uncertain malignant potential',
    sumpDx: 'Low grade mucinous neoplasm',
  });

  // 2. Non-mucinous cyst & Normal acinar tissue only in a discrete mass -> valid Milan I
  const nonMucCyst = deriveSalivaryFna({
    smearsAir: '2',
    adequacy: 'Inadequate',
    inadequacyReason: 'Non-mucinous cyst contents only',
    category: 'I. Non-diagnostic',
    features: ['Cystic debris'],
  });
  assert.equal(nonMucCyst.milanAdequacyConflict, '');
  assert.equal(nonMucCyst.funnelSteps[0].state, 'settled');

  const normalAciniWarning = deriveSalivaryFna({
    smearsAir: '2',
    adequacy: 'Adequate',
    category: 'II. Non-neoplastic',
    nonNeoplasticDx: 'Normal salivary gland tissue',
    features: ['Acinar cells'],
  });
  assert.equal(normalAciniWarning.milanAdequacyConflict, 'normal_acini_discrete_mass_warning');
  assert.ok(normalAciniWarning.funnelSteps[0].quickPills.some((p) => p.id === 'fix_milan_normal_acini_nd'));

  // 3. Hyaline-globule differential: Basaloid SUMP -> Adenoid cystic carcinoma (CD117+/p63+/p40+) vs BCA (Beta-catenin+) vs PAC (p63+/p40-)
  const basaloidSump = deriveSalivaryFna({
    smearsAir: '2',
    adequacy: 'Adequate',
    category: 'IVb. Salivary gland neoplasm of uncertain malignant potential',
    sumpDx: 'Cellular basaloid neoplasm',
    features: ['Basaloid cells with hyaline globules'],
  });
  assert.equal(basaloidSump.derivedCategory, 'IVb. Salivary gland neoplasm of uncertain malignant potential');
  assert.equal(basaloidSump.derivedPatch.sumpDx, 'Cellular basaloid neoplasm');

  const adccIhc = deriveSalivaryFna({
    smearsAir: '2',
    cellBlock: '1',
    adequacy: 'Adequate',
    category: 'IVb. Salivary gland neoplasm of uncertain malignant potential',
    sumpDx: 'Cellular basaloid neoplasm',
    features: ['Basaloid cells with hyaline globules'],
    ancillary: 'Immunostaining on the cell block shows the epithelial cells to be positive for CD117, p63, p40 and SOX10 and negative for Beta-catenin',
  });
  assert.equal(adccIhc.derivedCategory, 'VI. Malignant');
  assert.equal(adccIhc.derivedPatch.malignantDx, 'Adenoid cystic carcinoma');

  const bcaIhc = deriveSalivaryFna({
    smearsAir: '2',
    cellBlock: '1',
    adequacy: 'Adequate',
    category: 'IVb. Salivary gland neoplasm of uncertain malignant potential',
    sumpDx: 'Cellular basaloid neoplasm',
    features: ['Basaloid cells with hyaline globules'],
    ancillary: 'Immunostaining on the cell block shows the epithelial cells to be positive for Beta-catenin and p63',
  });
  assert.equal(bcaIhc.derivedCategory, 'IVa. Benign neoplasm');
  assert.equal(bcaIhc.derivedPatch.benignNeoplasmDx, 'Basal cell adenoma');

  const pacPearl = deriveSalivaryFna({
    smearsAir: '2',
    cellBlock: '1',
    adequacy: 'Adequate',
    category: 'IVb. Salivary gland neoplasm of uncertain malignant potential',
    sumpDx: 'Cellular basaloid neoplasm',
    features: ['Basaloid cells with hyaline globules'],
    ancillary: 'Immunostaining on the cell block shows the epithelial cells to be positive for p63 and S100 and negative for p40',
  });
  assert.equal(pacPearl.p63PosP40Neg, true);
  assert.match(pacPearl.funnelSteps[3].summary, /p63\+\/p40\u2212/);

  // 4. Warthin triad (IVa) vs pure oncocytic sheets without lymphoid background (IVb Cellular oncocytic SUMP)
  const warthin = deriveSalivaryFna({
    smearsAir: '2',
    adequacy: 'Adequate',
    category: 'IVa. Benign neoplasm',
    benignNeoplasmDx: 'Warthin tumour',
    features: ['Oncocytic cells in flat sheets', 'Polymorphous lymphoid background', 'Cystic debris'],
  });
  assert.equal(warthin.derivedCategory, 'IVa. Benign neoplasm');
  assert.equal(warthin.derivedPatch.benignNeoplasmDx, 'Warthin tumour');

  const oncocyticSump = deriveSalivaryFna({
    smearsAir: '2',
    adequacy: 'Adequate',
    category: 'IVa. Benign neoplasm',
    benignNeoplasmDx: 'Warthin tumour',
    features: ['Oncocytic cells in flat sheets'],
  });
  assert.equal(oncocyticSump.derivedCategory, 'IVb. Salivary gland neoplasm of uncertain malignant potential');
  assert.equal(oncocyticSump.derivedPatch.sumpDx, 'Cellular oncocytic / oncocytoid neoplasm');
  assert.match(oncocyticSump.funnelSteps[1].summary, /Warthin check/);
});

test('salivary_fna: all 5 Matrix groups (>=18 cards) resolve Atlas targets, keep British prose + exact schema patches, and generate clean reports', () => {
  const salRefs = refsForSchema(salSchema);
  assert.deepEqual(
    SALIVARY_FNA_MATRIX_GROUPS.map((g) => g.id),
    [
      'non_neoplastic_cyst',
      'matrix_basaloid',
      'oncocytic_myoep_clear',
      'mucinous_acinar_secretory',
      'highgrade_lymphoma_met',
    ]
  );

  const d0 = deriveSalivaryFna(salSchema.example.parts[0].values);
  for (const step of d0.funnelSteps) {
    const stepHit = resolveAtlasTarget(step.atlasTarget, salRefs);
    assert.ok(stepHit && stepHit.count >= 1, `Salivary ${step.id} atlasTarget resolves to >= 1 plate`);
    for (const qp of step.quickPills || []) {
      assertValidSchemaPatch(salSchema, qp.patch, `Salivary ${step.id}.${qp.id}`);
    }
  }

  let totalCards = 0;
  let foundMucocoeleCard = false;
  for (const grp of SALIVARY_FNA_MATRIX_GROUPS) {
    const cards = buildSalivaryFnaMatrixCards(grp.id, salSchema.example.parts[0].values);
    assert.ok(cards.length >= 4, `${grp.id} has >= 4 cards`);
    totalCards += cards.length;

    for (const card of cards) {
      assert.ok(card.criteria.length >= 3, `${card.entity} has >= 3 live criteria`);
      for (const crit of card.criteria) {
        assert.ok([-1, 0, 1].includes(crit.state), `${card.entity} criterion "${crit.label}" state in {-1, 0, 1}`);
      }
      const atlasHit = resolveAtlasTarget(card.atlasTarget, salRefs);
      assert.ok(atlasHit && atlasHit.count >= 1, `${card.entity} atlasTarget resolves to >= 1 plate`);
      assertValidSchemaPatch(salSchema, card.choosePatch, `Salivary card "${card.entity}"`);

      if (/Mucocoele/i.test(card.entity)) {
        foundMucocoeleCard = true;
        assert.equal(card.entity, 'Mucocoele / mucus retention cyst');
        assert.equal(card.choosePatch.nonNeoplasticDx, 'Mucocele / mucus retention cyst');
      }

      const patchedValues = {
        ...salSchema.example.parts[0].values,
        features: [],
        milanFeatures: [],
        ...card.choosePatch,
      };
      const afterCards = buildSalivaryFnaMatrixCards(grp.id, patchedValues);
      const matchingAfter = afterCards.find((c) => c.entity === card.entity);
      assert.equal(matchingAfter.isSelected, true, `Applying choosePatch selects "${card.entity}"`);

      const rep = runCytoCase(salSchema, card.choosePatch);
      const errs = rep.issues.filter((i) => i.level === 'error');
      assert.deepEqual(errs, [], `${card.entity} generates 0 validation errors`);
    }
  }
  assert.equal(foundMucocoeleCard, true, 'Mucocoele card uses British prose and exact stored schema option');
  assert.ok(totalCards >= 18, `expected >= 18 Salivary FNA Matrix cards, got ${totalCards}`);
});

test('QMH HOSPITAL_IHC_INVENTORY & COMMON_SPECIAL_STAINS grounding for every Gate 4 pill and Queue Hold recommendation', () => {
  // Audit every Gate 4 pill label stain name and every Queue Hold branch across both templates
  const thyScenarios = [
    { category: 'VI. Malignant', malignantDx: 'Medullary thyroid carcinoma', features: ['Amyloid'] },
    { category: 'VI. Malignant', malignantDx: 'Anaplastic thyroid carcinoma', features: ['Marked pleomorphism', 'Necrosis'] },
    { category: 'VI. Malignant', malignantDx: 'Lymphoma', features: ['Lymphocytes'] },
    { category: 'VI. Malignant', malignantDx: 'Metastatic carcinoma', features: ['Marked pleomorphism'] },
    { category: 'IV. Follicular neoplasm', fnSubtype: 'Oncocytic follicular neoplasm', features: ['Oncocytic (Hurthle) cells'] },
    { category: 'V. Suspicious for malignancy', suspSubtype: 'Papillary thyroid carcinoma', features: ['Nuclear grooves'] },
  ];

  const expectedThyGate4Stains = [
    'TTF-1', 'PAX8', 'Thyroglobulin', 'Calcitonin', 'mCEA', 'Chromogranin A',
    'PTH', 'GATA3', 'BRAF V600E', 'Ki-67', 'CD20', 'CD3',
  ];
  for (const m of expectedThyGate4Stains) {
    const hit = findHospitalStain(m);
    assert.ok(hit && !hit.isControl, `${m} exists in QMH HOSPITAL_IHC_INVENTORY`);
    assert.equal(hit.displayName, m, `${m} is an exact QMH displayName`);
  }

  for (const sc of thyScenarios) {
    const d = deriveThyroidFna(sc);
    for (const m of d.recommendedIhc) {
      const hit = findHospitalStain(m);
      assert.ok(hit && hit.displayName === m, `Thyroid recommendedIhc "${m}" is an exact QMH displayName`);
    }
    for (const sp of d.recommendedSpecial) {
      assert.ok(SPECIAL_NAMES.has(sp), `Thyroid recommendedSpecial "${sp}" is in COMMON_SPECIAL_STAINS`);
    }
  }

  const expectedSalGate4Stains = [
    'DOG1', 'SOX10', 'S100', 'Pan-TRK', 'GCDFP-15', 'p63', 'p40',
    'AR', 'HER2', 'CD117', 'Beta-catenin', 'SMA', 'Calponin', 'Ki-67',
  ];
  for (const m of expectedSalGate4Stains) {
    const hit = findHospitalStain(m);
    assert.ok(hit && !hit.isControl, `${m} exists in QMH HOSPITAL_IHC_INVENTORY`);
    assert.equal(hit.displayName, m, `${m} is an exact QMH displayName`);
  }

  const salScenarios = [
    { category: 'IVb. Salivary gland neoplasm of uncertain malignant potential', sumpDx: 'Cellular basaloid neoplasm', features: ['Basaloid cells with hyaline globules'] },
    { category: 'VI. Malignant', malignantDx: 'Acinic cell carcinoma', features: ['Acinar cells'] },
    { category: 'VI. Malignant', malignantDx: 'Salivary duct carcinoma', features: ['Marked pleomorphism', 'Necrosis'] },
    { category: 'IVb. Salivary gland neoplasm of uncertain malignant potential', sumpDx: 'Low grade mucinous neoplasm', features: ['Mucinous background'] },
    { category: 'IVb. Salivary gland neoplasm of uncertain malignant potential', sumpDx: 'Cellular oncocytic / oncocytoid neoplasm', features: ['Oncocytic cells in flat sheets'] },
    { category: 'IVb. Salivary gland neoplasm of uncertain malignant potential', sumpDx: 'Cellular neoplasm with clear cell features', features: ['Myoepithelial cells'] },
    { category: 'V. Suspicious for malignancy', suspDx: 'Lymphoma', features: ['Lymphocytes'] },
  ];

  for (const sc of salScenarios) {
    const d = deriveSalivaryFna(sc);
    for (const m of d.recommendedIhc) {
      const hit = findHospitalStain(m);
      assert.ok(hit && hit.displayName === m, `Salivary recommendedIhc "${m}" is an exact QMH displayName`);
    }
    for (const sp of d.recommendedSpecial) {
      assert.ok(SPECIAL_NAMES.has(sp), `Salivary recommendedSpecial "${sp}" is in COMMON_SPECIAL_STAINS`);
    }
  }
});

test('Layout-B JSDOM drawer interactions for BOTH thyroid_fna and salivary_fna (Funnel quickPills, Matrix Choose entity + is-selected, View plates, Queue Hold)', () => {
  // ---------- 1. Thyroid FNA Drawer ----------
  const thyDom = makeDomHelper();
  const thyRefs = refsForSchema(thySchema);
  const thyPart = {
    label: 'A',
    values: {
      ...thySchema.example.parts[0].values,
      category: 'VI. Malignant',
      malignantDx: 'Medullary thyroid carcinoma',
      features: ['Plasmacytoid cells with salt-and-pepper chromatin', 'Amyloid'],
      ancillary: '',
    },
  };
  const thyDrawerState = { tab: 'funnel', fromTab: 'funnel', matrixGroup: '' };
  const thyView = buildThyroidFnaAlgoView(thyPart.values, thyDrawerState);
  assert.equal(thyView.badge, 'Bethesda 2023 Thyroid FNA');
  assert.equal(thyView.activeMatrixGroup, 'medullary_highgrade_other');

  let openedThyAtlas = null;
  let queuedThyHold = null;

  const rerenderThy = () => renderThyroidFnaAlgoDrawer(thyDom.container, {
    el: thyDom.el,
    part: thyPart,
    schema: thySchema,
    allRefs: thyRefs,
    drawerState: thyDrawerState,
    onSelectTab: (tabId) => { thyDrawerState.tab = tabId; rerenderThy(); },
    onSelectMatrixGroup: (gid) => { thyDrawerState.matrixGroup = gid; rerenderThy(); },
    onOpenAtlasTarget: (hit, from) => { openedThyAtlas = { hit, from }; },
    onSetField: (fid, val) => { thyPart.values = { ...thyPart.values, [fid]: val }; rerenderThy(); },
    onApplyPatch: (patch) => { thyPart.values = { ...thyPart.values, ...patch }; rerenderThy(); },
    onQueueHold: (hold, rawD) => { queuedThyHold = { hold, rawD }; },
  });

  rerenderThy();

  assert.equal(thyDom.container.querySelectorAll('.cns-step-card').length, 4);
  assert.equal(thyDom.container.querySelector('.cns-algo-badge').textContent, 'Bethesda 2023 Thyroid FNA');

  // Gate 3 renders all 6 Bethesda category quickField buttons
  assert.equal(thyDom.container.querySelectorAll('[data-quick-field="category"]').length, 6);

  // Click Calcitonin + and Congo red + in Gate 4
  const calcBtn = [...thyDom.container.querySelectorAll('.cns-quick-pill')].find((b) => b.textContent === 'Calcitonin +');
  assert.ok(calcBtn, 'Gate 4 renders Calcitonin + quickPill');
  calcBtn.click();
  assert.equal(
    thyPart.values.ancillary,
    'Immunostaining on the cell block shows the tumour cells to be positive for Calcitonin'
  );

  // Queue Hold button queues remaining QMH MTC stains & Congo red
  const thyHoldBtn = thyDom.container.querySelector('#btn-cns-queue-hold');
  assert.ok(thyHoldBtn, 'Queue Hold rendered for unrecorded MTC stains');
  thyHoldBtn.click();
  assert.ok(queuedThyHold.hold.recommendedIhc.includes('mCEA'));
  assert.ok(!queuedThyHold.hold.recommendedIhc.includes('Calcitonin'), 'already-recorded Calcitonin excluded from Hold order');
  assert.deepEqual(queuedThyHold.hold.recommendedSpecial, ['Congo red']);

  // Click View plates on Funnel
  thyDom.container.querySelector('.cns-plate-pill').click();
  assert.equal(openedThyAtlas.from, 'funnel');
  assert.ok(openedThyAtlas.hit.count >= 1);

  // Switch to Matrix tab -> switch to papillary_spectrum -> click Choose entity on PTC -> verify is-selected
  thyDom.container.querySelector('[data-algo-tab="matrix"]').click();
  thyDom.container.querySelector('[data-matrix-family="papillary_spectrum"]').click();
  const ptcCard = thyDom.container.querySelector('.cns-matrix-card[data-entity="Papillary thyroid carcinoma (Bethesda VI)"]');
  assert.ok(ptcCard, 'Papillary thyroid carcinoma card rendered');
  ptcCard.querySelector('.cns-plate-pill').click();
  assert.equal(openedThyAtlas.from, 'matrix');
  assert.equal(openedThyAtlas.hit.count, 5);

  ptcCard.querySelector('.cns-choose-entity').click();
  assert.equal(thyPart.values.category, 'VI. Malignant');
  assert.equal(thyPart.values.malignantDx, 'Papillary thyroid carcinoma');
  const ptcCardAfter = thyDom.container.querySelector('.cns-matrix-card[data-entity="Papillary thyroid carcinoma (Bethesda VI)"]');
  assert.ok(ptcCardAfter.classList.contains('is-selected'));
  assert.equal(ptcCardAfter.querySelector('.cns-choose-entity').textContent, '\u2713 Active entity');

  // ---------- 2. Salivary FNA Drawer ----------
  const salDom = makeDomHelper();
  const salRefs = refsForSchema(salSchema);
  const salPart = {
    label: 'A',
    values: {
      ...salSchema.example.parts[0].values,
      adequacy: 'Inadequate',
      inadequacyReason: 'Non-mucinous cyst contents only',
      category: 'I. Non-diagnostic',
      features: ['Mucinous background', 'Cystic debris'],
      milanFeatures: [],
      ancillary: '',
    },
  };
  const salDrawerState = { tab: 'funnel', fromTab: 'funnel', matrixGroup: '' };
  const salView = buildSalivaryFnaAlgoView(salPart.values, salDrawerState);
  assert.equal(salView.badge, 'Milan 2nd Ed. Salivary FNA');

  let openedSalAtlas = null;
  let queuedSalHold = null;

  const rerenderSal = () => renderSalivaryFnaAlgoDrawer(salDom.container, {
    el: salDom.el,
    part: salPart,
    schema: salSchema,
    allRefs: salRefs,
    drawerState: salDrawerState,
    onSelectTab: (tabId) => { salDrawerState.tab = tabId; rerenderSal(); },
    onSelectMatrixGroup: (gid) => { salDrawerState.matrixGroup = gid; rerenderSal(); },
    onOpenAtlasTarget: (hit, from) => { openedSalAtlas = { hit, from }; },
    onSetField: (fid, val) => { salPart.values = { ...salPart.values, [fid]: val }; rerenderSal(); },
    onApplyPatch: (patch) => { salPart.values = { ...salPart.values, ...patch }; rerenderSal(); },
    onQueueHold: (hold, rawD) => { queuedSalHold = { hold, rawD }; },
  });

  rerenderSal();

  assert.equal(salDom.container.querySelectorAll('.cns-step-card').length, 4);
  assert.equal(salDom.container.querySelector('.cns-algo-badge').textContent, 'Milan 2nd Ed. Salivary FNA');

  // Gate 3 renders <select data-quick-field="category"> for 7 Milan categories
  assert.equal(salDom.container.querySelector('select[data-quick-field="category"]').options.length, 7);

  // Click 1-click mucinous-cyst override pill in Gate 1
  const mucFixBtn = salDom.container.querySelector('[data-quick-pill="fix_milan_mucinous_iii"]');
  assert.ok(mucFixBtn, 'Gate 1 renders 1-click mucinous-cyst -> Milan III upgrade pill');
  mucFixBtn.click();
  assert.equal(salPart.values.category, 'III. Atypia of undetermined significance');
  assert.equal(salPart.values.adequacy, 'Adequate, limited by low cellularity');

  // Click Pan-TRK + and DOG1 - sequentially in Gate 4
  const panTrkBtn = [...salDom.container.querySelectorAll('.cns-quick-pill')].find((b) => b.textContent === 'Pan-TRK +');
  panTrkBtn.click();
  const dog1NegBtn = [...salDom.container.querySelectorAll('.cns-quick-pill')].find((b) => b.textContent === 'DOG1 \u2212');
  dog1NegBtn.click();
  assert.equal(
    salPart.values.ancillary,
    'Immunostaining on the cell block shows the epithelial cells to be positive for Pan-TRK and negative for DOG1'
  );

  // Apply derived Milan tier pill in Gate 3 -> upgrades to VI. Malignant — Secretory carcinoma
  const applyMilanBtn = salDom.container.querySelector('[data-quick-pill="apply_derived_milan"]');
  applyMilanBtn.click();
  assert.equal(salPart.values.category, 'VI. Malignant');
  assert.equal(salPart.values.malignantDx, 'Secretory carcinoma');

  // Queue Hold queues remaining QMH Secretory panel (SOX10, S100, GCDFP-15) + PAS-D + ETV6::NTRK3 NGS
  const salHoldBtn = salDom.container.querySelector('#btn-cns-queue-hold');
  assert.ok(salHoldBtn);
  salHoldBtn.click();
  assert.ok(queuedSalHold.hold.recommendedIhc.includes('S100'));
  assert.ok(!queuedSalHold.hold.recommendedIhc.includes('Pan-TRK'));
  assert.ok(!queuedSalHold.hold.recommendedIhc.includes('DOG1'));
  assert.deepEqual(queuedSalHold.hold.recommendedSpecial, ['PAS-D']);
  assert.ok(queuedSalHold.hold.recommendedMol.some((m) => /ETV6::NTRK3/.test(m)));

  // Switch to Matrix tab -> matrix_basaloid -> click View plates & Choose entity on Adenoid cystic carcinoma
  salDom.container.querySelector('[data-algo-tab="matrix"]').click();
  salDom.container.querySelector('[data-matrix-family="matrix_basaloid"]').click();
  const adccCard = salDom.container.querySelector('.cns-matrix-card[data-entity="Adenoid cystic carcinoma (Milan VI)"]');
  assert.ok(adccCard);
  adccCard.querySelector('.cns-plate-pill').click();
  assert.equal(openedSalAtlas.from, 'matrix');
  assert.equal(openedSalAtlas.hit.count, 2);

  adccCard.querySelector('.cns-choose-entity').click();
  assert.equal(salPart.values.category, 'VI. Malignant');
  assert.equal(salPart.values.malignantDx, 'Adenoid cystic carcinoma');
  const adccCardAfter = salDom.container.querySelector('.cns-matrix-card[data-entity="Adenoid cystic carcinoma (Milan VI)"]');
  assert.ok(adccCardAfter.classList.contains('is-selected'));
  assert.equal(adccCardAfter.querySelector('.cns-choose-entity').textContent, '\u2713 Active entity');
});
