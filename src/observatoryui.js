// Clinical Observatory & PathExam Reference Bridge UI (dynamically imported so startup stays lean).
// Renders:
//   - PathExam Reference Strip inside field drawers (Compare photos / My slides)
//   - Offline SVG QR modal for Hospital PC -> iPad/iPhone deep-link handoff
//   - Searchable Pin / Relink modal for manual entity overrides
//   - Full 4-tab #dlg-observatory modal (PathExam Coverage, Living Guidelines, Clinical QA, Readiness)

import { qrSvg } from './qrcode.js';
import {
  normalisePathologyText,
  overrideKeyFor,
  matchEntityToCatalog,
  computeCoverageReport,
  buildCaseUrl,
  buildBrowseUrl,
  buildLessonUrl,
  buildAiSuggestPrompt,
  parseAiSuggestResponse,
  searchTermForEntity
} from './pathexam.js';
import {
  computeStageMigrationReport,
  computeClinicalQa,
  computeReadinessBlindSpots
} from './observatory.js';

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'text') node.textContent = String(v);
    else if (k === 'class') node.className = String(v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'open' || k === 'selected') node[k] = Boolean(v);
    else node.setAttribute(k, String(v));
  }
  for (const ch of children.flat()) {
    if (ch === null || ch === undefined || ch === false) continue;
    node.append(typeof ch === 'string' || typeof ch === 'number' ? document.createTextNode(String(ch)) : ch);
  }
  return node;
}

function fmtDateShort(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ---------- Offline SVG QR Modal (Hospital PC -> iPad/iPhone) ----------

export function openQrModal({ url, title = 'Open in PathExam', subtitle = '' }) {
  const dlg = document.getElementById('dlg-pathexam-qr');
  if (!dlg) return;
  const body = dlg.querySelector('.obs-qr-body');
  if (!body) return;
  body.replaceChildren();

  if (!url) {
    body.append(el('p', { class: 'field-note', text: 'Enter your private PathExam Tailscale URL in Settings first (e.g. https://your-mac.tailnet.ts.net) to generate a scannable iPad link.' }));
    dlg.showModal();
    return;
  }

  const svgBox = el('div', { class: 'obs-qr-svg' });
  try {
    svgBox.innerHTML = qrSvg(url, { pixelSize: 216, margin: 4, label: `QR code for ${title}` });
  } catch (err) {
    svgBox.append(el('p', { class: 'field-note', text: err.message }));
  }

  const copyBtn = el('button', {
    type: 'button',
    class: 'btn ghost small',
    text: 'Copy link',
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(url);
        copyBtn.textContent = 'Copied';
        setTimeout(() => { copyBtn.textContent = 'Copy link'; }, 1600);
      } catch {
        copyBtn.textContent = 'Copy failed';
      }
    }
  });

  body.append(
    el('div', { class: 'obs-qr-heading', text: title }),
    subtitle ? el('p', { class: 'field-note', text: subtitle }) : null,
    svgBox,
    el('p', { class: 'obs-qr-url mono', text: url }),
    el('p', { class: 'field-note', text: 'Scan with your iPad or iPhone camera on Tailscale. PathExam opens directly to this slide or search after your normal sign-in.' }),
    el('div', { class: 'obs-qr-actions' },
      el('a', { class: 'btn primary small', href: url, target: '_blank', rel: 'noopener noreferrer', text: 'Open here \u2197' }),
      copyBtn
    )
  );
  dlg.showModal();
}

// ---------- Manual Pin / Relink Entity Modal ----------

export function openPinModal({ templateId, templateName, option, system, isCytology, catalog, currentOverride, onSave }) {
  const dlg = document.getElementById('dlg-pathexam-pin');
  if (!dlg) return;
  const body = dlg.querySelector('.obs-pin-body');
  if (!body) return;
  body.replaceChildren();

  if (!catalog || !Array.isArray(catalog.entities) || catalog.entities.length === 0) {
    body.append(el('p', { class: 'field-note', text: 'Sync or import your PathExam catalog first to pin this diagnosis to your reference slides.' }));
    dlg.showModal();
    return;
  }

  const selectedKeys = new Set(currentOverride?.keys || []);
  const normOpt = normalisePathologyText(option);
  const optWords = normOpt.split(/\s+/).filter((w) => w.length >= 3);

  const ranked = catalog.entities.map((e) => {
    const ne = normalisePathologyText(e.label);
    let score = selectedKeys.has(e.key) ? 1000 : 0;
    if (Boolean(e.isCytology) === Boolean(isCytology)) score += 30;
    if (system && e.system.toLowerCase().includes(system.toLowerCase().split(' ')[0])) score += 20;
    for (const w of optWords) if (ne.includes(w)) score += 15;
    return { entry: e, score };
  }).sort((a, b) => b.score - a.score || b.entry.count - a.entry.count);

  const searchInput = el('input', {
    class: 'input',
    type: 'search',
    placeholder: 'Filter PathExam slide bank entities\u2026',
    'aria-label': 'Filter PathExam entities'
  });
  const listWrap = el('div', { class: 'obs-pin-list' });
  const countLine = el('p', { class: 'field-note' });

  const renderList = () => {
    const q = normalisePathologyText(searchInput.value);
    const matches = q
      ? ranked.filter(({ entry }) => normalisePathologyText(`${entry.label} ${entry.system}`).includes(q))
      : ranked;
    countLine.textContent = `${selectedKeys.size} pinned \u00b7 showing ${Math.min(matches.length, 80)} of ${matches.length} PathExam entities`;
    listWrap.replaceChildren(
      ...matches.slice(0, 80).map(({ entry }) => {
        const checked = selectedKeys.has(entry.key);
        const cb = el('input', {
          type: 'checkbox',
          checked,
          onchange: () => {
            if (cb.checked) selectedKeys.add(entry.key);
            else selectedKeys.delete(entry.key);
            countLine.textContent = `${selectedKeys.size} pinned \u00b7 showing ${Math.min(matches.length, 80)} of ${matches.length} PathExam entities`;
          }
        });
        return el('label', { class: `obs-pin-row${checked ? ' is-selected' : ''}` },
          cb,
          el('span', { class: 'obs-pin-label', text: entry.label }),
          el('span', { class: 'obs-pin-meta', text: `${entry.system}${entry.isCytology ? ' \u00b7 Cyto' : ''} \u00b7 ${entry.count} slide${entry.count === 1 ? '' : 's'}` })
        );
      })
    );
  };

  searchInput.addEventListener('input', renderList);
  renderList();

  const actions = el('div', { class: 'dialog-actions obs-pin-actions' },
    currentOverride ? el('button', {
      type: 'button',
      class: 'btn ghost small',
      text: 'Reset auto match',
      onclick: () => { onSave(null); dlg.close(); }
    }) : null,
    el('button', {
      type: 'button',
      class: 'btn ghost small',
      text: 'Mark N/A',
      title: 'Exclude this entity from scan-gap counts',
      onclick: () => { onSave({ keys: [], ignore: true }); dlg.close(); }
    }),
    el('button', {
      type: 'button',
      class: 'btn primary small',
      text: 'Save pin',
      onclick: () => { onSave({ keys: [...selectedKeys], ignore: false }); dlg.close(); }
    })
  );

  body.append(
    el('div', { class: 'obs-pin-target' },
      el('strong', { text: option }),
      el('span', { class: 'muted', text: ` (${templateName || templateId} \u00b7 ${system})` })
    ),
    searchInput,
    countLine,
    listWrap,
    actions
  );
  dlg.showModal();
  searchInput.focus();
}

// ---------- PathExam Strip inside Field Reference Drawers ----------

export function buildPathExamDrawerStrip({
  templateId, templateName, option, system, isCytology,
  pathExamState, pathExamIndex, settings,
  onFlag, onPin, onOpenSettings, onOpenObservatory
}) {
  const catalog = pathExamState?.catalog || null;
  const overrides = pathExamState?.overrides || {};
  const baseUrl = settings?.baseUrl || '';
  const hasUrl = Boolean(baseUrl);
  const query = searchTermForEntity(option || templateName || '');

  const strip = el('div', { class: 'pathexam-strip', role: 'region', 'aria-label': 'My PathExam reference slides' });

  if (!catalog) {
    const browseUrl = hasUrl ? buildBrowseUrl(baseUrl, { q: query, system }) : '';
    strip.append(
      el('div', { class: 'pathexam-strip-head' },
        el('span', { class: 'pathexam-badge pathexam-badge-muted', text: 'PathExam not synced' }),
        el('span', { class: 'pathexam-strip-meta', text: option ? `Selected: ${option}` : 'Sync or import your zero-PHI PathExam catalog to see slide counts & scan gaps.' })
      ),
      el('div', { class: 'pathexam-strip-actions' },
        browseUrl ? el('a', { class: 'btn ghost small', href: browseUrl, target: '_blank', rel: 'noopener noreferrer', text: `Browse "${query}" \u2197` }) : null,
        browseUrl ? el('button', { type: 'button', class: 'btn ghost small', text: 'QR for iPad', onclick: () => openQrModal({ url: browseUrl, title: option || templateName, subtitle: 'PathExam Case Browser search' }) }) : null,
        el('button', { type: 'button', class: 'btn ghost small', text: 'Connect PathExam\u2026', onclick: () => onOpenSettings?.() })
      )
    );
    return strip;
  }

  const m = matchEntityToCatalog(
    { templateId, option: option || templateName, system, isCytology },
    pathExamIndex || catalog,
    overrides
  );
  const badgeClass = m.matchType === 'ignored'
    ? 'pathexam-badge-muted'
    : m.band === 'covered'
      ? 'pathexam-badge-covered'
      : m.band === 'thin'
        ? 'pathexam-badge-thin'
        : 'pathexam-badge-gap';
  const badgeText = m.matchType === 'ignored'
    ? 'Excluded from scan gaps'
    : m.count > 0
      ? `My PathExam slides (${m.count}${m.band === 'thin' ? ' \u00b7 thin' : ''})`
      : '0 in PathExam \u00b7 Scan gap';

  const normOpt = normalisePathologyText(option || templateName);
  const alreadyFlagged = (catalog.signoutFlags || []).some((f) => normalisePathologyText(f.entity) === normOpt)
    || (pathExamState?.pendingScanFlags || []).some((f) => normalisePathologyText(f.entity) === normOpt);

  const head = el('div', { class: 'pathexam-strip-head' },
    el('span', { class: `pathexam-badge ${badgeClass}`, text: badgeText }),
    m.matchType === 'pinned' ? el('span', { class: 'pathexam-chip', text: 'Pinned' }) : null,
    el('span', {
      class: 'pathexam-strip-meta',
      text: m.matchedEntries.length
        ? m.matchedEntries.map((e) => `${e.label} (${e.count})`).join(' \u00b7 ')
        : (option ? `No PathExam match for "${option}"` : 'Select a diagnosis above to match your PathExam slide bank.')
    })
  );

  const actions = el('div', { class: 'pathexam-strip-actions' });

  // Direct slide deep links (#case/<id>)
  const slideIds = m.caseIds.slice(0, 5);
  if (hasUrl && slideIds.length) {
    slideIds.forEach((cid, i) => {
      actions.append(el('a', {
        class: 'btn primary small pathexam-slide-btn',
        href: buildCaseUrl(baseUrl, cid),
        target: '_blank',
        rel: 'noopener noreferrer',
        title: `Open PathExam slide #${cid}`,
        text: `Slide ${i + 1} \u2197`
      }));
    });
  } else if (!hasUrl && slideIds.length) {
    actions.append(el('button', {
      type: 'button',
      class: 'btn ghost small',
      text: 'Set PathExam URL to open slides',
      onclick: () => onOpenSettings?.()
    }));
  }

  // Browse all in PathExam
  const primaryQrUrl = hasUrl
    ? (slideIds.length ? buildCaseUrl(baseUrl, slideIds[0]) : buildBrowseUrl(baseUrl, { q: m.query, system }))
    : '';
  const browseUrl = hasUrl ? buildBrowseUrl(baseUrl, { q: m.query, system }) : '';

  if (browseUrl) {
    actions.append(el('a', {
      class: 'btn ghost small',
      href: browseUrl,
      target: '_blank',
      rel: 'noopener noreferrer',
      text: slideIds.length > 5 ? `Browse all (${m.count}) \u2197` : 'Browse PathExam \u2197'
    }));
  }

  // Linked Learn lesson chip(s)
  const lessonMap = new Map((catalog.lessons || []).map((l) => [l.slug, l]));
  for (const slug of m.lessonSlugs.slice(0, 2)) {
    const les = lessonMap.get(slug);
    const lUrl = hasUrl ? buildLessonUrl(baseUrl, slug) : '';
    if (lUrl) {
      actions.append(el('a', {
        class: 'btn ghost small pathexam-lesson-btn',
        href: lUrl,
        target: '_blank',
        rel: 'noopener noreferrer',
        text: `Learn: ${les?.title || slug} \u2197`
      }));
    }
  }

  // QR for iPad (offline SVG!)
  if (primaryQrUrl) {
    actions.append(el('button', {
      type: 'button',
      class: 'btn ghost small',
      text: 'QR for iPad',
      title: 'Generate an offline QR code to open this slide on iPad / iPhone over Tailscale',
      onclick: () => openQrModal({
        url: primaryQrUrl,
        title: option || templateName,
        subtitle: slideIds.length ? `PathExam Case #${slideIds[0]} (${m.count} slide${m.count === 1 ? '' : 's'} matched)` : 'PathExam Case Browser search'
      })
    }));
  }

  // Pin / Relink entity
  if (option) {
    actions.append(el('button', {
      type: 'button',
      class: 'btn ghost small',
      text: m.override ? 'Relink\u2026' : 'Pin / Relink\u2026',
      onclick: () => onPin?.({ templateId, templateName, option, system, isCytology, currentOverride: m.override })
    }));
  }

  // Flag to scan when 0 or 1 slide
  if (option && m.band !== 'covered' && m.matchType !== 'ignored') {
    actions.append(el('button', {
      type: 'button',
      class: `btn ghost small${alreadyFlagged ? ' is-flagged' : ''}`,
      disabled: alreadyFlagged,
      text: alreadyFlagged ? 'Flagged to scan \u2713' : '+ Flag to scan',
      onclick: () => onFlag?.({ entity: option, templateId, system, priority: m.band === 'gap' ? 'high' : 'medium' })
    }));
  }

  actions.append(el('button', {
    type: 'button',
    class: 'btn ghost small',
    text: 'Coverage matrix',
    onclick: () => onOpenObservatory?.('coverage')
  }));

  strip.append(head, actions);
  return strip;
}

// ---------- Clinical Observatory 4-Tab Modal ----------

export function createObservatoryController(ctx) {
  const state = {
    activeTab: 'coverage',
    search: '',
    bandFilter: 'all', // all | gap | thin | covered | wishlist | flagged
    systemFilter: '',
    aiBusy: false,
    aiSuggestions: [],
    cohortLoading: false,
    cohortError: '',
    cohortRows: null,
    cohortCachedAt: ''
  };

  const dlg = () => document.getElementById('dlg-observatory');
  const bodyEl = () => dlg()?.querySelector('#obs-body');
  const statusEl = () => dlg()?.querySelector('#obs-status');

  function setActiveTab(tab) {
    state.activeTab = tab;
    const d = dlg();
    if (!d) return;
    d.querySelectorAll('.obs-tab').forEach((btn) => {
      const act = btn.dataset.tab === tab;
      btn.setAttribute('aria-selected', String(act));
      btn.classList.toggle('is-active', act);
    });
    if (tab !== 'coverage' && !state.cohortRows && !state.cohortLoading && ctx.isSignedIn()) {
      ensureCohort(false);
    }
    render();
  }

  async function ensureCohort(force = false) {
    state.cohortLoading = true;
    state.cohortError = '';
    render();
    try {
      const res = await ctx.loadCohort({ force });
      state.cohortRows = res.rows || [];
      state.cohortCachedAt = res.cachedAt || '';
    } catch (err) {
      state.cohortError = err?.message || 'Could not load saved cases from Google Drive.';
    } finally {
      state.cohortLoading = false;
      render();
    }
  }

  function render() {
    const body = bodyEl();
    if (!body) return;
    body.replaceChildren();
    const stLine = statusEl();
    const peState = ctx.getPathExamState();
    if (stLine) {
      stLine.textContent = peState?.catalog
        ? `PathExam catalog: ${peState.catalog.totalSlides} slides \u00b7 ${peState.catalog.totalEntities} entities${peState.catalog.generatedAt ? ` (${fmtDateShort(peState.catalog.generatedAt)})` : ''}`
        : 'PathExam catalog not synced yet \u2014 sync live over Tailscale or import JSON.';
    }

    if (state.activeTab === 'coverage') renderCoverageTab(body);
    else if (state.activeTab === 'guidelines') renderGuidelinesTab(body);
    else if (state.activeTab === 'qa') renderQaTab(body);
    else if (state.activeTab === 'readiness') renderReadinessTab(body);
  }

  // ----- TAB 1: PathExam Coverage & Scan-Gap Matrix -----
  function renderCoverageTab(container) {
    const entityCat = ctx.getEntityCatalog();
    const peState = ctx.getPathExamState();
    const settings = ctx.getPathExamSettings();
    const baseUrl = settings?.baseUrl || '';

    if (!entityCat) {
      container.append(el('p', { class: 'field-note', text: 'Loading template entity catalog\u2026' }));
      return;
    }

    const report = computeCoverageReport(entityCat, peState.catalog, peState.overrides, peState.pendingScanFlags);
    const pendingCount = (peState.pendingScanFlags || []).length;

    // Top action bar
    const actionBar = el('div', { class: 'obs-toolbar' },
      el('button', {
        type: 'button',
        class: 'btn primary small',
        text: 'Sync live from PathExam',
        title: 'Fetch zero-PHI catalog from your configured PathExam Tailscale URL',
        onclick: async () => { await ctx.syncPathExamLive(); render(); }
      }),
      el('button', {
        type: 'button',
        class: 'btn ghost small',
        text: 'Import catalog JSON\u2026',
        onclick: () => ctx.promptImportCatalog(() => render())
      }),
      peState.catalog ? el('button', {
        type: 'button',
        class: 'btn ghost small',
        disabled: state.aiBusy,
        text: state.aiBusy ? 'AI suggesting\u2026' : 'AI suggest unmapped',
        title: 'Send zero-PHI unmapped entity strings to Vertex AI to propose PathExam matches for your approval',
        onclick: () => runAiSuggest(report, peState.catalog)
      }) : null,
      pendingCount > 0 ? el('button', {
        type: 'button',
        class: 'btn ghost small',
        text: `Export ${pendingCount} scan flag${pendingCount === 1 ? '' : 's'}`,
        onclick: () => ctx.exportPendingFlags()
      }) : null,
      el('button', {
        type: 'button',
        class: 'btn ghost small',
        text: 'PathExam Settings\u2026',
        onclick: () => { dlg()?.close(); ctx.openSettings(); }
      })
    );
    container.append(actionBar);

    // KPI summary strip
    container.append(el('div', { class: 'obs-kpi-grid' },
      kpiCard(String(report.totalEntities), 'Template entities', `${report.templates.length} clinical templates`),
      kpiCard(`${report.covered} (${report.pctCovered}%)`, 'Covered (\u22652 slides)', 'Ready reference bank', 'ok'),
      kpiCard(String(report.thin), 'Thin (1 slide)', 'Worth scanning 1 more', 'warn'),
      kpiCard(String(report.gap), 'Needs scan (0)', 'Scan-gap priority', 'alert')
    ));

    // AI suggestion review banner (if any pending AI suggestions)
    if (state.aiSuggestions.length > 0 && peState.catalog) {
      const catByKey = new Map(peState.catalog.entities.map((e) => [e.key, e]));
      const aiBox = el('div', { class: 'obs-card obs-ai-box' },
        el('div', { class: 'obs-card-head' },
          el('strong', { text: `AI mapping suggestions (${state.aiSuggestions.length}) \u2014 zero-PHI review` }),
          el('div', { class: 'obs-row-actions' },
            el('button', {
              type: 'button',
              class: 'btn primary small',
              text: 'Accept all',
              onclick: async () => {
                const patch = {};
                for (const s of state.aiSuggestions) patch[s.id] = { keys: s.keys, ignore: false };
                state.aiSuggestions = [];
                await ctx.saveOverridesBatch(patch);
                render();
              }
            }),
            el('button', {
              type: 'button',
              class: 'btn ghost small',
              text: 'Dismiss',
              onclick: () => { state.aiSuggestions = []; render(); }
            })
          )
        ),
        el('div', { class: 'obs-ai-list' }, ...state.aiSuggestions.map((s) => {
          const labels = s.keys.map((k) => catByKey.get(k)?.label || k).join(' + ');
          return el('div', { class: 'obs-ai-item' },
            el('div', {},
              el('strong', { text: s.entityLabel || s.id }),
              document.createTextNode(' \u2192 '),
              el('span', { class: 'obs-ai-target', text: labels }),
              s.reason ? el('div', { class: 'field-note', text: s.reason }) : null
            ),
            el('button', {
              type: 'button',
              class: 'btn ghost small',
              text: 'Accept',
              onclick: async () => {
                state.aiSuggestions = state.aiSuggestions.filter((x) => x.id !== s.id);
                await ctx.saveOverridesBatch({ [s.id]: { keys: s.keys, ignore: false } });
                render();
              }
            })
          );
        }))
      );
      container.append(aiBox);
    }

    // Organ-system coverage bars
    const sysCard = el('div', { class: 'obs-card' },
      el('div', { class: 'obs-card-head' },
        el('h3', { text: 'Coverage by organ system' }),
        state.systemFilter ? el('button', {
          type: 'button',
          class: 'btn ghost small',
          text: `Clear organ filter (${state.systemFilter})`,
          onclick: () => { state.systemFilter = ''; render(); }
        }) : el('span', { class: 'field-note', text: 'Click a system to filter below' })
      ),
      el('div', { class: 'obs-sys-bars' }, ...report.systems.map((s) => {
        const covW = s.total ? (100 * s.covered) / s.total : 0;
        const thinW = s.total ? (100 * s.thin) / s.total : 0;
        const active = state.systemFilter === s.system;
        return el('button', {
          type: 'button',
          class: `obs-bar-row${active ? ' is-active' : ''}`,
          onclick: () => { state.systemFilter = active ? '' : s.system; render(); }
        },
        el('span', { class: 'obs-bar-name', text: s.system }),
        el('span', { class: 'obs-bar-track' },
          el('i', { class: 'obs-bar-ok', style: `width:${covW.toFixed(1)}%` }),
          el('i', { class: 'obs-bar-warn', style: `width:${thinW.toFixed(1)}%` })
        ),
        el('span', { class: 'obs-bar-num mono', text: `${s.covered}/${s.total} (${s.pctCovered}%)` }));
      }))
    );
    container.append(sysCard);

    // Search + Filter bar
    const qInput = el('input', {
      class: 'input',
      type: 'search',
      value: state.search,
      placeholder: 'Search entity, template or organ\u2026',
      'aria-label': 'Search template entities'
    });
    let searchTimer = null;
    qInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { state.search = qInput.value; render(); }, 180);
    });

    const filters = [
      ['all', `All (${report.totalEntities})`],
      ['gap', `Needs scan (${report.gap})`],
      ['thin', `Thin (${report.thin})`],
      ['covered', `Covered (${report.covered})`],
      ['wishlist', 'Wish-List priority'],
      ['flagged', 'Flagged']
    ];
    const filterBar = el('div', { class: 'obs-filter-bar' },
      qInput,
      el('div', { class: 'obs-chip-group' }, ...filters.map(([id, label]) => el('button', {
        type: 'button',
        class: `chip${state.bandFilter === id ? ' is-active' : ''}`,
        'aria-pressed': String(state.bandFilter === id),
        text: label,
        onclick: () => { state.bandFilter = id; render(); }
      })))
    );
    container.append(filterBar);

    // Filtered template accordions
    const qNorm = normalisePathologyText(state.search);
    const matchedTemplates = [];
    for (const tpl of report.templates) {
      if (state.systemFilter && tpl.system !== state.systemFilter) continue;
      const rows = tpl.rows.filter((r) => {
        if (state.bandFilter === 'gap' && r.band !== 'gap') return false;
        if (state.bandFilter === 'thin' && r.band !== 'thin') return false;
        if (state.bandFilter === 'covered' && r.band !== 'covered') return false;
        if (state.bandFilter === 'wishlist' && !r.isWishlistPriority) return false;
        if (state.bandFilter === 'flagged' && !r.isFlagged) return false;
        if (qNorm && !normalisePathologyText(`${r.option} ${tpl.name} ${tpl.system}`).includes(qNorm)) return false;
        return true;
      });
      if (rows.length > 0) matchedTemplates.push({ tpl, rows });
    }

    if (matchedTemplates.length === 0) {
      container.append(el('p', { class: 'field-note', text: 'No template entities match the current filter.' }));
      return;
    }

    const listWrap = el('div', { class: 'obs-tpl-list' });
    const expandFirst = matchedTemplates.length <= 4 || Boolean(qNorm);

    for (const { tpl, rows } of matchedTemplates.slice(0, 60)) {
      const det = el('details', { class: 'obs-accordion', open: expandFirst },
        el('summary', { class: 'obs-accordion-head' },
          el('span', { class: 'obs-accordion-title' },
            el('strong', { text: tpl.name }),
            el('span', { class: 'obs-pill-muted', text: tpl.system }),
            tpl.isCytology ? el('span', { class: 'obs-pill-muted', text: 'Cytology' }) : null
          ),
          el('span', { class: 'obs-accordion-stats mono', text: `${tpl.covered}/${tpl.total} covered \u00b7 ${tpl.thin} thin \u00b7 ${tpl.gap} gap` })
        ),
        el('div', { class: 'obs-table-wrap' },
          el('table', { class: 'obs-table' },
            el('thead', {}, el('tr', {},
              el('th', { text: 'Template entity' }),
              el('th', { text: 'PathExam status' }),
              el('th', { text: 'Actions' })
            )),
            el('tbody', {}, ...rows.map((r) => {
              const bCls = r.band === 'covered' ? 'pathexam-badge-covered' : r.band === 'thin' ? 'pathexam-badge-thin' : 'pathexam-badge-gap';
              const bTxt = r.matchType === 'ignored'
                ? 'N/A'
                : r.count > 0
                  ? `${r.count} slide${r.count === 1 ? '' : 's'}`
                  : 'Needs scan';
              const targetUrl = baseUrl
                ? (r.caseIds.length ? buildCaseUrl(baseUrl, r.caseIds[0]) : buildBrowseUrl(baseUrl, { q: r.query, system: r.system }))
                : '';
              return el('tr', {},
                el('td', {},
                  el('div', { class: 'obs-ent-name', text: r.option }),
                  r.isWishlistPriority ? el('span', { class: 'obs-pill-warn', text: 'Wish-List' }) : null,
                  r.matchType === 'pinned' ? el('span', { class: 'pathexam-chip', text: 'Pinned' }) : null
                ),
                el('td', {},
                  el('span', { class: `pathexam-badge ${bCls}`, text: bTxt }),
                  r.matchedEntries.length ? el('div', { class: 'obs-match-sub', text: r.matchedEntries.map((e) => e.label).join(' \u00b7 ') }) : null
                ),
                el('td', { class: 'obs-cell-actions' },
                  targetUrl ? el('a', {
                    class: 'btn ghost small',
                    href: targetUrl,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    text: r.caseIds.length ? 'Open \u2197' : 'Browse \u2197'
                  }) : null,
                  targetUrl ? el('button', {
                    type: 'button',
                    class: 'btn ghost small',
                    text: 'QR',
                    onclick: () => openQrModal({ url: targetUrl, title: r.option, subtitle: `${tpl.name} \u00b7 ${r.count} slide(s)` })
                  }) : null,
                  peState.catalog ? el('button', {
                    type: 'button',
                    class: 'btn ghost small',
                    text: 'Pin',
                    onclick: () => openPinModal({
                      templateId: tpl.id,
                      templateName: tpl.name,
                      option: r.option,
                      system: r.system,
                      isCytology: r.isCytology,
                      catalog: peState.catalog,
                      currentOverride: r.override,
                      onSave: async (ov) => { await ctx.saveOverride(tpl.id, r.option, ov); render(); }
                    })
                  }) : null,
                  r.band !== 'covered' && r.matchType !== 'ignored' ? el('button', {
                    type: 'button',
                    class: `btn ghost small${r.isFlagged ? ' is-flagged' : ''}`,
                    disabled: r.isFlagged,
                    text: r.isFlagged ? 'Flagged \u2713' : '+ Flag',
                    onclick: async () => {
                      await ctx.flagEntityToScan({ entity: r.option, templateId: tpl.id, system: r.system, priority: r.band === 'gap' ? 'high' : 'medium' });
                      render();
                    }
                  }) : null
                )
              );
            }))
          )
        )
      );
      listWrap.append(det);
    }
    container.append(listWrap);
  }

  async function runAiSuggest(report, pathexamCatalog) {
    const qNorm = normalisePathologyText(state.search);
    const unmapped = [];
    for (const tpl of report.templates) {
      if (state.systemFilter && tpl.system !== state.systemFilter) continue;
      for (const r of tpl.rows) {
        if (r.band !== 'gap' || r.override) continue;
        if (qNorm && !normalisePathologyText(`${r.option} ${tpl.name}`).includes(qNorm)) continue;
        unmapped.push(r);
      }
    }
    if (unmapped.length === 0) {
      ctx.toast('No unmapped entities in the current view.');
      return;
    }
    state.aiBusy = true;
    render();
    try {
      const { promptText } = buildAiSuggestPrompt(unmapped, pathexamCatalog, { maxBatch: 30 });
      const reply = await ctx.callAiRaw(promptText);
      const parsed = parseAiSuggestResponse(reply, pathexamCatalog);
      const labelById = new Map(unmapped.map((r) => [overrideKeyFor(r.templateId, r.option), `${r.option} (${r.templateName})`]));
      state.aiSuggestions = parsed.map((s) => ({ ...s, entityLabel: labelById.get(s.id) || s.id }));
      if (state.aiSuggestions.length === 0) ctx.toast('AI found no additional confident matches in this batch.');
    } catch (err) {
      ctx.toast(err?.message || 'AI mapping suggestion failed.');
    } finally {
      state.aiBusy = false;
      render();
    }
  }

  // ----- Cohort Header Helper (Tabs 2, 3, 4) -----
  function renderCohortBar(container) {
    if (!ctx.isSignedIn()) {
      container.append(el('div', { class: 'obs-card obs-empty-drive' },
        el('p', { text: 'Sign in to Google Drive to load your saved Sign-out cases for retrospective cohort stage migration, clinical QA, and readiness trends.' }),
        el('button', {
          type: 'button',
          class: 'btn primary small',
          text: 'Sign in to Google Drive',
          onclick: async () => { await ctx.signInAndRefresh(); ensureCohort(true); }
        })
      ));
      return false;
    }
    const bar = el('div', { class: 'obs-toolbar' },
      el('span', {
        class: 'field-note',
        text: state.cohortLoading
          ? 'Loading saved cases from Google Drive\u2026'
          : state.cohortRows
            ? `Analysed ${state.cohortRows.length} saved case${state.cohortRows.length === 1 ? '' : 's'}${state.cohortCachedAt ? ` \u00b7 cached ${fmtDateShort(state.cohortCachedAt)}` : ''}`
            : 'Cohort not loaded yet.'
      }),
      el('button', {
        type: 'button',
        class: 'btn ghost small',
        disabled: state.cohortLoading,
        text: state.cohortLoading ? 'Refreshing\u2026' : 'Refresh from Drive',
        onclick: () => ensureCohort(true)
      })
    );
    container.append(bar);
    if (state.cohortError) {
      container.append(el('p', { class: 'obs-error', text: state.cohortError }));
      return false;
    }
    return Array.isArray(state.cohortRows);
  }

  // ----- TAB 2: Living Guidelines & Cohort Stage Migration -----
  function renderGuidelinesTab(container) {
    const ok = renderCohortBar(container);
    if (!ok) return;
    const protocols = computeStageMigrationReport(state.cohortRows);

    container.append(el('p', {
      class: 'field-note',
      text: 'Retrospectively re-stages your saved Drive cases across staging editions without altering any saved or printed report text. Click any accession pill to open that case.'
    }));

    for (const p of protocols) {
      const card = el('div', { class: 'obs-card' },
        el('div', { class: 'obs-card-head' },
          el('h3', { text: `${p.title} \u00b7 ${p.editionA} \u2194 ${p.editionB}` }),
          el('span', { class: 'mono field-note', text: `${p.total} case${p.total === 1 ? '' : 's'}` })
        )
      );

      if (p.total === 0) {
        card.append(el('p', { class: 'field-note', text: `No saved ${p.title.toLowerCase()} cases found in your Sign-out sheet yet.` }));
      } else {
        card.append(
          el('div', { class: 'obs-kpi-grid obs-kpi-compact' },
            kpiCard(String(p.total), 'Total cases', ''),
            kpiCard(String(p.upstaged), 'Upstaged', `${p.editionA} \u2192 ${p.editionB}`, p.upstaged ? 'alert' : ''),
            kpiCard(String(p.downstaged), 'Downstaged', `${p.editionA} \u2192 ${p.editionB}`, p.downstaged ? 'ok' : ''),
            kpiCard(String(p.unchanged), 'Unchanged', p.unassigned ? `${p.unassigned} incomplete` : '')
          ),
          el('div', { class: 'obs-table-wrap' },
            el('table', { class: 'obs-table' },
              el('thead', {}, el('tr', {},
                el('th', { text: p.editionA }),
                el('th', { text: p.editionB }),
                el('th', { text: 'Shift' }),
                el('th', { text: 'Cases' }),
                el('th', { text: 'Accessions' })
              )),
              el('tbody', {}, ...p.migrations.map((m) => el('tr', {},
                el('td', { class: 'mono', text: m.from }),
                el('td', { class: 'mono', text: m.to }),
                el('td', {}, el('span', {
                  class: `pathexam-badge ${m.direction === 'up' ? 'pathexam-badge-gap' : m.direction === 'down' ? 'pathexam-badge-covered' : 'pathexam-badge-muted'}`,
                  text: m.direction === 'up' ? 'Upstaged' : m.direction === 'down' ? 'Downstaged' : 'Same'
                })),
                el('td', { class: 'mono', text: String(m.count) }),
                el('td', { class: 'obs-acc-list' }, ...m.accessions.slice(0, 8).map((acc) => el('button', {
                  type: 'button',
                  class: 'obs-acc-pill mono',
                  text: acc,
                  onclick: () => { dlg()?.close(); ctx.openCaseByAccession(acc); }
                })))
              )))
            )
          )
        );
      }
      container.append(card);
    }
  }

  // ----- TAB 3: Clinical QA & Calibration -----
  function renderQaTab(container) {
    const ok = renderCohortBar(container);
    if (!ok) return;
    const qa = computeClinicalQa(state.cohortRows);

    const grid = el('div', { class: 'obs-qa-grid' });

    // 1. Prostate Biopsy QA
    const pr = qa.prostate;
    const ggTotal = Object.values(pr.gradeGroups).reduce((a, b) => a + b, 0);
    grid.append(el('div', { class: 'obs-card' },
      el('h3', { text: 'Prostate Biopsy QA' }),
      pr.parts === 0
        ? el('p', { class: 'field-note', text: 'No saved prostate biopsy parts yet.' })
        : el('div', {},
          el('div', { class: 'obs-stat-row' },
            el('span', { text: `${pr.caseCount} cases \u00b7 ${pr.parts} parts` }),
            el('span', { class: 'mono', text: `Positivity: ${pr.positivityPct ?? '\u2014'}%` }),
            el('span', { class: 'mono', text: `MRI-targeted: ${pr.targetedPct ?? '\u2014'}% vs Systematic: ${pr.systematicPct ?? '\u2014'}%` })
          ),
          el('h4', { class: 'obs-subhead', text: 'Gleason Grade Group distribution' }),
          renderMiniBars(Object.entries(pr.gradeGroups), ggTotal),
          el('h4', { class: 'obs-subhead', text: '% Gleason Pattern 4' }),
          renderMiniBars(Object.entries(pr.gp4Buckets), Object.values(pr.gp4Buckets).reduce((a, b) => a + b, 0))
        )
    ));

    // 2. GI & Cancer Resection QA
    const { crc, polyps, gastric } = qa;
    grid.append(el('div', { class: 'obs-card' },
      el('h3', { text: 'GI & Colorectal QA' }),
      (crc.cases + polyps.parts + gastric.parts) === 0
        ? el('p', { class: 'field-note', text: 'No saved GI biopsy, polyp or colorectal resection cases yet.' })
        : el('div', {},
          el('div', { class: 'obs-stat-list' },
            statLine('Colorectal \u226512 LN harvest', crc.lnAssessed ? `${crc.lnCompliancePct}% (${crc.lnGe12}/${crc.lnAssessed}, mean ${crc.lnMean} LN)` : 'No resections'),
            statLine('Colorectal positive margin', crc.marginAssessed ? `${crc.marginPositivePct}% (${crc.marginPositive}/${crc.marginAssessed})` : 'No resections'),
            statLine('Colonic polyp SSL / HGD', polyps.parts ? `SSL ${polyps.sslPct}% (${polyps.sslCount}/${polyps.parts}) \u00b7 HGD ${polyps.hgdPct}% (${polyps.hgdCount})` : 'No polyps'),
            statLine('Gastric H. pylori / IM / Atrophy', gastric.parts ? `HP ${gastric.hpPct}% \u00b7 IM ${gastric.imPct}% \u00b7 Atrophy ${gastric.atrophyPct}% (n=${gastric.parts})` : 'No gastric biopsies')
          ),
          polyps.parts > 0 ? el('div', {},
            el('h4', { class: 'obs-subhead', text: 'Colonic polyp subtypes' }),
            renderMiniBars(Object.entries(polyps.types).sort((a, b) => b[1] - a[1]).slice(0, 6), polyps.parts)
          ) : null
        )
    ));

    // 3. Frozen Section QA
    const fr = qa.frozen;
    grid.append(el('div', { class: 'obs-card' },
      el('h3', { text: 'Frozen Section QA' }),
      fr.parts === 0
        ? el('p', { class: 'field-note', text: 'No saved frozen section cases yet.' })
        : el('div', { class: 'obs-stat-list' },
          statLine('Total frozen parts', String(fr.parts)),
          statLine('Paraffin concordance', fr.correlatedTotal ? `${fr.concordancePct}% (${fr.concordant}/${fr.correlatedTotal})` : 'No correlation recorded'),
          statLine('Deferral rate', `${fr.deferralPct ?? 0}% (${fr.deferred}/${fr.parts})`),
          Object.keys(fr.reasons).length ? statLine('Discordance causes', Object.entries(fr.reasons).map(([k, v]) => `${k}: ${v}`).join(' \u00b7 ')) : null
        )
    ));

    // 4. IHC Stain Utilisation Radar
    const ihc = qa.ihc;
    grid.append(el('div', { class: 'obs-card' },
      el('h3', { text: 'IHC Stain Utilisation Radar' }),
      ihc.casesWithIhc === 0
        ? el('p', { class: 'field-note', text: 'No in-house IHC stains detected in saved cases yet.' })
        : el('div', {},
          el('div', { class: 'obs-stat-row' },
            el('span', { text: `${ihc.casesWithIhc} cases with IHC` }),
            el('span', { class: 'mono', text: `Mean panel: ${ihc.avgPanelSize} stains/case` })
          ),
          renderMiniBars(ihc.topStains.slice(0, 12).map((s) => [s.name, s.count]), ihc.topStains[0]?.count || 1),
          ihc.widePanels.length ? el('details', { class: 'obs-wide-panels' },
            el('summary', { class: 'field-note', text: `Wide panels (\u22658 stains): ${ihc.widePanels.length} case${ihc.widePanels.length === 1 ? '' : 's'}` }),
            el('ul', { class: 'obs-simple-list' }, ...ihc.widePanels.map((wp) => el('li', {},
              el('button', { type: 'button', class: 'obs-acc-pill mono', text: wp.accession, onclick: () => { dlg()?.close(); ctx.openCaseByAccession(wp.accession); } }),
              document.createTextNode(` (${wp.count}): ${wp.stains.join(', ')}`)
            )))
          ) : null
        )
    ));

    container.append(grid);
  }

  // ----- TAB 4: Readiness & Personal Blind-Spot Radar -----
  function renderReadinessTab(container) {
    const ok = renderCohortBar(container);
    if (!ok) return;
    const rd = computeReadinessBlindSpots(state.cohortRows, ctx.getAiLog());
    const baseUrl = ctx.getPathExamSettings()?.baseUrl || '';

    container.append(el('div', { class: 'obs-kpi-grid' },
      kpiCard(rd.meanScore != null ? `${rd.meanScore}/100` : '\u2014', 'Mean readiness', `${rd.scoredCount} scored cases`, rd.meanScore >= 85 ? 'ok' : rd.meanScore >= 65 ? 'warn' : ''),
      kpiCard(String(rd.bands.ready), 'Ready (\u226585)', 'Sign-out ready', 'ok'),
      kpiCard(String(rd.bands.review), 'Review (65\u201384)', 'Minor items', 'warn'),
      kpiCard(String(rd.bands.attention), 'Attention (<65)', 'Needs close check', rd.bands.attention ? 'alert' : '')
    ));

    // Recent readiness trend strip
    if (rd.recentTrend.length > 0) {
      container.append(el('div', { class: 'obs-card' },
        el('h3', { text: `Recent readiness trend (last ${rd.recentTrend.length} scored cases)` }),
        el('div', { class: 'obs-spark' }, ...rd.recentTrend.map((pt) => el('button', {
          type: 'button',
          class: `obs-spark-bar ${pt.score >= 85 ? 'ok' : pt.score >= 65 ? 'warn' : 'alert'}`,
          style: `height:${Math.max(14, pt.score)}%`,
          title: `${pt.accession} (${pt.template}): ${pt.score}/100`,
          onclick: () => { dlg()?.close(); ctx.openCaseByAccession(pt.accession); }
        })))
      ));
    }

    // Personal Blind-Spot Radar
    const bsCard = el('div', { class: 'obs-card' },
      el('h3', { text: 'Personal Blind-Spot Radar' }),
      rd.topBlindSpots.length === 0
        ? el('p', { class: 'field-note', text: 'No recurring check or AI audit blind spots recorded yet. As you review and sign out cases, recurring catches will surface here with direct PathExam revision links.' })
        : el('div', { class: 'obs-table-wrap' },
          el('table', { class: 'obs-table' },
            el('thead', {}, el('tr', {},
              el('th', { text: 'Recurring catch' }),
              el('th', { text: 'Template' }),
              el('th', { text: 'Count' }),
              el('th', { text: 'Study' })
            )),
            el('tbody', {}, ...rd.topBlindSpots.map((b) => {
              const searchQ = searchTermForEntity(b.template.replace(/_/g, ' '));
              const peUrl = baseUrl ? buildBrowseUrl(baseUrl, { q: searchQ }) : '';
              return el('tr', {},
                el('td', {}, el('div', { text: b.label }), el('span', { class: 'obs-pill-muted', text: b.source })),
                el('td', { class: 'mono', text: b.template }),
                el('td', { class: 'mono', text: String(b.count) }),
                el('td', {}, peUrl ? el('a', { class: 'btn ghost small', href: peUrl, target: '_blank', rel: 'noopener noreferrer', text: 'PathExam \u2197' }) : el('span', { class: 'muted', text: '\u2014' }))
              );
            }))
          )
        )
    );
    container.append(bsCard);
  }

  return {
    open(initialTab = 'coverage') {
      const d = dlg();
      if (!d) return;
      if (!d.dataset.wired) {
        d.dataset.wired = '1';
        d.querySelectorAll('.obs-tab').forEach((btn) => {
          btn.addEventListener('click', () => setActiveTab(btn.dataset.tab));
        });
      }
      setActiveTab(initialTab);
      if (!d.open) d.showModal();
    },
    render
  };
}

function kpiCard(value, label, sub = '', tone = '') {
  return el('div', { class: `obs-kpi${tone ? ` is-${tone}` : ''}` },
    el('div', { class: 'obs-kpi-val mono', text: value }),
    el('div', { class: 'obs-kpi-label', text: label }),
    sub ? el('div', { class: 'obs-kpi-sub', text: sub }) : null
  );
}

function statLine(label, value) {
  return el('div', { class: 'obs-stat-line' },
    el('span', { class: 'obs-stat-k', text: label }),
    el('span', { class: 'obs-stat-v mono', text: value })
  );
}

function renderMiniBars(entries, denom) {
  const max = Math.max(1, Number(denom) || 1);
  return el('div', { class: 'obs-mini-bars' }, ...entries.map(([name, val]) => {
    const pct = Math.min(100, Math.round((100 * val) / max));
    return el('div', { class: 'obs-mini-row' },
      el('span', { class: 'obs-mini-name', text: name }),
      el('span', { class: 'obs-bar-track' }, el('i', { class: 'obs-bar-ok', style: `width:${pct}%` })),
      el('span', { class: 'obs-mini-val mono', text: String(val) })
    );
  }));
}
