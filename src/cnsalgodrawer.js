/**
 * WHO CNS5 Neuroepithelial Adapter for the shared Layout-B Slide-over Algorithm Drawer (`src/algodrawer.js`).
 */

import {
  CORE_FAMILIES,
  FAMILY_ENTITY_FIELD,
  SIGNOUT_DEFINITIVE,
  SIGNOUT_PRELIM,
  deriveCnsTumour,
  buildDiscriminatorCards,
} from './cnsalgo.js';
import {
  resolveAtlasTarget,
  renderAlgoDrawer,
} from './algodrawer.js';

export { resolveAtlasTarget };

export const SHORT_FAMILY_LABELS = Object.freeze({
  'Adult-type diffuse gliomas': 'Adult diffuse',
  'Paediatric-type diffuse high-grade gliomas': 'Paed HGG',
  'Paediatric-type diffuse low-grade gliomas': 'Paed LGG',
  'Circumscribed astrocytic gliomas': 'Circumscribed',
  'Glioneuronal and neuronal tumours': 'Glioneuronal',
  'Ependymal tumours': 'Ependymal',
  'Choroid plexus tumours': 'Choroid plexus',
  'Embryonal tumours and medulloblastomas': 'Embryonal / MB',
  'Pineal tumours': 'Pineal',
});

export const ENTITY_FIELD_TO_FAMILY = Object.freeze({
  dxAdult: 'Adult-type diffuse gliomas',
  dxPaedHigh: 'Paediatric-type diffuse high-grade gliomas',
  dxPaedLow: 'Paediatric-type diffuse low-grade gliomas',
  dxCircumscribed: 'Circumscribed astrocytic gliomas',
  dxGlioneuronal: 'Glioneuronal and neuronal tumours',
  dxEpendymal: 'Ependymal tumours',
  dxChoroid: 'Choroid plexus tumours',
  dxEmbryonal: 'Embryonal tumours and medulloblastomas',
  dxPineal: 'Pineal tumours',
});

/**
 * Build the normalised `view` model consumed by `renderAlgoDrawer` and the top `.cns-algo-strip`.
 */
export function buildCnsAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveCnsTumour(v);

  const contextPills = [];
  if (d.compartment && d.compartment !== 'Unspecified') contextPills.push(d.compartment);
  const ageStr = String(v.patientAge ?? '').trim();
  if (ageStr) contextPills.push(`${ageStr} yr`);

  const matrixFamily = (drawerState.matrixFamily && CORE_FAMILIES.includes(drawerState.matrixFamily))
    ? drawerState.matrixFamily
    : (CORE_FAMILIES.includes(d.family) ? d.family : 'Adult-type diffuse gliomas');

  const rawCards = matrixFamily === d.family && d.discriminatorCards.length
    ? d.discriminatorCards
    : buildDiscriminatorCards(matrixFamily, v, d.ihc, d.compartment);

  const matrixCards = rawCards.map((card) => {
    const targetFam = ENTITY_FIELD_TO_FAMILY[card.fieldId] || matrixFamily;
    const clearOtherFams = {};
    for (const fid of Object.values(FAMILY_ENTITY_FIELD)) {
      if (fid !== card.fieldId) clearOtherFams[fid] = '';
    }
    return {
      ...card,
      isSelected: d.effectiveEntity === card.entity,
      choosePatch: {
        ...clearOtherFams,
        dxFamily: targetFam,
        [card.fieldId]: card.entity,
      },
    };
  });

  const hasExplicitOverride = Boolean(
    d.explicitEntity
    || (v.histClass && v.histClass !== '' && v.histClass !== 'From the findings')
    || (v.grade && v.grade !== '' && v.grade !== 'From the findings')
  );

  const headlineParts = [];
  if (d.effectiveEntity) headlineParts.push(d.effectiveEntity);
  if (d.effectiveGradeText && d.effectiveGradeText !== 'Not applicable') headlineParts.push(d.effectiveGradeText);

  const clearPatch = { dxOther: '', histClass: 'From the findings', histClassOther: '', grade: 'From the findings', gradeOther: '' };
  for (const fid of Object.values(FAMILY_ENTITY_FIELD)) clearPatch[fid] = '';

  const stripPills = [];
  if (d.effectiveGradeText && d.effectiveGradeText !== 'Not applicable') {
    stripPills.push({ text: d.effectiveGradeText, cls: 'cns-grade-pill' });
  }
  if (d.prelim) {
    stripPills.push({ text: 'Preliminary', cls: 'cns-stage-pill is-prelim' });
  }

  return {
    rawDerivation: d,
    badge: 'WHO CNS5 Algorithm',
    title: d.family || d.rawFamily || 'Neuroepithelial diagnostic funnel',
    contextPills,
    stripAriaLabel: 'WHO CNS5 algorithmic diagnosis summary',
    stripTitle: d.handoff
      ? `${d.rawFamily} \u2014 dedicated template recommended`
      : (d.effectiveEntity || d.family || 'Neuroepithelial tumour (select working family)'),
    stripPills,
    stripNext: d.handoff
      ? d.handoff.reason
      : (d.nextTest ? `Next gate: ${d.nextTest}` : (d.derivationBasis || 'All essential WHO CNS5 gates recorded')),
    handoff: d.handoff ? { ...d.handoff, heading: d.rawFamily } : null,
    funnelSteps: d.funnelSteps,
    matrixGroups: CORE_FAMILIES.map((fam) => ({
      id: fam,
      label: fam,
      shortLabel: SHORT_FAMILY_LABELS[fam] || fam,
      title: fam,
      matched: d.family === fam,
    })),
    activeMatrixGroup: matrixFamily,
    matrixCards,
    footer: {
      eyebrow: d.prelim ? 'Preliminary Layer 1' : 'Derived Integrated Layer 1',
      headline: headlineParts.length ? headlineParts.join(', ') : 'Awaiting working family & findings',
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis || 'All essential WHO CNS5 gates recorded',
      hasOverride: hasExplicitOverride,
      clearLabel: 'Auto-derive',
      clearTitle: 'Reset Layer 1\u20133 manual overrides back to auto-derived findings',
      clearPatch,
      modeToggle: {
        label: d.prelim ? 'Mode: Preliminary' : 'Mode: Definitive',
        title: 'Toggle between Definitive integrated and Preliminary (molecular pending) sign-out register',
        active: d.prelim,
        fieldId: 'signoutStage',
        nextValue: d.prelim ? SIGNOUT_DEFINITIVE : SIGNOUT_PRELIM,
      },
      holdAction: {
        label: '\u25f7 Queue Hold & Prelim',
        title: `Queue recommended QMH IHC (${d.recommendedIhc.join(', ') || 'none'}) & pending molecular (${d.recommendedMol.join(', ') || 'none'}), and switch to Preliminary mode`,
        recommendedIhc: d.recommendedIhc,
        recommendedSpecial: [],
        recommendedMol: d.recommendedMol,
        patchOnHold: {
          signoutStage: SIGNOUT_PRELIM,
          ...((!v.molStatus || v.molStatus === 'Not performed') && d.recommendedMol.length
            ? { molStatus: 'Sent, result pending' }
            : {}),
        },
      },
    },
  };
}

/**
 * Backward-compatible wrapper around `renderAlgoDrawer` for `cns_tumour`.
 */
export function renderCnsAlgoDrawer(container, ctx) {
  const view = buildCnsAlgoView(ctx.part?.values || {}, ctx.drawerState || {});
  return renderAlgoDrawer(container, {
    ...ctx,
    view,
    optionFilter: (field, opt) => {
      if (field.id !== 'dxFamily') return true;
      return opt === '' || CORE_FAMILIES.includes(opt);
    },
    onSelectMatrixGroup: ctx.onSelectMatrixGroup || ctx.onSelectMatrixFamily || (() => {}),
    onChooseMatrixCard: ctx.onChooseMatrixCard || ctx.onChooseMatrixEntity || (() => {}),
    onQueueHold: (_hold, rawD) => {
      if (ctx.onQueueHold) ctx.onQueueHold(_hold, rawD);
      else if (ctx.onQueueHoldAndPrelim) ctx.onQueueHoldAndPrelim(rawD);
    },
  });
}
