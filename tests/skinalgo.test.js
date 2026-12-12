import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { loadAll } from '../src/registry.js';
import { createCase, generate } from '../src/engine.js';
import { COMMON_SPECIAL_STAINS } from '../src/holdstains.js';
import { HOSPITAL_IHC_INVENTORY } from '../src/ihcinventory.js';
import { GVHD, NSA, DIF_DEFINES } from '../generators/skin_inflammatory.js';
import {
  SKIN_TEMPLATE_ID,
  SKIN_PATTERNS,
  DX_BY_PATTERN,
  SKIN_MATRIX_GROUPS,
  skinAlgoSupported,
  toggleArrayItemPatch,
  buildPatternSwitchPatch,
  deriveRecommendedStains,
  buildSkinMatrixCards,
  deriveSkinInflammatory,
  buildSkinAlgoView,
  renderSkinAlgoDrawer,
  resolveAtlasTarget,
} from '../src/skinalgo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const skinAlgoSrc = fs.readFileSync(path.join(here, '..', 'src', 'skinalgo.js'), 'utf8');

const registry = await loadAll();
const skinTpl = registry.skin_inflammatory;
const schema = skinTpl.schema;

const allRefs = schema.fields
  .filter((f) => f.reference)
  .map((f) => ({
    field: f,
    label: f.label || f.id,
    ref: f.reference,
    photoCount: (f.reference.groups || []).reduce((n, g) => n + (g.images?.length || 0), 0),
  }));

const CANONICAL_SPECIAL_NAMES = new Set(COMMON_SPECIAL_STAINS.map((s) => s.name));
const CANONICAL_QMH_IHC_NAMES = new Set(
  HOSPITAL_IHC_INVENTORY.filter((s) => !s.isControl).map((s) => s.displayName)
);

function assertValidSchemaPatch(patch, contextLabel = '') {
  assert.ok(patch && typeof patch === 'object', `expected patch object (${contextLabel})`);
  const fieldsById = new Map(schema.fields.map((f) => [f.id, f]));
  for (const [fid, val] of Object.entries(patch)) {
    const field = fieldsById.get(fid);
    assert.ok(field, `unknown field "${fid}" in patch (${contextLabel})`);
    if (field.type === 'multiselect') {
      assert.ok(Array.isArray(val), `expected array for multiselect "${fid}" (${contextLabel})`);
      for (const item of val) {
        assert.ok(
          field.options.includes(item),
          `invalid multiselect option "${item}" on "${fid}" (${contextLabel})`
        );
      }
    } else if (field.type === 'checkbox') {
      assert.equal(typeof val, 'boolean', `expected boolean for checkbox "${fid}" (${contextLabel})`);
    } else if (Array.isArray(field.options)) {
      assert.ok(
        field.options.includes(val),
        `invalid select option "${val}" on "${fid}" (${contextLabel})`
      );
    }
  }
}

test('src/skinalgo.js is a pure zero-DOM British-English ES module synced with skin_inflammatory schema', () => {
  assert.equal(SKIN_TEMPLATE_ID, 'skin_inflammatory');
  assert.equal(skinAlgoSupported(schema), true);
  assert.equal(skinAlgoSupported('skin_inflammatory'), true);
  assert.equal(skinAlgoSupported('liver_biopsy'), false);
  assert.equal(allRefs.length, 8, 'expected all 8 illustrated reference galleries in skin_inflammatory');

  // Zero global document / window references in src/skinalgo.js
  assert.doesNotMatch(skinAlgoSrc, /\b(?:document|window)\b/);

  // British English prose check (no American spellings in UI prose/rules)
  assert.doesNotMatch(
    skinAlgoSrc,
    /\b(?:edema|hemorrhage|hemosiderin|polarized|characterized|homogenized|necrotizing|morphea|seborrheic|tumor|caliber|oriented)\b/i
  );
  for (const britishTerm of ['oedema', 'haemosiderin', 'characterises', 'homogenised', 'non-necrotising', 'morphoea', 'seborrhoeic', 'calibre', 'orientated']) {
    assert.match(skinAlgoSrc, new RegExp(britishTerm, 'i'), `expected British spelling "${britishTerm}"`);
  }

  // DX_BY_PATTERN matches schema.fields dx.optionsByField.map byte-for-byte
  const dxField = schema.fields.find((f) => f.id === 'dx');
  assert.deepEqual(DX_BY_PATTERN, dxField.optionsByField.map);
  assert.deepEqual(SKIN_PATTERNS, schema.fields.find((f) => f.id === 'pattern').options);

  // toggleArrayItemPatch supports both call signatures
  assert.deepEqual(
    toggleArrayItemPatch({ featSpongiotic: ['Parakeratosis'] }, 'featSpongiotic', 'Spongiotic vesicles'),
    { featSpongiotic: ['Parakeratosis', 'Spongiotic vesicles'] }
  );
  assert.deepEqual(
    toggleArrayItemPatch({ featSpongiotic: ['Parakeratosis', 'Spongiotic vesicles'] }, 'featSpongiotic', 'Spongiotic vesicles'),
    { featSpongiotic: ['Parakeratosis'] }
  );
  assert.deepEqual(
    toggleArrayItemPatch('organisms', ['Gram', 'Grocott'], ['Gram']),
    { organisms: ['Gram', 'Grocott'] }
  );
});

test('Gate 1 evaluates biopsy depth conflicts, companion DIF receipt, and atomic pattern-switch quickPills', () => {
  // Panniculitis lacking subcutis stays unsettled on Gate 1
  const shallowPan = deriveSkinInflammatory({
    pattern: 'Panniculitis',
    dx: 'Erythema nodosum',
    depth: 'Reticular dermis',
  }, schema);
  assert.equal(shallowPan.sampling.missingSubcutisForPanniculitis, true);
  assert.equal(shallowPan.sampling.hasDepthConflict, true);
  assert.equal(shallowPan.funnelSteps[0].state, 'next');

  // Medium-vessel cPAN lacking subcutis flags deep-vessel depth conflict
  const shallowCpan = deriveSkinInflammatory({
    pattern: 'Vasculitis',
    dx: 'Cutaneous polyarteritis nodosa',
    vessels: 'Medium-sized vessels at the dermal-subcutaneous junction',
    depth: 'Reticular dermis',
  }, schema);
  assert.equal(shallowCpan.sampling.missingSubcutisForDeepVessels, true);
  assert.equal(shallowCpan.funnelSteps[0].state, 'next');

  // Shave biopsy reaching superficial dermis notes dermal limitation
  const shaveLupus = deriveSkinInflammatory({
    procedure: 'Shave biopsy',
    depth: 'Superficial dermis',
    pattern: 'Interface (vacuolar)',
    dx: 'Cutaneous lupus erythematosus',
  }, schema);
  assert.equal(shaveLupus.sampling.superficialShaveLimit, true);
  assert.match(shaveLupus.funnelSteps[0].summary, /limits evaluation/i);

  // Companion DIF specimen received in Michel's medium settles Gate 1
  const withDif = deriveSkinInflammatory({
    procedure: 'Punch biopsy',
    depth: 'Subcutis',
    difReceived: "Received in Michel's medium",
    pattern: 'Vesiculobullous',
    dx: 'Bullous pemphigoid',
  }, schema);
  assert.equal(withDif.sampling.hasDifSpecimen, true);
  assert.equal(withDif.funnelSteps[0].state, 'settled');
  assert.equal(withDif.funnelSteps[0].quickField, 'pattern');
  assert.equal(withDif.funnelSteps[0].alwaysShowQuickField, true);

  // Atomic pattern-switch quickPills reset stale cross-pattern dx and incompatible Perivascular infiltrate
  for (const pat of SKIN_PATTERNS) {
    const patch = buildPatternSwitchPatch(
      { pattern: 'Interface (lichenoid)', dx: 'Lichen planus', infiltrate: 'Band-like' },
      pat
    );
    assert.equal(patch.pattern, pat);
    assert.equal(patch.dx, DX_BY_PATTERN[pat]?.[0] || 'Spongiotic dermatitis');
    if (pat === 'Perivascular') {
      assert.equal(patch.infiltrate, 'Superficial perivascular');
    }
    assertValidSchemaPatch(patch, `pattern switch -> ${pat}`);
  }
});

test('Gate 2 adapts dynamically across all 14 reaction patterns including NIH 2014 / Auto-Lerner GVHD', () => {
  // 1. Spongiotic
  const spong = deriveSkinInflammatory({ pattern: 'Spongiotic' }, schema);
  const spongG2 = spong.funnelSteps[1];
  assert.equal(spongG2.quickField, 'spongiosis');
  for (const lbl of [
    '+ Eosinophilic spongiosis',
    '+ Mounds of parakeratosis & RBCs',
    '+ Spongiotic vesicles',
    '+ Thick-walled papillary vessels & haemosiderin',
  ]) {
    const pill = spongG2.quickPills.find((p) => p.label === lbl);
    assert.ok(pill, `missing Spongiotic quickPill "${lbl}"`);
    assertValidSchemaPatch(pill.patch, lbl);
  }

  // 2. Psoriasiform
  const psor = deriveSkinInflammatory({ pattern: 'Psoriasiform' }, schema);
  const psorG2 = psor.funnelSteps[1];
  assert.equal(psorG2.quickField, 'acanthosis');
  for (const lbl of ['Psoriasis profile', 'LSC profile', 'PRP checkerboard']) {
    const pill = psorG2.quickPills.find((p) => p.label === lbl);
    assert.ok(pill, `missing Psoriasiform quickPill "${lbl}"`);
    assertValidSchemaPatch(pill.patch, lbl);
  }

  // 3. Interface (vacuolar)
  const vac = deriveSkinInflammatory({ pattern: 'Interface (vacuolar)' }, schema);
  for (const lbl of ['EM / SJS-TEN', 'Lupus / Dermatomyositis', 'Drug / Fixed drug']) {
    const pill = vac.funnelSteps[1].quickPills.find((p) => p.label === lbl);
    assert.ok(pill, `missing Vacuolar quickPill "${lbl}"`);
    assertValidSchemaPatch(pill.patch, lbl);
  }

  // 4. Interface (lichenoid) + parakeratosis/eosinophil conflict check on LP
  const lpConflict = deriveSkinInflammatory({
    pattern: 'Interface (lichenoid)',
    dx: 'Lichen planus',
    featLichenoid: ['Focal parakeratosis'],
    cells: ['Lymphocytes', 'Eosinophils'],
  }, schema);
  assert.equal(lpConflict.funnelSteps[1].state, 'next');
  for (const lbl of ['Lichen planus', '+ Focal parakeratosis + Eosinophils', '+ Solar elastosis', 'Lichen planopilaris']) {
    const pill = lpConflict.funnelSteps[1].quickPills.find((p) => p.label === lbl);
    assert.ok(pill, `missing Lichenoid quickPill "${lbl}"`);
    assertValidSchemaPatch(pill.patch, lbl);
  }

  // 5. Perivascular
  const pv = deriveSkinInflammatory({ pattern: 'Perivascular' }, schema);
  assert.equal(pv.funnelSteps[1].quickField, 'infiltrate');
  for (const lbl of ['Arthropod bite', 'Urticaria', 'Pigmented purpuric dermatosis']) {
    const pill = pv.funnelSteps[1].quickPills.find((p) => p.label === lbl);
    assert.ok(pill, `missing Perivascular quickPill "${lbl}"`);
    assertValidSchemaPatch(pill.patch, lbl);
  }

  // 6. Vasculitis
  const vasc = deriveSkinInflammatory({ pattern: 'Vasculitis' }, schema);
  assert.equal(vasc.funnelSteps[1].quickField, 'vessels');
  assert.deepEqual(vasc.funnelSteps[1].atlasTarget, { fieldId: 'vessels', groupHeading: 'Superficial dermal small vessels' });
  for (const lbl of ['Small-vessel LCV', 'Medium-vessel cPAN', 'Livedoid / Occlusive vasculopathy', 'Calciphylaxis']) {
    const pill = vasc.funnelSteps[1].quickPills.find((p) => p.label === lbl);
    assert.ok(pill, `missing Vasculitis quickPill "${lbl}"`);
    assertValidSchemaPatch(pill.patch, lbl);
  }

  // 7. Vesiculobullous Split-Level x Blister Cell Gate
  const vb = deriveSkinInflammatory({ pattern: 'Vesiculobullous', blisterLevel: 'Suprabasal' }, schema);
  assert.equal(vb.funnelSteps[1].quickField, 'blisterLevel');
  assert.deepEqual(vb.funnelSteps[1].atlasTarget, { fieldId: 'blisterLevel', groupHeading: 'Suprabasal' });
  assert.equal(vb.funnelSteps[1].quickPills.length, 6);

  // 8. Granulomatous 6-Subtype Gate
  const gran = deriveSkinInflammatory({ pattern: 'Granulomatous', granulomaType: 'Palisading' }, schema);
  assert.equal(gran.funnelSteps[1].quickField, 'granulomaType');
  assert.deepEqual(gran.funnelSteps[1].atlasTarget, { fieldId: 'granulomaType', groupHeading: 'Palisading' });

  // 9. Panniculitis Septal vs Lobular x Vasculitis Gate ('Septal and lobular' -> 'Septal' atlas fallback)
  const panMixed = deriveSkinInflammatory({ pattern: 'Panniculitis', compartment: 'Septal and lobular' }, schema);
  assert.equal(panMixed.funnelSteps[1].quickField, 'compartment');
  assert.deepEqual(panMixed.funnelSteps[1].atlasTarget, { fieldId: 'compartment', groupHeading: 'Septal' });
  const panHit = resolveAtlasTarget(panMixed.funnelSteps[1].atlasTarget, allRefs);
  assert.ok(panHit && panHit.count > 0 && typeof panHit.groupIdx === 'number');

  // 10. Sclerosing, 11. Folliculitis, 12. Neutrophilic dermatosis, 14. No significant abnormality
  const scl = deriveSkinInflammatory({ pattern: 'Sclerosing' }, schema);
  assert.equal(scl.funnelSteps[1].quickPills.length, 2);

  const folMissing = deriveSkinInflammatory({ pattern: 'Folliculitis', dx: 'Pityrosporum folliculitis', featFollicular: [] }, schema);
  assert.equal(folMissing.funnelSteps[1].state, 'next');

  const neut = deriveSkinInflammatory({ pattern: 'Neutrophilic dermatosis' }, schema);
  assert.equal(neut.funnelSteps[1].quickPills.length, 2);

  const nsa = deriveSkinInflammatory({ pattern: NSA }, schema);
  assert.equal(nsa.funnelSteps[1].state, 'settled');
  assert.match(nsa.funnelSteps[1].rule, /PAS-D.*Alcian blue.*Congo red/i);

  // 13. Graft-versus-host disease: NIH 2014 + Auto-Lerner + manual conflict sync pill + acute vs chronic atlasTarget
  const agvhdConflict = deriveSkinInflammatory({
    pattern: GVHD,
    nih: 'Likely GVHD',
    gvhdPhase: 'Acute',
    gvhdFeatures: ['Basal vacuolar change', 'Apoptotic keratinocytes in the basal layer'],
    lerner: 'III', // conflicts with auto grade II
  }, schema);
  assert.equal(agvhdConflict.gvhd.autoLerner, 'II');
  assert.equal(agvhdConflict.gvhd.lernerConflict, true);
  assert.equal(agvhdConflict.hasOverride, true);
  assert.deepEqual(agvhdConflict.clearPatch, { lerner: 'Auto' });
  assert.equal(agvhdConflict.funnelSteps[1].atlasTarget.fieldId, 'lerner');
  const syncPill = agvhdConflict.funnelSteps[1].quickPills.find((p) => p.id === 'gvhd-sync-lerner');
  assert.ok(syncPill, 'expected 1-click Lerner sync quickPill');
  assert.deepEqual(syncPill.patch, { lerner: 'Auto' });

  const cgvhd = deriveSkinInflammatory({
    pattern: GVHD,
    nih: 'Likely GVHD',
    gvhdPhase: 'Chronic, morphoea-like',
    gvhdFeatures: ['Sclerosis of the reticular dermis'],
  }, schema);
  assert.deepEqual(cgvhd.funnelSteps[1].atlasTarget, { fieldId: 'nih', groupHeading: 'Categories' });
});

test('Gate 3 DIF confirmation upgrades printed diagnosis wording and validates all 8 DIF/PASD quickPills', () => {
  const cs = createCase(schema, 1);
  cs.parts[0].values = {
    ...cs.parts[0].values,
    specimenName: 'right thigh',
    pattern: 'Vesiculobullous',
    dx: 'Bullous pemphigoid',
    blisterLevel: 'Subepidermal',
    blisterContent: 'Eosinophils',
  };

  // Before DIF: Gate 3 is unsettled, extraReasons queues Direct immunofluorescence, report prints "in keeping with"
  const preDif = deriveSkinInflammatory(cs.parts[0].values, schema);
  assert.equal(preDif.funnelSteps[2].state, 'next');
  assert.equal(preDif.dif.isConfirmed, false);
  assert.deepEqual(preDif.extraReasons, ['Direct immunofluorescence']);
  assert.match(generate(schema, skinTpl.generator, cs).diagnosis, /in keeping with BULLOUS PEMPHIGOID$/);

  const g3Pills = preDif.funnelSteps[2].quickPills;
  for (const expectedLabel of [
    'DIF: Linear IgG+C3 BMZ [BP/EBA]',
    'DIF: Intercellular IgG+C3 [Pemphigus]',
    'DIF: Granular papillary IgA [DH]',
    'DIF: Linear IgA BMZ',
    'DIF: Vascular IgA+C3',
    'DIF: Lupus band',
    'DIF: Negative',
    'PASD: Negative',
  ]) {
    const pill = g3Pills.find((p) => p.label === expectedLabel);
    assert.ok(pill, `missing Gate 3 quickPill "${expectedLabel}"`);
    assertValidSchemaPatch(pill.patch, expectedLabel);
  }

  // Apply confirmatory BP DIF pill -> settles Gate 3, clears DIF hold reason, and upgrades report to standalone BULLOUS PEMPHIGOID
  const bpPill = g3Pills.find((p) => p.label === 'DIF: Linear IgG+C3 BMZ [BP/EBA]');
  Object.assign(cs.parts[0].values, bpPill.patch);
  const postDif = deriveSkinInflammatory(cs.parts[0].values, schema);
  assert.equal(postDif.dif.isConfirmed, true);
  assert.equal(postDif.funnelSteps[2].state, 'settled');
  assert.deepEqual(postDif.extraReasons, []);
  assert.equal(
    generate(schema, skinTpl.generator, cs).diagnosis,
    'SKIN, right thigh, punch biopsy - BULLOUS PEMPHIGOID'
  );

  // Discordant DIF pattern keeps Gate 3 unsettled
  const discordant = deriveSkinInflammatory({
    ...cs.parts[0].values,
    dif: 'Positive',
    difPattern: 'Granular IgA in the dermal papillae',
  }, schema);
  assert.equal(discordant.dif.hasMismatch, true);
  assert.equal(discordant.funnelSteps[2].state, 'next');

  // Verify every DIF_DEFINES disease upgrades when confirmed
  for (const [disease, deposit] of Object.entries(DIF_DEFINES)) {
    const pat = disease === 'IgA vasculitis' ? 'Vasculitis' : 'Vesiculobullous';
    const d = deriveSkinInflammatory({
      pattern: pat,
      dx: disease,
      dif: 'Positive',
      difPattern: deposit,
    }, schema);
    assert.equal(d.dif.isConfirmed, true, `${disease} should confirm with ${deposit}`);
    assert.doesNotMatch(d.diagnosisLine, /in keeping with/i);
  }
});

test('all 6 SKIN_MATRIX_GROUPS (41 cards), Funnel atlasTargets, schema patches, and QMH stain names validate cleanly', () => {
  assert.equal(SKIN_MATRIX_GROUPS.length, 6);
  assert.deepEqual(
    SKIN_MATRIX_GROUPS.map((g) => g.id),
    ['epidermal', 'interface_gvhd', 'vesiculobullous', 'vascular_neutrophilic', 'granuloma_sclerosing', 'panniculitis']
  );

  const allCards = buildSkinMatrixCards('all', {}, schema);
  assert.equal(allCards.length, 41);

  for (const card of allCards) {
    const hit = resolveAtlasTarget(card.atlasTarget, allRefs);
    assert.ok(
      hit && hit.count > 0 && typeof hit.groupIdx === 'number',
      `card "${card.entity}" atlasTarget ${JSON.stringify(card.atlasTarget)} failed to resolve to a numbered plate group`
    );
    assertValidSchemaPatch(card.choosePatch, `matrix card "${card.entity}"`);
    assert.ok(Array.isArray(card.criteria) && card.criteria.length >= 3, `card "${card.entity}" needs >=3 criteria`);
  }

  // Verify structural sub-selectors on key matrix choosePatches
  assert.equal(allCards.find((c) => c.entity === 'Erythema nodosum').choosePatch.compartment, 'Septal');
  assert.equal(allCards.find((c) => c.entity === 'Lupus panniculitis').choosePatch.compartment, 'Lobular');
  assert.equal(allCards.find((c) => c.entity === 'Granuloma annulare').choosePatch.granulomaType, 'Palisading');
  assert.equal(allCards.find((c) => c.entity === 'Pemphigus vulgaris').choosePatch.blisterLevel, 'Suprabasal');
  assert.equal(allCards.find((c) => c.entity === 'Pemphigus foliaceus').choosePatch.blisterLevel, 'Subcorneal');
  assert.equal(allCards.find((c) => c.entity === 'Cutaneous polyarteritis nodosa').choosePatch.vessels, 'Medium-sized vessels at the dermal-subcutaneous junction');

  // Walk all 14 pattern branches + clinically indicated special/IHC triggers
  const branchSamples = [
    { pattern: 'Spongiotic', featSpongiotic: ['Haemosiderin-laden macrophages'] },
    { pattern: 'Psoriasiform', dx: 'Psoriasis' },
    { pattern: 'Interface (vacuolar)', dx: 'Cutaneous lupus erythematosus' },
    { pattern: 'Interface (vacuolar)', dx: 'Pityriasis lichenoides' },
    { pattern: 'Interface (lichenoid)', dx: 'Lichen planus', certainty: 'Consistent with' },
    { pattern: 'Perivascular', dx: 'Pigmented purpuric dermatosis' },
    { pattern: 'Vasculitis', dx: 'IgA vasculitis' },
    { pattern: 'Vasculitis', dx: 'Calciphylaxis', featVasculitis: ['Mural calcification', 'Intraluminal thrombi'] },
    { pattern: 'Vesiculobullous', dx: 'Bullous pemphigoid' },
    { pattern: 'Vesiculobullous', blisterLevel: 'Intraepidermal' },
    { pattern: 'Granulomatous', dx: 'Granuloma annulare', granulomaType: 'Palisading' },
    { pattern: 'Granulomatous', granulomaType: 'Suppurative' },
    { pattern: 'Panniculitis', dx: 'Lupus panniculitis', compartment: 'Lobular' },
    { pattern: 'Sclerosing', dx: 'Morphoea', differential: 'IgG4-related sclerosing disease' },
    { pattern: 'Folliculitis', dx: 'Folliculitis', featFollicular: ['Neutrophils in the follicle'] },
    { pattern: 'Neutrophilic dermatosis', dx: 'Sweet syndrome' },
    { pattern: GVHD, gvhdPhase: 'Acute', differential: 'CMV viral exanthem and Langerhans cell histiocytosis' },
    { pattern: NSA },
  ];

  for (const sample of branchSamples) {
    const view = buildSkinAlgoView(sample, {}, schema);
    assert.equal(view.funnelSteps.length, 3);
    for (const st of view.funnelSteps) {
      if (st.atlasTarget) {
        const hit = resolveAtlasTarget(st.atlasTarget, allRefs);
        assert.ok(
          hit && hit.count > 0,
          `step "${st.id}" (${sample.pattern}) atlasTarget ${JSON.stringify(st.atlasTarget)} failed to resolve`
        );
        if (!(st.id === 'sampling_pattern' && sample.pattern === NSA)) {
          assert.equal(
            typeof hit.groupIdx,
            'number',
            `step "${st.id}" (${sample.pattern}) expected numbered groupIdx, got ${hit.groupIdx}`
          );
        }
      }
      for (const qp of st.quickPills || []) {
        assertValidSchemaPatch(qp.patch, `step "${st.id}" pill "${qp.label}"`);
      }
    }
    if (view.footer.hasOverride) {
      assertValidSchemaPatch(view.footer.clearPatch, `clearPatch (${sample.pattern})`);
    }
    for (const sp of view.footer.holdAction.recommendedSpecial) {
      assert.ok(CANONICAL_SPECIAL_NAMES.has(sp), `non-canonical special stain "${sp}"`);
    }
    for (const ihc of view.footer.holdAction.recommendedIhc) {
      assert.ok(CANONICAL_QMH_IHC_NAMES.has(ihc), `non-canonical QMH IHC stain "${ihc}"`);
    }
  }

  // Verify specific Queue Hold triggers
  const calcStains = deriveRecommendedStains({ pattern: 'Vasculitis', dx: 'Calciphylaxis', featVasculitis: ['Mural calcification'] }, schema);
  assert.ok(calcStains.recommendedSpecial.includes('Von Kossa'));

  const ppdStains = deriveRecommendedStains({ pattern: 'Perivascular', dx: 'Pigmented purpuric dermatosis' }, schema);
  assert.ok(ppdStains.recommendedSpecial.includes('Perls Prussian blue'));

  const hsvStains = deriveRecommendedStains({ pattern: 'Vesiculobullous', blisterLevel: 'Intraepidermal' }, schema);
  assert.ok(hsvStains.recommendedIhc.includes('HSV'));
  assert.deepEqual(hsvStains.extraReasons, ['Direct immunofluorescence']);

  const igaStains = deriveRecommendedStains({ pattern: 'Vasculitis', dx: 'IgA vasculitis', dif: 'Not performed' }, schema);
  assert.deepEqual(igaStains.extraReasons, ['Direct immunofluorescence']);

  const lupusStains = deriveRecommendedStains({ pattern: 'Interface (vacuolar)', dx: 'Cutaneous lupus erythematosus', dif: 'Not performed' }, schema);
  assert.ok(lupusStains.recommendedSpecial.includes('Alcian blue'));
  assert.deepEqual(lupusStains.extraReasons, ['Direct immunofluorescence']);
});

test('Layout-B renderSkinAlgoDrawer renders Funnel, Matrix, View plates (N) ->, override reset, and Queue Hold in JSDOM', () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="drawer"></div></body></html>');
  const doc = dom.window.document;
  const el = (tag, attrs = {}, ...children) => {
    const node = doc.createElement(tag);
    for (const [k, val] of Object.entries(attrs)) {
      if (k === 'class') node.className = val;
      else if (k === 'text') node.textContent = val;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), val);
      else if (val !== undefined && val !== null && val !== false) node.setAttribute(k, val === true ? '' : val);
    }
    for (const ch of children.flat()) {
      if (ch !== null && ch !== undefined && ch !== false) {
        node.append(typeof ch === 'string' ? doc.createTextNode(ch) : ch);
      }
    }
    return node;
  };

  const cs = createCase(schema, 1);
  const part = cs.parts[0];
  part.values = {
    ...part.values,
    specimenName: 'left shin',
    pattern: 'Vasculitis',
    dx: 'IgA vasculitis',
    certainty: 'Suggestive of',
  };

  const drawerState = { tab: 'funnel', fromTab: 'funnel', matrixGroup: '' };
  let openedAtlas = null;
  let queuedHold = null;
  let selectedGroup = null;
  let chosenCard = null;
  const container = doc.getElementById('drawer');

  const rerender = () => renderSkinAlgoDrawer(container, {
    el,
    part,
    schema,
    allRefs,
    drawerState,
    onSelectTab: (nextTab) => { drawerState.tab = nextTab; rerender(); },
    onOpenAtlasTarget: (hit, from) => { openedAtlas = { hit, from }; },
    onSelectMatrixGroup: (grpId) => {
      selectedGroup = grpId;
      drawerState.matrixGroup = grpId;
      rerender();
    },
    onSetField: (fid, val) => {
      part.values[fid] = val;
      rerender();
    },
    onApplyPatch: (patch) => {
      Object.assign(part.values, patch);
      rerender();
    },
    onChooseMatrixCard: (card) => {
      chosenCard = card;
      Object.assign(part.values, card.choosePatch);
      rerender();
    },
    onClearOverrides: (clearPatch) => {
      if (clearPatch) Object.assign(part.values, clearPatch);
      rerender();
    },
    onQueueHold: (hold, rawD) => {
      queuedHold = { hold, rawD };
    },
  });

  rerender();

  // Funnel renders 3 step cards, View plates (N) -> button, Auto-derive override reset, and Queue Hold
  assert.equal(container.querySelectorAll('.cns-step-card').length, 3);
  const plateBtn = container.querySelector('.cns-plate-pill');
  assert.ok(plateBtn, 'expected View plates (N) -> pill button');
  plateBtn.click();
  assert.equal(openedAtlas.from, 'funnel');
  assert.ok(openedAtlas.hit.count > 0);

  // Queue Hold queues Direct immunofluorescence for unrecorded IgA vasculitis DIF
  const holdBtn = container.querySelector('#btn-cns-queue-hold');
  assert.ok(holdBtn, 'expected Queue Hold button enabled via extraReasons');
  holdBtn.click();
  assert.deepEqual(queuedHold.hold.extraReasons, ['Direct immunofluorescence']);

  // Click Auto-derive button in sticky footer to reset manual certainty override
  const clearBtn = [...container.querySelectorAll('.cns-drawer-foot-btns button')].find((b) => b.textContent === 'Auto-derive');
  assert.ok(clearBtn, 'expected Auto-derive button for certainty !== "Auto"');
  clearBtn.click();
  assert.equal(part.values.certainty, 'Auto');

  // Click Gate 3 "DIF: Vascular IgA+C3" quickPill -> upgrades IgA vasculitis to standalone diagnosis
  const vascIgaPill = container.querySelector('[data-quick-pill="dif-vascular-iga"]');
  assert.ok(vascIgaPill, 'expected DIF: Vascular IgA+C3 quickPill in DOM');
  vascIgaPill.click();
  assert.equal(part.values.dif, 'Positive');
  assert.equal(part.values.difPattern, 'Perivascular IgA and C3 in superficial dermal vessels');
  assert.equal(
    generate(schema, skinTpl.generator, cs).diagnosis,
    'SKIN, left shin, punch biopsy - IgA VASCULITIS'
  );

  // Switch to Matrix tab, switch group to vesiculobullous, and click Choose entity on Pemphigus vulgaris
  drawerState.tab = 'matrix';
  rerender();
  assert.equal(container.querySelectorAll('[data-matrix-family]').length, 6);

  const vbGroupBtn = container.querySelector('[data-matrix-family="vesiculobullous"]');
  assert.ok(vbGroupBtn);
  vbGroupBtn.click();
  assert.equal(selectedGroup, 'vesiculobullous');
  assert.equal(container.querySelectorAll('.cns-matrix-card').length, 7);

  const pvChooseBtn = container.querySelector('[data-entity="Pemphigus vulgaris"] .cns-choose-entity');
  assert.ok(pvChooseBtn);
  pvChooseBtn.click();
  assert.equal(chosenCard.id, 'vb_pv');
  assert.equal(part.values.pattern, 'Vesiculobullous');
  assert.equal(part.values.dx, 'Pemphigus vulgaris');
  assert.equal(part.values.blisterLevel, 'Suprabasal');
});
