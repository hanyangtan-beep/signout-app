/**
 * Slide-over Reference Atlas Drawer (lazy-loaded on first gallery open).
 *
 * Keeps the Histology form stationary and clickable while pathologists compare
 * photomicrographs and diagnostic criteria in a docked right-hand drawer
 * (replacing the Report column on desktop, or lifting as a full-height sheet on
 * narrow screens, with instant Esc / Report × return).
 *
 * Zero patient identifiers, zero printed report side-effects, and silent
 * compatibility with both private Google Drive plates and open-licence galleries.
 */

const SKIP_CHOOSE_RX = /^(none|absent|not\s+(assessed|applicable|identified|requested|stated|specified|submitted|performed|known)|other|unknown|negative|normal|no\s+significant)$/i;

/** Normalise entity/option text for British/American-tolerant comparison. */
export function normMatchText(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/&amp;|&/g, ' and ')
    .replace(/tumours?/g, 'tumor')
    .replace(/haem/g, 'hem')
    .replace(/oedema/g, 'edema')
    .replace(/oesophag/g, 'esophag')
    .replace(/ischaem/g, 'ischem')
    .replace(/caec/g, 'cec')
    .replace(/foet/g, 'fet')
    .replace(/leukaem/g, 'leukem')
    .replace(/meta-?plasia/g, 'metaplasia')
    .replace(/[^a-z0-9+]+/g, ' ')
    .trim();
}

/** Shorten long group headings for filter pills while preserving diagnostic acronyms. */
export function shortPillLabel(heading) {
  const s = String(heading || '').trim();
  if (s.length <= 34) return s;
  const stripped = s.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (stripped.length >= 6 && stripped.length <= 36) return stripped;
  const head = stripped.split(/\s+[—–-]\s+/)[0].trim();
  if (head.length >= 6 && head.length <= 36) return head;
  return `${stripped.slice(0, 33).trimEnd()}\u2026`;
}

/**
 * Conservatively match a gallery group heading to a single selectable option
 * on `field`. Returns `{ option, label }` only when the match is unambiguous;
 * returns `null` for text/number fields, catch-all groups, or multi-option collisions.
 */
export function matchGroupOption(heading, options, labelForFn = (v) => String(v)) {
  if (!heading || !Array.isArray(options) || !options.length) return null;
  const hNorm = normMatchText(heading);
  const hNoParen = normMatchText(String(heading).replace(/\([^)]*\)/g, ' '));
  if (!hNorm || hNorm.length < 2) return null;

  const candidates = options
    .map((opt) => {
      const lbl = String(labelForFn(opt) ?? opt).trim();
      return { opt, lbl, nOpt: normMatchText(opt), nLbl: normMatchText(lbl) };
    })
    .filter((c) => c.lbl && !SKIP_CHOOSE_RX.test(c.lbl) && !SKIP_CHOOSE_RX.test(String(c.opt || '')));

  if (!candidates.length) return null;

  // 1. Exact normalised match against label or stored value
  const exact = candidates.filter((c) => c.nLbl === hNorm || c.nOpt === hNorm || (hNoParen && (c.nLbl === hNoParen || c.nOpt === hNoParen)));
  if (exact.length === 1) return { option: exact[0].opt, label: exact[0].lbl };

  // 2. Group heading contains the entire option label (or vice versa) as whole-word phrase
  const wordBoundaryHas = (hay, needle) => {
    if (!hay || !needle || needle.length < 3) return false;
    return ` ${hay} `.includes(` ${needle} `);
  };

  const contained = candidates.filter((c) => (
    wordBoundaryHas(hNorm, c.nLbl)
    || wordBoundaryHas(hNorm, c.nOpt)
    || wordBoundaryHas(c.nLbl, hNorm)
    || (hNoParen && hNoParen.length >= 4 && wordBoundaryHas(c.nLbl, hNoParen))
  ));
  if (contained.length === 1) return { option: contained[0].opt, label: contained[0].lbl };

  // If multiple options match (e.g. "Acute" & "Acute-on-chronic" inside "Acute & gangrenous"),
  // prefer the single longest exact-leading match only when heading starts cleanly with it.
  if (contained.length > 1) {
    const leading = contained.filter((c) => hNorm.startsWith(`${c.nLbl} `) || hNorm.startsWith(`${c.nOpt} `));
    if (leading.length === 1) return { option: leading[0].opt, label: leading[0].lbl };
  }
  return null;
}

/** Return index of the group matching the field's currently selected form value(s), or -1. */
export function matchingGroupIndex(groups, options, currentValue, labelForFn = (v) => String(v)) {
  if (!Array.isArray(groups) || !groups.length) return -1;
  const selected = Array.isArray(currentValue)
    ? currentValue.map((v) => String(v || '').trim()).filter(Boolean)
    : (currentValue !== undefined && currentValue !== null && String(currentValue).trim() ? [String(currentValue).trim()] : []);
  if (!selected.length) return -1;

  // Prefer exact matched option first
  for (let i = 0; i < groups.length; i++) {
    const m = matchGroupOption(groups[i].heading, options, labelForFn);
    if (m && selected.includes(m.option)) return i;
  }

  // Fallback: normalised whole-word overlap between selected label and group heading
  const selNorms = selected
    .filter((s) => !SKIP_CHOOSE_RX.test(s))
    .map((s) => normMatchText(labelForFn(s) || s))
    .filter((n) => n.length >= 3);
  if (!selNorms.length) return -1;

  for (let i = 0; i < groups.length; i++) {
    const h = normMatchText(groups[i].heading);
    if (selNorms.some((n) => h === n || ` ${h} `.includes(` ${n} `) || ` ${n} `.includes(` ${h} `))) {
      return i;
    }
  }
  return -1;
}

/** Stable plate identifier for Compare 2 pinning and caption expansion toggles. */
export function plateKey(im, fieldId = '', groupIdx = 0, imgIdx = 0) {
  if (im?.driveId) return `drv:${im.driveId}`;
  if (im?.src) return `src:${im.src}`;
  return `idx:${fieldId}:${groupIdx}:${imgIdx}`;
}

/** True when a caption is long enough to clamp to 2 lines with an inline More… toggle. */
export function shouldClampCaption(caption) {
  return String(caption || '').trim().length > 96;
}

function isOptionSelected(currentValue, option) {
  if (Array.isArray(currentValue)) return currentValue.includes(option);
  return currentValue === option;
}

/**
 * Render the Slide-over Reference Atlas Drawer into `container`.
 *
 * Preserves scroll position when re-rendering within the same field/part, and
 * resets scroll when switching fields or templates.
 */
export function renderRefDrawerContent(container, ctx) {
  const {
    el,
    part,
    field,
    ref,
    illustratedFields = [],
    drawerState,
    fieldOptions = [],
    labelForField = (v) => String(v),
    currentValue,
    canChooseOption = false,
    pathExamStripNode = null,
    isPrivateImage = () => false,
    cachedPrivateUrl = () => '',
    placeholderSvg = '',
    hydrateImage = () => {},
    onSelectField = () => {},
    onSelectGroup = () => {},
    onToggleCompareMode = () => {},
    onToggleComparePlate = () => {},
    onClearCompare = () => {},
    onToggleCaption = () => {},
    onChooseOption = () => {},
    onOpenLightbox = () => {},
    onClose = () => {},
    embedded = false,
    backButton = null,
  } = ctx;

  const prevBody = container.querySelector('.ref-drawer-body');
  const sameScope = container.dataset.drawerScope === `${part.label}:${field.id}`;
  const prevScroll = sameScope && prevBody ? prevBody.scrollTop : 0;

  container.dataset.drawerScope = `${part.label}:${field.id}`;
  container.dataset.activeField = field.id;
  if (!embedded) container.setAttribute('aria-label', ref?.title || `${field.label} reference`);

  const groups = Array.isArray(ref?.groups) ? ref.groups : [];
  const flatItems = [];
  let hasPrivate = false;
  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const g = groups[gIdx];
    const imgs = Array.isArray(g.images) ? g.images : [];
    for (let imgIdx = 0; imgIdx < imgs.length; imgIdx++) {
      const im = imgs[imgIdx];
      if (isPrivateImage(im)) hasPrivate = true;
      flatItems.push({ im, heading: g.heading, key: plateKey(im, field.id, gIdx, imgIdx), fieldId: field.id });
    }
  }
  const hasPhotos = flatItems.length > 0;
  const matchedIdx = matchingGroupIndex(groups, fieldOptions, currentValue, labelForField);

  // Clamp activeGroupIdx safely if groups changed (e.g. template switch)
  let activeGroupIdx = drawerState.activeGroupIdx;
  if (activeGroupIdx !== 'all' && (typeof activeGroupIdx !== 'number' || activeGroupIdx < 0 || activeGroupIdx >= groups.length)) {
    activeGroupIdx = 'all';
    drawerState.activeGroupIdx = 'all';
  }

  // ---------- 1. Sticky Drawer Header ----------
  const compareBtn = hasPhotos ? el('button', {
    type: 'button',
    class: `btn ghost small ref-drawer-cmpbtn${drawerState.compareMode ? ' is-active' : ''}`,
    'aria-pressed': String(!!drawerState.compareMode),
    title: 'Pin any 2 plates side-by-side to compare differentials',
    text: drawerState.compareMode ? `Compare 2 (${drawerState.comparePlates.length}/2)` : 'Compare 2',
    onclick: () => onToggleCompareMode()
  }) : null;

  const closeBtn = embedded ? null : el('button', {
    type: 'button',
    class: 'btn ghost small ref-drawer-close',
    title: 'Return to Live Report (Esc)',
    'aria-label': 'Close Reference Atlas and return to Report',
    text: 'Report \u00d7',
    onclick: () => onClose()
  });

  const headTop = embedded
    ? el('div', { class: 'ref-drawer-head-top is-embedded' },
        backButton,
        el('span', { class: 'ref-drawer-sub-title', text: ref?.title || `${field.label || field.id} — reference` }),
        el('div', { class: 'ref-drawer-actions' }, compareBtn))
    : el('div', { class: 'ref-drawer-head-top' },
        el('div', { class: 'ref-drawer-titles' },
          el('div', { class: 'ref-drawer-eyebrow' },
            el('span', { class: 'ref-drawer-badge', text: 'Reference Atlas' }),
            el('span', { class: 'ref-drawer-never', text: 'Never printed' })
          ),
          el('h3', { class: 'ref-drawer-title', text: ref?.title || `${field.label || field.id} — reference` })
        ),
        el('div', { class: 'ref-drawer-actions' }, compareBtn, closeBtn)
      );

  // Template-level field tabs (shown when active part has >1 illustrated/reference field)
  let fieldTabs = null;
  if (illustratedFields.length > 1) {
    fieldTabs = el('div', { class: 'ref-drawer-tabs', role: 'tablist', 'aria-label': 'Template reference galleries' },
      ...illustratedFields.map((entry) => {
        const active = entry.field.id === field.id;
        const tabText = entry.photoCount > 0 ? `${entry.label} (${entry.photoCount})` : entry.label;
        return el('button', {
          type: 'button',
          role: 'tab',
          class: 'ref-drawer-tab',
          'aria-selected': String(active),
          'data-ref-tab': entry.field.id,
          text: tabText,
          onclick: () => onSelectField(entry.field.id)
        });
      })
    );
  }

  // Entity group filter pills (shown when >1 group)
  let groupPills = null;
  if (groups.length > 1) {
    const allLabel = hasPhotos ? `All (${flatItems.length})` : `All (${groups.length})`;
    groupPills = el('div', { class: 'ref-drawer-pills', role: 'group', 'aria-label': 'Filter diagnostic entity' },
      el('button', {
        type: 'button',
        class: 'ref-drawer-pill',
        'aria-pressed': String(activeGroupIdx === 'all'),
        text: allLabel,
        onclick: () => onSelectGroup('all')
      }),
      ...groups.map((g, idx) => {
        const isMatched = idx === matchedIdx;
        const cnt = g.images?.length || 0;
        const pill = el('button', {
          type: 'button',
          class: `ref-drawer-pill${isMatched ? ' is-matched' : ''}`,
          'aria-pressed': String(activeGroupIdx === idx),
          title: g.heading,
          onclick: () => onSelectGroup(idx)
        },
        isMatched ? el('span', { class: 'ref-match-dot', 'aria-hidden': 'true', title: 'Matches current form selection' }) : null,
        document.createTextNode(shortPillLabel(g.heading)),
        cnt > 0 ? el('span', { class: 'ref-pill-n', text: String(cnt) }) : null);
        return pill;
      })
    );
  }

  const header = el('div', { class: 'ref-drawer-head' }, headTop, fieldTabs, groupPills);

  // ---------- 2. Optional Side-by-Side Compare 2 Tray ----------
  let compareTray = null;
  if (hasPhotos && drawerState.compareMode) {
    const slots = [0, 1].map((slotIdx) => {
      const item = drawerState.comparePlates[slotIdx] || null;
      if (!item) {
        return el('div', { class: 'ref-compare-slot is-empty' },
          el('span', { text: `Click "+ Compare" on any plate below (Slot ${slotIdx + 1})` })
        );
      }
      const isPrivate = isPrivateImage(item.im);
      const imgEl = el('img', {
        class: isPrivate ? 'ref-atlas-img' : '',
        src: isPrivate ? (cachedPrivateUrl(item.im.driveId) || placeholderSvg) : item.im.src,
        alt: item.im.caption || item.heading,
        title: 'Click to enlarge',
        onclick: () => {
          const idxInList = flatItems.findIndex((x) => x.key === item.key);
          if (idxInList >= 0) onOpenLightbox(flatItems, idxInList);
          else onOpenLightbox([item], 0);
        }
      });
      if (isPrivate) hydrateImage(imgEl, item.im);
      return el('div', { class: 'ref-compare-slot' },
        el('div', { class: 'ref-compare-media' }, imgEl),
        el('div', { class: 'ref-compare-meta' },
          el('span', { class: 'ref-compare-title', text: item.heading, title: item.heading }),
          el('button', {
            type: 'button', class: 'ref-compare-rm', 'aria-label': `Remove ${item.heading} from comparison`,
            text: '\u00d7', onclick: () => onToggleComparePlate(item)
          })
        )
      );
    });

    compareTray = el('div', { class: 'ref-compare-tray', role: 'region', 'aria-label': 'Side-by-side plate comparison' },
      el('div', { class: 'ref-compare-bar' },
        el('span', { class: 'ref-compare-label', text: `Side-by-side comparison (${drawerState.comparePlates.length}/2)` }),
        drawerState.comparePlates.length ? el('button', {
          type: 'button', class: 'ref-inline-link', text: 'Clear', onclick: () => onClearCompare()
        }) : null
      ),
      el('div', { class: 'ref-compare-slots' }, ...slots)
    );
  }

  // ---------- 3. Scrollable Drawer Body (.ref-panel) ----------
  const body = el('div', { class: 'ref-drawer-body ref-panel', role: 'region', 'aria-label': ref?.title || `${field.label} reference` });
  if (pathExamStripNode) body.append(pathExamStripNode);

  if (ref) {
    if (ref.intro) body.append(el('p', { class: 'ref-intro', text: ref.intro }));
    if (ref.noteTop) body.append(el('p', { class: 'ref-note ref-note-top', text: ref.noteTop }));

    const visibleGroups = activeGroupIdx === 'all'
      ? groups.map((g, gIdx) => ({ g, gIdx }))
      : (groups[activeGroupIdx] ? [{ g: groups[activeGroupIdx], gIdx: activeGroupIdx }] : []);

    let shownPhotos = 0;

    const groupsWrap = el('div', { class: 'ref-drawer-groups' },
      ...visibleGroups.map(({ g, gIdx }) => {
        const imgs = Array.isArray(g.images) ? g.images : [];
        const textOnly = hasPhotos && !imgs.length;
        const isMatched = gIdx === matchedIdx;
        const matchedOpt = canChooseOption ? matchGroupOption(g.heading, fieldOptions, labelForField) : null;
        const alreadyChosen = matchedOpt ? isOptionSelected(currentValue, matchedOpt.option) : false;

        const chooseBtn = matchedOpt && !alreadyChosen ? el('button', {
          type: 'button',
          class: 'ref-choose-btn',
          title: `Set ${field.label} to ${matchedOpt.label}`,
          text: `Choose "${matchedOpt.label}"`,
          onclick: () => onChooseOption(matchedOpt.option, matchedOpt.label)
        }) : null;

        const headBadges = el('div', { class: 'ref-group-actions' },
          isMatched ? el('span', { class: 'ref-selected-pill', text: 'Selected' }) : null,
          textOnly ? el('span', { class: 'ref-group-tag', text: 'Criteria only' }) : null,
          chooseBtn
        );

        const groupHead = el('div', { class: 'ref-group-head' },
          el('h4', { text: g.heading }),
          headBadges
        );

        const pointsEl = g.points?.length
          ? el('ul', { class: 'ref-points' }, ...g.points.map((t) => el('li', { text: t })))
          : null;

        const plateGrid = imgs.length ? el('div', { class: `ref-plate-grid${imgs.length === 1 ? ' is-single' : ''}` },
          ...imgs.map((im, imgIdx) => {
            shownPhotos++;
            const pKey = plateKey(im, field.id, gIdx, imgIdx);
            const flatIdx = flatItems.findIndex((x) => x.key === pKey);
            const isPrivate = isPrivateImage(im);
            const isExpanded = drawerState.expandedCaptions.has(pKey);
            const isClamped = shouldClampCaption(im.caption) && !isExpanded;
            const inCompare = drawerState.comparePlates.some((x) => x.key === pKey);

            const imgEl = el('img', {
              class: isPrivate ? 'ref-atlas-img' : '',
              src: isPrivate ? (cachedPrivateUrl(im.driveId) || placeholderSvg) : im.src,
              alt: im.caption || g.heading,
              loading: 'lazy',
              decoding: 'async',
              tabindex: '0',
              role: 'button',
              title: 'Enlarge',
              onclick: () => onOpenLightbox(flatItems, flatIdx >= 0 ? flatIdx : 0),
              onkeydown: (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpenLightbox(flatItems, flatIdx >= 0 ? flatIdx : 0);
                }
              }
            });
            if (isPrivate) hydrateImage(imgEl, im);

            const metaAction = drawerState.compareMode
              ? el('button', {
                type: 'button',
                class: `ref-card-cmp${inCompare ? ' is-selected' : ''}`,
                text: inCompare ? 'Comparing \u2713' : '+ Compare',
                onclick: () => onToggleComparePlate({ im, heading: g.heading, key: pKey, fieldId: field.id })
              })
              : el('button', {
                type: 'button',
                class: 'ref-inline-link',
                text: 'Enlarge',
                onclick: () => onOpenLightbox(flatItems, flatIdx >= 0 ? flatIdx : 0)
              });

            const metaRow = el('div', { class: 'ref-card-meta' },
              im.source ? el('span', { class: 'ref-source-pill', text: im.source }) : el('span', { class: 'ref-source-pill is-open', text: im.license || 'Open licence' }),
              metaAction
            );

            const capEl = im.caption
              ? el('span', { class: `ref-caption${isClamped ? ' is-clamped' : ''}`, text: im.caption })
              : null;

            const moreBtn = shouldClampCaption(im.caption) ? el('button', {
              type: 'button',
              class: 'ref-inline-link ref-more-btn',
              'aria-expanded': String(isExpanded),
              text: isExpanded ? 'Less' : 'More\u2026',
              onclick: () => onToggleCaption(pKey)
            }) : null;

            const creditEl = im.credit ? el('span', { class: 'ref-credit' },
              im.url ? el('a', { href: im.url, target: '_blank', rel: 'noopener', text: im.credit }) : document.createTextNode(im.credit),
              im.license && im.source ? document.createTextNode(` \u00b7 ${im.license}`) : null
            ) : null;

            const footRow = (moreBtn || creditEl) ? el('div', { class: 'ref-card-foot' }, moreBtn, creditEl) : null;

            return el('figure', { class: `ref-figure${inCompare ? ' is-comparing' : ''}` },
              el('div', { class: 'ref-figure-media' }, imgEl),
              el('figcaption', {}, metaRow, capEl, footRow)
            );
          })
        ) : null;

        const linksEl = g.links?.length ? el('ul', { class: 'ref-links' },
          ...g.links.map((l) => el('li', {}, el('a', { href: l.url, target: '_blank', rel: 'noopener', text: l.label })))
        ) : null;

        return el('section', {
          class: `ref-group${textOnly ? ' ref-group-text-only' : ''}${isMatched ? ' is-matched' : ''}`
        }, groupHead, pointsEl, plateGrid, linksEl);
      })
    );

    body.append(groupsWrap);
    if (ref.note) body.append(el('p', { class: 'ref-note', text: ref.note }));

    // ---------- 4. Sticky Drawer Footer ----------
    const sourceLabel = hasPrivate ? 'Private Drive Atlas' : (hasPhotos ? 'Open-licence gallery' : 'Diagnostic criteria');
    const summaryText = hasPhotos
      ? `Showing ${shownPhotos} of ${flatItems.length} plate${flatItems.length === 1 ? '' : 's'} \u00b7 ${sourceLabel}`
      : `${visibleGroups.length} criteria group${visibleGroups.length === 1 ? '' : 's'} \u00b7 ${sourceLabel}`;

    const footer = el('div', { class: 'ref-drawer-foot' },
      el('span', { class: 'ref-drawer-foot-meta', text: summaryText }),
      el('button', { type: 'button', class: 'ref-inline-link', text: 'Back to Report (Esc)', onclick: () => onClose() })
    );

    container.replaceChildren(header, compareTray, body, footer);
  } else {
    // PathExam-only My slides drawer
    const footer = el('div', { class: 'ref-drawer-foot' },
      el('span', { class: 'ref-drawer-foot-meta', text: 'PathExam Reference Bridge (never printed)' }),
      el('button', { type: 'button', class: 'ref-inline-link', text: 'Back to Report (Esc)', onclick: () => onClose() })
    );
    container.replaceChildren(header, body, footer);
  }

  if (sameScope && prevScroll > 0) {
    body.scrollTop = prevScroll;
  }
}
