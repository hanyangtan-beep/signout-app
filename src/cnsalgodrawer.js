/**
 * Layout-B Slide-over WHO CNS5 Diagnostic Algorithm Drawer (`#cns-algo-drawer`).
 *
 * Docked over the right-hand Report column (closed by default; opened via `Algorithm` / `Alt+A`,
 * dismissed via `Report ×` or `Esc`) so the Histology form in the middle column remains 100%
 * stationary and interactive while walking diagnostic gates, comparing Discriminator Matrix cards,
 * or inspecting Atlas photomicrographs.
 *
 * Strictly zero patient identifiers and zero hidden report mutations — every quick-set button or
 * `Choose entity` action writes transparently to ordinary schema fields via `onSetField` / `onPatchFields`.
 */

import {
  CORE_FAMILIES,
  SIGNOUT_DEFINITIVE,
  SIGNOUT_PRELIM,
  deriveCnsTumour,
  buildDiscriminatorCards,
} from './cnsalgo.js';
import { normMatchText } from './refdrawer.js';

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
 * Resolve an `{ fieldId, groupHeading }` target from `cnsalgo.js` against the template's
 * resolved reference entries (`[{ field, label, ref, photoCount }]`).
 */
export function resolveAtlasTarget(atlasTarget, allRefs = []) {
  if (!atlasTarget?.fieldId || !Array.isArray(allRefs) || !allRefs.length) return null;
  const entry = allRefs.find((r) => r.field.id === atlasTarget.fieldId);
  if (!entry || !entry.ref) return null;
  const groups = Array.isArray(entry.ref.groups) ? entry.ref.groups : [];
  let groupIdx = 'all';
  let count = entry.photoCount || 0;

  if (atlasTarget.groupHeading && groups.length > 0) {
    const targetNorm = normMatchText(atlasTarget.groupHeading);
    const hitIdx = groups.findIndex((g) => {
      const hNorm = normMatchText(g.heading);
      return hNorm === targetNorm || hNorm.includes(targetNorm) || targetNorm.includes(hNorm);
    });
    if (hitIdx >= 0) {
      const grpCount = Array.isArray(groups[hitIdx].images) ? groups[hitIdx].images.length : 0;
      if (grpCount > 0) {
        groupIdx = hitIdx;
        count = grpCount;
      }
    }
  }
  if (count <= 0) return null;
  return {
    fieldId: entry.field.id,
    groupIdx,
    count,
    title: atlasTarget.groupHeading || entry.label || entry.field.id,
  };
}

function shortOptionPillText(raw) {
  const s = String(raw || '').trim();
  if (!s) return 'Auto / Blank';
  return s
    .replace(/\s*\(>10%\s*\/\s*mutant-pattern\)/i, ' (mutant)')
    .replace(/\s*\(complete absence;\s*internal control positive\)/i, '')
    .replace(/\s*\(specify\)$/i, '')
    .replace(/^Combined gain of chromosome 7 and loss of chromosome 10$/i, 'Combined +7/−10')
    .replace(/^Strong diffuse overexpression/i, 'Overexpressed');
}

/**
 * Render the Layout-B Slide-over CNS Algorithm Drawer into `container`.
 */
export function renderCnsAlgoDrawer(container, ctx) {
  const {
    el,
    part,
    schema,
    allRefs = [],
    drawerState,
    optionsForField = (f) => f?.options || [],
    labelForField = (f, v) => String(v ?? ''),
    fieldIsVisible = () => true,
    renderEmbeddedAtlas = () => {},
    onSelectTab = () => {},
    onOpenAtlasTarget = () => {},
    onBackFromAtlas = () => {},
    onSelectMatrixFamily = () => {},
    onSetField = () => {},
    onChooseMatrixEntity = () => {},
    onClearOverrides = () => {},
    onQueueHoldAndPrelim = () => {},
    onUpgradePart = null,
    onJumpToField = () => {},
    onClose = () => {},
  } = ctx;

  const v = part.values || {};
  const d = deriveCnsTumour(v);
  const tab = drawerState.tab === 'matrix' || drawerState.tab === 'plates' ? drawerState.tab : 'funnel';

  const prevBody = container.querySelector('.cns-drawer-body');
  const sameScope = container.dataset.drawerScope === `${part.label}:${tab}`;
  const prevScroll = sameScope && prevBody ? prevBody.scrollTop : 0;
  container.dataset.drawerScope = `${part.label}:${tab}`;

  const totalAtlasPhotos = allRefs.reduce((sum, r) => sum + (r.photoCount || 0), 0);
  const settledSteps = d.funnelSteps.filter((s) => s.state === 'settled').length;
  const totalSteps = d.funnelSteps.length;

  // ---------- 1. Sticky Header ----------
  const compBadges = [
    el('span', { class: 'ref-drawer-badge cns-algo-badge', text: 'WHO CNS5 Algorithm' }),
  ];
  if (d.compartment && d.compartment !== 'Unspecified') {
    compBadges.push(el('span', { class: 'cns-comp-pill', text: d.compartment }));
  }
  const ageStr = String(v.patientAge ?? '').trim();
  if (ageStr) {
    compBadges.push(el('span', { class: 'cns-comp-pill', text: `${ageStr} yr` }));
  }
  compBadges.push(el('span', { class: 'ref-drawer-never', text: 'Never printed' }));

  const closeBtn = el('button', {
    type: 'button',
    class: 'btn ghost small ref-drawer-close',
    id: 'btn-cns-algo-close',
    title: 'Return to Live Report (Esc)',
    'aria-label': 'Close WHO CNS5 Algorithm drawer and return to Report',
    text: 'Report \u00d7',
    onclick: () => onClose(),
  });

  const headTop = el('div', { class: 'ref-drawer-head-top' },
    el('div', { class: 'ref-drawer-titles' },
      el('div', { class: 'ref-drawer-eyebrow' }, ...compBadges),
      el('h3', {
        class: 'ref-drawer-title',
        text: d.family || d.rawFamily || 'Neuroepithelial diagnostic funnel',
      })
    ),
    el('div', { class: 'ref-drawer-actions' }, closeBtn)
  );

  const matrixFamily = (drawerState.matrixFamily && CORE_FAMILIES.includes(drawerState.matrixFamily))
    ? drawerState.matrixFamily
    : (CORE_FAMILIES.includes(d.family) ? d.family : 'Adult-type diffuse gliomas');
  const matrixCards = matrixFamily === d.family && d.discriminatorCards.length
    ? d.discriminatorCards
    : buildDiscriminatorCards(matrixFamily, v, d.ihc, d.compartment);

  const tabDefs = [
    { id: 'funnel', label: totalSteps ? `Funnel (${settledSteps}/${totalSteps})` : 'Funnel' },
    { id: 'matrix', label: `Matrix (${matrixCards.length})` },
    { id: 'plates', label: totalAtlasPhotos > 0 ? `Atlas Plates (${totalAtlasPhotos})` : 'Atlas Plates' },
  ];

  const tabBar = el('div', { class: 'ref-drawer-tabs cns-drawer-tabs', role: 'tablist', 'aria-label': 'Algorithm drawer views' },
    ...tabDefs.map((t) => el('button', {
      type: 'button',
      role: 'tab',
      class: 'ref-drawer-tab cns-drawer-tab',
      'data-algo-tab': t.id,
      'aria-selected': String(tab === t.id),
      text: t.label,
      onclick: () => onSelectTab(t.id),
    }))
  );

  const header = el('div', { class: 'ref-drawer-head cns-drawer-head' }, headTop, tabBar);

  // ---------- 2. Tab Body ----------
  let bodyNode = null;

  if (tab === 'plates') {
    const fromLabel = drawerState.fromTab === 'matrix' ? 'Matrix' : 'Funnel';
    const backBtn = el('button', {
      type: 'button',
      class: 'btn ghost small cns-atlas-back',
      text: `\u2190 Back to ${fromLabel}`,
      title: `Return to ${fromLabel} view`,
      onclick: () => onBackFromAtlas(),
    });
    const atlasHost = el('div', { class: 'cns-embedded-atlas' });
    renderEmbeddedAtlas(atlasHost, backBtn);
    bodyNode = atlasHost;
  } else if (tab === 'matrix') {
    const famPills = el('div', { class: 'ref-drawer-pills cns-matrix-fams', role: 'group', 'aria-label': 'Neuroepithelial family matrix' },
      ...CORE_FAMILIES.map((fam) => {
        const isCurrentCaseFam = d.family === fam;
        const isActive = matrixFamily === fam;
        return el('button', {
          type: 'button',
          class: `ref-drawer-pill${isCurrentCaseFam ? ' is-matched' : ''}`,
          'aria-pressed': String(isActive),
          'data-matrix-family': fam,
          title: fam,
          onclick: () => onSelectMatrixFamily(fam),
        },
        isCurrentCaseFam ? el('span', { class: 'ref-match-dot', 'aria-hidden': 'true', title: 'Current working family on form' }) : null,
        SHORT_FAMILY_LABELS[fam] || fam);
      })
    );

    const cardsWrap = el('div', { class: 'cns-matrix-list' },
      ...matrixCards.map((card) => {
        const isChosen = d.effectiveEntity === card.entity;
        const hit = resolveAtlasTarget(card.atlasTarget, allRefs);
        const posCount = (card.criteria || []).filter((c) => c.state > 0).length;
        const negCount = (card.criteria || []).filter((c) => c.state < 0).length;

        const critRow = el('div', { class: 'cns-crit-row' },
          ...(card.criteria || []).map((c) => {
            const stateCls = c.state > 0 ? 'is-pos' : (c.state < 0 ? 'is-neg' : 'is-pend');
            const glyph = c.state > 0 ? '\u2713 ' : (c.state < 0 ? '\u2715 ' : '\u25cb ');
            return el('span', { class: `cns-crit-chip ${stateCls}`, text: `${glyph}${c.label}` });
          })
        );

        const plateBtn = hit ? el('button', {
          type: 'button',
          class: 'cns-plate-pill',
          title: `Open ${hit.count} reference ${hit.count === 1 ? 'plate' : 'plates'} for ${card.entity}`,
          text: `View plates (${hit.count}) \u2192`,
          onclick: () => onOpenAtlasTarget(hit, 'matrix'),
        }) : el('span', { class: 'cns-plate-spacer' });

        const chooseBtn = el('button', {
          type: 'button',
          class: `btn small ${isChosen ? 'primary' : 'ghost'} cns-choose-entity`,
          'aria-pressed': String(isChosen),
          text: isChosen ? '\u2713 Active entity' : 'Choose entity',
          title: `Set working family and Layer 1 entity to "${card.entity}"`,
          onclick: () => onChooseMatrixEntity(card, matrixFamily),
        });

        return el('article', {
          class: `cns-matrix-card${isChosen ? ' is-selected' : ''}${negCount > 0 && !isChosen ? ' is-excluded' : ''}`,
          'data-entity': card.entity,
        },
        el('div', { class: 'cns-matrix-top' },
          el('div', { class: 'cns-matrix-titles' },
            el('h4', { class: 'cns-matrix-title', text: card.entity }),
            el('span', { class: 'cns-matrix-grade', text: card.gradeLabel || '' })
          ),
          posCount > 0 && negCount === 0
            ? el('span', { class: 'cns-fit-badge is-fit', text: `${posCount}/${card.criteria.length} fit` })
            : (negCount > 0 ? el('span', { class: 'cns-fit-badge is-conflict', text: 'Conflict' }) : null)
        ),
        critRow,
        el('div', { class: 'cns-matrix-actions' }, plateBtn, chooseBtn));
      })
    );

    bodyNode = el('div', { class: 'ref-drawer-body cns-drawer-body' }, famPills, cardsWrap);
  } else {
    // Funnel tab
    const stepNodes = [];

    if (d.handoff) {
      stepNodes.push(el('div', { class: 'cns-handoff-card' },
        el('div', { class: 'cns-handoff-head' },
          el('span', { class: 'cns-step-badge is-handoff', text: 'Dedicated template available' }),
          el('h4', { class: 'cns-step-title', text: d.rawFamily })
        ),
        el('p', { class: 'cns-step-rule', text: d.handoff.reason }),
        onUpgradePart ? el('div', { class: 'cns-handoff-actions' },
          el('button', {
            type: 'button',
            class: 'btn primary small',
            text: `Switch this part to ${d.handoff.label} \u2192`,
            onclick: () => onUpgradePart(),
          })
        ) : null
      ));
    }

    for (const st of d.funnelSteps) {
      const isSettled = st.state === 'settled';
      const hit = resolveAtlasTarget(st.atlasTarget, allRefs);
      const qField = st.quickField ? (schema?.fields || []).find((f) => f.id === st.quickField) : null;

      let quickCtrl = null;
      if (qField) {
        const curVal = v[qField.id];
        if (qField.type === 'select') {
          const opts = optionsForField(qField).filter((o) => {
            // Skip dedicated-template handoff options inside the compact quick-pill strip unless on dxFamily select
            if (qField.id !== 'dxFamily') return true;
            return o === '' || CORE_FAMILIES.includes(o);
          });
          if (opts.length > 0 && opts.length <= 6 && (!isSettled || qField.id !== 'dxFamily')) {
            quickCtrl = el('div', { class: 'cns-quick-pills', role: 'group', 'aria-label': qField.label || qField.id },
              ...opts.map((opt) => {
                const active = String(curVal ?? '') === String(opt);
                const fullLbl = labelForField(qField, opt);
                return el('button', {
                  type: 'button',
                  class: `cns-quick-pill${active ? ' is-active' : ''}`,
                  'aria-pressed': String(active),
                  'data-quick-field': qField.id,
                  'data-quick-val': String(opt),
                  title: fullLbl,
                  text: shortOptionPillText(fullLbl),
                  onclick: () => onSetField(qField.id, opt),
                });
              })
            );
          } else if (opts.length > 6) {
            const sel = el('select', {
              class: 'input cns-quick-select',
              'aria-label': qField.label || qField.id,
              'data-quick-field': qField.id,
              onchange: (e) => onSetField(qField.id, e.target.value),
            }, ...optionsForField(qField).map((opt) => {
              const o = el('option', { value: opt, text: labelForField(qField, opt) || '— Select working family —' });
              if (String(curVal ?? '') === String(opt)) o.selected = true;
              return o;
            }));
            quickCtrl = el('div', { class: 'cns-quick-row' }, sel);
          }
        } else if (qField.type === 'number' && !isSettled) {
          const inp = el('input', {
            type: 'number',
            min: '0',
            step: '1',
            class: 'input mono cns-quick-num',
            placeholder: qField.placeholder || 'e.g. 2',
            value: curVal ?? '',
            'aria-label': qField.label || qField.id,
            onchange: (e) => onSetField(qField.id, e.target.value),
          });
          quickCtrl = el('div', { class: 'cns-quick-row' },
            el('span', { class: 'cns-quick-lbl', text: `${qField.label || qField.id}:` }),
            inp
          );
        }
      }

      const footerLinks = [];
      if (hit) {
        footerLinks.push(el('button', {
          type: 'button',
          class: 'cns-plate-pill',
          title: `Inspect ${hit.count} reference ${hit.count === 1 ? 'plate' : 'plates'} inside this drawer`,
          text: `View plates (${hit.count}) \u2192`,
          onclick: () => onOpenAtlasTarget(hit, 'funnel'),
        }));
      }
      if (qField && fieldIsVisible(qField)) {
        footerLinks.push(el('button', {
          type: 'button',
          class: 'btn ghost small cns-jump-btn',
          text: 'Show on form',
          title: `Scroll to "${qField.label || qField.id}" in the Histology column`,
          onclick: () => onJumpToField(qField.id),
        }));
      }
      if (st.source?.url) {
        footerLinks.push(el('a', {
          class: 'cns-src-link',
          href: st.source.url,
          target: '_blank',
          rel: 'noopener noreferrer',
          text: `${st.source.label} \u2197`,
        }));
      }

      stepNodes.push(el('article', {
        class: `cns-step-card ${isSettled ? 'is-settled' : 'is-next'}`,
        'data-step-id': st.id,
      },
      el('div', { class: 'cns-step-top' },
        el('h4', { class: 'cns-step-title', text: st.title }),
        el('span', {
          class: `cns-step-badge ${isSettled ? 'is-settled' : 'is-next'}`,
          text: isSettled ? '\u2713 Settled' : '\u25cf Next Gate',
        })
      ),
      el('p', { class: 'cns-step-summary', text: st.summary }),
      st.rule ? el('p', { class: 'cns-step-rule', text: st.rule }) : null,
      quickCtrl,
      footerLinks.length ? el('div', { class: 'cns-step-foot' }, ...footerLinks) : null));
    }

    bodyNode = el('div', { class: 'ref-drawer-body cns-drawer-body' }, ...stepNodes);
  }

  // ---------- 3. Sticky Footer (Live Derived Diagnosis + Queue Hold & Prelim) ----------
  const hasExplicitOverride = Boolean(
    d.explicitEntity
    || (v.histClass && v.histClass !== '')
    || (v.grade && v.grade !== '' && v.grade !== 'From the findings')
  );
  const headlineParts = [];
  if (d.effectiveEntity) headlineParts.push(d.effectiveEntity);
  if (d.effectiveGradeText && d.effectiveGradeText !== 'Not applicable') headlineParts.push(d.effectiveGradeText);
  const headline = headlineParts.length ? headlineParts.join(', ') : 'Awaiting working family & findings';

  const canQueueHold = (d.recommendedIhc.length > 0 || d.recommendedMol.length > 0) && !d.handoff;
  const stageToggleBtn = el('button', {
    type: 'button',
    class: `btn ghost small cns-stage-btn${d.prelim ? ' is-prelim' : ''}`,
    'aria-pressed': String(d.prelim),
    title: 'Toggle between Definitive integrated and Preliminary (molecular pending) sign-out register',
    text: d.prelim ? 'Mode: Preliminary' : 'Mode: Definitive',
    onclick: () => onSetField('signoutStage', d.prelim ? SIGNOUT_DEFINITIVE : SIGNOUT_PRELIM),
  });

  const holdBtn = canQueueHold ? el('button', {
    type: 'button',
    id: 'btn-cns-queue-hold',
    class: 'btn primary small cns-hold-btn',
    title: `Put Part ${part.label} on Hold, queue recommended QMH IHC (${d.recommendedIhc.join(', ') || 'none'}) & pending molecular (${d.recommendedMol.join(', ') || 'none'}), and switch to Preliminary mode`,
    text: '\u25f7 Queue Hold & Prelim',
    onclick: () => onQueueHoldAndPrelim(d),
  }) : null;

  const clearOverrideBtn = hasExplicitOverride ? el('button', {
    type: 'button',
    class: 'btn ghost small',
    title: 'Reset Layer 1–3 manual overrides back to auto-derived findings',
    text: 'Auto-derive',
    onclick: () => onClearOverrides(),
  }) : null;

  const footer = el('div', { class: 'cns-drawer-foot' },
    el('div', { class: 'cns-drawer-foot-info' },
      el('div', { class: 'cns-drawer-foot-k' },
        el('span', { text: d.prelim ? 'Preliminary Layer 1' : 'Derived Integrated Layer 1' }),
        hasExplicitOverride ? el('span', { class: 'cns-override-pill', text: 'Manual override' }) : null
      ),
      el('div', { class: 'cns-drawer-foot-dx', text: headline }),
      el('div', {
        class: `cns-drawer-foot-next${d.nextTest ? ' has-next' : ''}`,
        text: d.nextTest ? `Next recommended: ${d.nextTest}` : (d.derivationBasis || 'All essential gates recorded'),
      })
    ),
    el('div', { class: 'cns-drawer-foot-btns' }, clearOverrideBtn, stageToggleBtn, holdBtn)
  );

  container.replaceChildren(header, bodyNode, footer);
  const nextBody = container.querySelector('.cns-drawer-body');
  if (nextBody && prevScroll > 0) nextBody.scrollTop = prevScroll;
}
