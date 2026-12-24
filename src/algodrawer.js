/**
 * Shared Layout-B Slide-over Subspecialty Diagnostic Algorithm Drawer (`#cns-algo-drawer`).
 *
 * Powers all 21 algorithmic workstations:
 *   - `cns_tumour`           (`src/cnsalgo.js`)
 *   - `lymphoma_node`        (`src/lymphomaalgo.js`)
 *   - `soft_tissue_sarcoma`  (`src/softtissuealgo.js`)
 *   - `renal_biopsy`         (`src/renalalgo.js`)
 *   - `renal_mass_biopsy`    (`src/renalmassalgo.js`)
 *   - `liver_biopsy`         (`src/liveralgo.js`)
 *   - `skin_inflammatory`    (`src/skinalgo.js`)
 *   - `liver_lesion_biopsy`  (`src/cupalgo.js`)
 *   - `peritoneal_nodule`    (`src/cupalgo.js`)
 *   - `lymph_node`           (`src/cupalgo.js`)
 *   - `bone_tumour`          (`src/bonealgo.js`)
 *   - `salivary_carcinoma`   (`src/salivaryalgo.js`)
 *   - `salivary_benign`      (`src/salivaryalgo.js`)
 *   - `thyroid_fna`          (`src/fnaalgo.js`)
 *   - `salivary_fna`         (`src/fnaalgo.js`)
 *   - `breast_fna`           (`src/breastfnaalgo.js`)
 *   - `pancreas_biliary_fna` (`src/pancreasfnaalgo.js`)
 *   - `lymph_node_fna`       (`src/cytoalgo.js`)
 *   - `urine_cytology`       (`src/cytoalgo.js`)
 *   - `effusion_cytology`    (`src/cytoalgo.js`)
 *   - `respiratory_cytology` (`src/cytoalgo.js`)
 *
 * Docked over the right-hand Report column (closed by default; opened via `Algorithm` / `Alt+A`,
 * dismissed via `Report ×` or `Esc`) so the middle Histology form stays 100% stationary and
 * interactive while walking diagnostic Funnel gates, comparing Discriminator Matrix cards, or
 * inspecting embedded Atlas photomicrographs (`Compare 2`, zoom lightbox, PathExam `My slides`).
 *
 * Strictly zero patient identifiers and zero hidden report mutations — every quick-set control
 * or `Choose entity` action writes transparently to ordinary schema fields.
 */

import { normMatchText } from './refdrawer.js';

export const ALGO_TEMPLATE_IDS = Object.freeze([
  'cns_tumour',
  'lymphoma_node',
  'soft_tissue_sarcoma',
  'renal_biopsy',
  'renal_mass_biopsy',
  'liver_biopsy',
  'skin_inflammatory',
  'liver_lesion_biopsy',
  'peritoneal_nodule',
  'lymph_node',
  'bone_tumour',
  'salivary_carcinoma',
  'salivary_benign',
  'thyroid_fna',
  'salivary_fna',
  'breast_fna',
  'pancreas_biliary_fna',
  'lymph_node_fna',
  'urine_cytology',
  'effusion_cytology',
  'respiratory_cytology',
]);

export function isAlgoTemplate(schemaOrId) {
  const id = typeof schemaOrId === 'string' ? schemaOrId : schemaOrId?.id;
  return ALGO_TEMPLATE_IDS.includes(id);
}

/**
 * Resolve an `{ fieldId, groupHeading }` target from any subspecialty algorithm engine
 * against the template's resolved reference entries (`[{ field, label, ref, photoCount }]`).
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

export function shortOptionPillText(raw) {
  const s = String(raw || '').trim();
  if (!s) return 'Auto / Blank';
  return s
    .replace(/\s*\(>10%\s*\/\s*mutant-pattern\)/i, ' (mutant)')
    .replace(/\s*\(complete absence;\s*internal control positive\)/i, '')
    .replace(/\s*\(supports primary membranous nephropathy\)/i, ' (primary MN)')
    .replace(/\s*\(apple-green birefringence under polarised light\)/i, ' (birefringent)')
    .replace(/\s*\(specify\)$/i, '')
    .replace(/^Combined gain of chromosome 7 and loss of chromosome 10$/i, 'Combined +7/−10')
    .replace(/^Strong diffuse overexpression/i, 'Overexpressed');
}

/**
 * Render the Layout-B Slide-over Algorithm Drawer into `container` from a normalised `view` model.
 */
export function renderAlgoDrawer(container, ctx) {
  const {
    el,
    part,
    schema,
    view,
    allRefs = [],
    drawerState,
    optionsForField = (f) => f?.options || [],
    labelForField = (f, v) => String(v ?? ''),
    fieldIsVisible = () => true,
    optionFilter = null,
    renderEmbeddedAtlas = () => {},
    onSelectTab = () => {},
    onOpenAtlasTarget = () => {},
    onBackFromAtlas = () => {},
    onSelectMatrixGroup = () => {},
    onSetField = () => {},
    onApplyPatch = () => {},
    onChooseMatrixCard = () => {},
    onClearOverrides = () => {},
    onQueueHold = () => {},
    onUpgradePart = null,
    onJumpToField = () => {},
    onClose = () => {},
  } = ctx;

  const v = part?.values || {};
  const tab = drawerState.tab === 'matrix' || drawerState.tab === 'plates' ? drawerState.tab : 'funnel';

  const prevBody = container.querySelector('.cns-drawer-body');
  const scopeKey = `${schema?.id || ''}:${part?.label || 'A'}:${tab}`;
  const sameScope = container.dataset.drawerScope === scopeKey;
  const prevScroll = sameScope && prevBody ? prevBody.scrollTop : 0;
  container.dataset.drawerScope = scopeKey;

  const funnelSteps = Array.isArray(view?.funnelSteps) ? view.funnelSteps : [];
  const matrixGroups = Array.isArray(view?.matrixGroups) ? view.matrixGroups : [];
  const matrixCards = Array.isArray(view?.matrixCards) ? view.matrixCards : [];
  const totalAtlasPhotos = allRefs.reduce((sum, r) => sum + (r.photoCount || 0), 0);
  const settledSteps = funnelSteps.filter((s) => s.state === 'settled').length;
  const totalSteps = funnelSteps.length;

  // ---------- 1. Sticky Header ----------
  const badgeText = view?.badge || 'Diagnostic Algorithm';
  const compBadges = [
    el('span', { class: 'ref-drawer-badge cns-algo-badge', text: badgeText }),
  ];
  for (const pill of (view?.contextPills || [])) {
    if (pill) compBadges.push(el('span', { class: 'cns-comp-pill', text: String(pill) }));
  }
  compBadges.push(el('span', { class: 'ref-drawer-never', text: 'Never printed' }));

  const closeBtn = el('button', {
    type: 'button',
    class: 'btn ghost small ref-drawer-close',
    id: 'btn-cns-algo-close',
    title: 'Return to Live Report (Esc)',
    'aria-label': `Close ${badgeText} drawer and return to Report`,
    text: 'Report \u00d7',
    onclick: () => onClose(),
  });

  const headTop = el('div', { class: 'ref-drawer-head-top' },
    el('div', { class: 'ref-drawer-titles' },
      el('div', { class: 'ref-drawer-eyebrow' }, ...compBadges),
      el('h3', {
        class: 'ref-drawer-title',
        text: view?.title || schema?.name || 'Diagnostic funnel',
      })
    ),
    el('div', { class: 'ref-drawer-actions' }, closeBtn)
  );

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
    const famPills = matrixGroups.length > 1
      ? el('div', { class: 'ref-drawer-pills cns-matrix-fams', role: 'group', 'aria-label': 'Diagnostic matrix groups' },
        ...matrixGroups.map((grp) => {
          const isMatched = Boolean(grp.matched);
          const isActive = view?.activeMatrixGroup === grp.id;
          return el('button', {
            type: 'button',
            class: `ref-drawer-pill${isMatched ? ' is-matched' : ''}`,
            'aria-pressed': String(isActive),
            'data-matrix-family': grp.id,
            title: grp.title || grp.label,
            onclick: () => onSelectMatrixGroup(grp.id),
          },
          isMatched ? el('span', { class: 'ref-match-dot', 'aria-hidden': 'true', title: 'Current working branch on form' }) : null,
          grp.shortLabel || grp.label);
        })
      )
      : null;

    const cardsWrap = el('div', { class: 'cns-matrix-list' },
      ...matrixCards.map((card) => {
        const isChosen = Boolean(card.isSelected);
        const hit = resolveAtlasTarget(card.atlasTarget, allRefs);
        const criteria = Array.isArray(card.criteria) ? card.criteria : [];
        const posCount = criteria.filter((c) => c.state > 0).length;
        const negCount = criteria.filter((c) => c.state < 0).length;

        const critRow = el('div', { class: 'cns-crit-row' },
          ...criteria.map((c) => {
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
          text: isChosen ? '\u2713 Active entity' : (card.chooseLabel || 'Choose entity'),
          title: `Set diagnosis on form to "${card.entity}"`,
          onclick: () => onChooseMatrixCard(card, view?.activeMatrixGroup),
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
            ? el('span', { class: 'cns-fit-badge is-fit', text: `${posCount}/${criteria.length} fit` })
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

    if (view?.handoff) {
      stepNodes.push(el('div', { class: 'cns-handoff-card' },
        el('div', { class: 'cns-handoff-head' },
          el('span', { class: 'cns-step-badge is-handoff', text: 'Dedicated template available' }),
          el('h4', { class: 'cns-step-title', text: view.handoff.heading || view.title || '' })
        ),
        el('p', { class: 'cns-step-rule', text: view.handoff.reason }),
        onUpgradePart ? el('div', { class: 'cns-handoff-actions' },
          el('button', {
            type: 'button',
            class: 'btn primary small',
            text: `Switch this part to ${view.handoff.label} \u2192`,
            onclick: () => onUpgradePart(),
          })
        ) : null
      ));
    }

    for (const st of funnelSteps) {
      const isSettled = st.state === 'settled';
      const hit = resolveAtlasTarget(st.atlasTarget, allRefs);
      const qField = st.quickField ? (schema?.fields || []).find((f) => f.id === st.quickField) : null;

      const ctrlBlocks = [];

      // 1. Optional custom atomic quickPills (e.g. marker +/- toggles, score presets, panel presets)
      if (Array.isArray(st.quickPills) && st.quickPills.length > 0) {
        ctrlBlocks.push(el('div', { class: 'cns-quick-pills', role: 'group', 'aria-label': st.title },
          ...st.quickPills.map((qp) => el('button', {
            type: 'button',
            class: `cns-quick-pill${qp.active ? ' is-active' : ''}`,
            'aria-pressed': String(Boolean(qp.active)),
            'data-quick-pill': qp.id || qp.label,
            title: qp.title || qp.label,
            text: qp.label,
            onclick: () => {
              const nextPatch = typeof qp.getPatch === 'function' ? qp.getPatch(v) : qp.patch;
              if (nextPatch && typeof nextPatch === 'object') {
                onApplyPatch(nextPatch, qp.toast || '');
              }
            },
          }))
        ));
      }

      // 2. Schema-backed quickField control (select pills, dropdown, or number input)
      if (qField) {
        const curVal = v[qField.id];
        if (qField.type === 'select' || (!qField.type && Array.isArray(qField.options))) {
          const rawOpts = optionsForField(qField);
          const opts = typeof optionFilter === 'function' ? rawOpts.filter((o) => optionFilter(qField, o)) : rawOpts;
          if (opts.length > 0 && opts.length <= 6 && (!isSettled || st.alwaysShowQuickField || qField.id !== 'dxFamily')) {
            ctrlBlocks.push(el('div', { class: 'cns-quick-pills', role: 'group', 'aria-label': qField.label || qField.id },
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
            ));
          } else if (opts.length > 6) {
            const sel = el('select', {
              class: 'input cns-quick-select',
              'aria-label': qField.label || qField.id,
              'data-quick-field': qField.id,
              onchange: (e) => onSetField(qField.id, e.target.value),
            }, ...rawOpts.map((opt) => {
              const o = el('option', { value: opt, text: labelForField(qField, opt) || '— Select —' });
              if (String(curVal ?? '') === String(opt)) o.selected = true;
              return o;
            }));
            ctrlBlocks.push(el('div', { class: 'cns-quick-row' }, sel));
          }
        } else if (qField.type === 'number' && (!isSettled || st.alwaysShowQuickField)) {
          const inp = el('input', {
            type: 'number',
            min: '0',
            step: 'any',
            class: 'input mono cns-quick-num',
            placeholder: qField.placeholder || 'e.g. 2',
            'data-quick-field': qField.id,
            value: curVal ?? '',
            'aria-label': qField.label || qField.id,
            onchange: (e) => onSetField(qField.id, e.target.value),
          });
          ctrlBlocks.push(el('div', { class: 'cns-quick-row' },
            el('span', { class: 'cns-quick-lbl', text: `${qField.label || qField.id}:` }),
            inp
          ));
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
      const jumpId = st.jumpField || qField?.id;
      const jumpFieldObj = jumpId ? (schema?.fields || []).find((f) => f.id === jumpId) : null;
      if (jumpFieldObj && fieldIsVisible(jumpFieldObj)) {
        footerLinks.push(el('button', {
          type: 'button',
          class: 'btn ghost small cns-jump-btn',
          text: 'Show on form',
          title: `Scroll to "${jumpFieldObj.label || jumpFieldObj.id}" in the Histology column`,
          onclick: () => onJumpToField(jumpFieldObj.id),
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
      ...ctrlBlocks,
      footerLinks.length ? el('div', { class: 'cns-step-foot' }, ...footerLinks) : null));
    }

    bodyNode = el('div', { class: 'ref-drawer-body cns-drawer-body' }, ...stepNodes);
  }

  // ---------- 3. Sticky Footer (Live Derived Diagnosis / Score + Queue Hold) ----------
  const ft = view?.footer || {};
  const hold = ft.holdAction || null;
  const canQueueHold = Boolean(
    hold
    && !view?.handoff
    && (
      (hold.recommendedIhc?.length || 0) > 0
      || (hold.recommendedSpecial?.length || 0) > 0
      || (hold.recommendedMol?.length || 0) > 0
      || (hold.extraReasons?.length || 0) > 0
    )
  );

  const modeBtn = ft.modeToggle ? el('button', {
    type: 'button',
    class: `btn ghost small cns-stage-btn${ft.modeToggle.active ? ' is-prelim' : ''}`,
    'aria-pressed': String(Boolean(ft.modeToggle.active)),
    title: ft.modeToggle.title || ft.modeToggle.label,
    text: ft.modeToggle.label,
    onclick: () => {
      if (ft.modeToggle.fieldId) onSetField(ft.modeToggle.fieldId, ft.modeToggle.nextValue);
      else if (ft.modeToggle.patch) onApplyPatch(ft.modeToggle.patch, ft.modeToggle.toast || '');
    },
  }) : null;

  const holdBtn = canQueueHold ? el('button', {
    type: 'button',
    id: 'btn-cns-queue-hold',
    class: 'btn primary small cns-hold-btn',
    title: hold.title || `Put Part ${part?.label || 'A'} on Hold and queue pending studies`,
    text: hold.label || '\u25f7 Queue Hold',
    onclick: () => onQueueHold(hold, view.rawDerivation || view),
  }) : null;

  const clearOverrideBtn = ft.hasOverride ? el('button', {
    type: 'button',
    class: 'btn ghost small',
    title: ft.clearTitle || 'Reset manual overrides back to auto-derived findings',
    text: ft.clearLabel || 'Auto-derive',
    onclick: () => onClearOverrides(ft.clearPatch || null),
  }) : null;

  const footer = el('div', { class: 'cns-drawer-foot' },
    el('div', { class: 'cns-drawer-foot-info' },
      el('div', { class: 'cns-drawer-foot-k' },
        el('span', { text: ft.eyebrow || 'Derived Working Assessment' }),
        ft.hasOverride ? el('span', { class: 'cns-override-pill', text: ft.overrideBadge || 'Manual override' }) : null
      ),
      el('div', { class: 'cns-drawer-foot-dx', text: ft.headline || 'Awaiting findings' }),
      el('div', {
        class: `cns-drawer-foot-next${ft.nextTest ? ' has-next' : ''}`,
        text: ft.nextTest ? `Next recommended: ${ft.nextTest}` : (ft.derivationBasis || 'All essential gates recorded'),
      })
    ),
    el('div', { class: 'cns-drawer-foot-btns' }, clearOverrideBtn, modeBtn, holdBtn)
  );

  container.replaceChildren(header, bodyNode, footer);
  const nextBody = container.querySelector('.cns-drawer-body');
  if (nextBody && prevScroll > 0) nextBody.scrollTop = prevScroll;
}
