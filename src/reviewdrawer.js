/**
 * Slide-over Review & Proofread Drawer (lazy-loaded on first open).
 *
 * Docks over the middle Part column (#histo) on desktop — mirroring how
 * #ref-drawer slides over #report — so the entire right-hand Report column
 * remains a full-size, untruncated Live Proofread Preview while the consultant
 * chats with Gemini 4 Neon (HIGH), inspects Readiness & Checks, and manages
 * Drive-synced scoped preferences.
 */

import { buildQuickPrompts } from './reviewchat.js';
import { formatRuleScope, filterRulesForCase } from './aifeedback.js';

const KIND_META = {
  clinical: { label: 'CLINICAL', cls: 'is-clinical' },
  check: { label: 'CHECK', cls: 'is-check' },
  typo: { label: 'TYPO', cls: 'is-typo' },
  style: { label: 'STYLE', cls: 'is-style' },
  note: { label: 'NOTE', cls: 'is-note' }
};

function fmtFieldVal(v) {
  if (Array.isArray(v)) return v.length ? v.join(', ') : '(none)';
  if (v === true) return 'ticked';
  if (v === false) return 'not ticked';
  const s = String(v ?? '').trim();
  return s || '(blank)';
}

/**
 * Render the Slide-over Review & Proofread Drawer inside `container`.
 * Preserves scroll position and active composer draft across re-renders.
 */
export function renderReviewDrawerContent(container, ctx) {
  const {
    el,
    drawerState,
    caseState,
    schemas = [],
    manifest = [],
    readiness = null,
    engineIssues = [],
    ruleReviewItems = [],
    allRules = [],
    enforceBritish = false,
    aiRulesStatus = '',
    aiOn = false,
    useVertex = false,
    targetModel = 'Gemini 4 Neon',
    tickedCount = 0,
    canUndo = false,
    legacyProofNode = null,
    reconcileNode = null,
    bridgeNode = null,
    blockCheckNode = null,
    guidelineNode = null,
    partProgressMeta = null,
    onClose = () => {},
    onSelectTab = () => {},
    onSelectTier = () => {},
    onRunReview = () => {},
    onSendChat = () => {},
    onStopChat = () => {},
    onClearChat = () => {},
    onToggleItem = () => {},
    onApplySingle = () => {},
    onApplyTicked = () => {},
    onDismissItem = () => {},
    onHoverSection = () => {},
    onUndo = () => {},
    onSaveRememberRule = () => {},
    onDismissRememberRule = () => {},
    onAddRule = () => {},
    onToggleRule = () => {},
    onDeleteRule = () => {},
    onToggleEnforceBritish = () => {},
    onSetPrefsFilter = () => {},
    onJumpField = () => {},
    onJumpPart = () => {},
    onOpenSettings = () => {}
  } = ctx;

  // Preserve scroll position & composer draft/focus across re-renders
  const prevScrollEl = container.querySelector('.rv-body');
  const sameTab = container.dataset.activeTab === drawerState.tab;
  const prevScroll = sameTab && prevScrollEl ? prevScrollEl.scrollTop : 0;
  const prevInput = container.querySelector('#rv-chat-input');
  const hadComposerFocus = prevInput && document.activeElement === prevInput;
  const prevSelStart = hadComposerFocus ? prevInput.selectionStart : null;
  const prevSelEnd = hadComposerFocus ? prevInput.selectionEnd : null;
  if (prevInput) drawerState.composerDraft = prevInput.value;

  const prevRuleInput = container.querySelector('#rv-pref-input');
  const hadRuleFocus = prevRuleInput && document.activeElement === prevRuleInput;
  if (prevRuleInput) drawerState.prefDraft = prevRuleInput.value;

  container.dataset.activeTab = drawerState.tab;

  const templateIds = [...new Set((schemas || []).map((s) => s?.id).filter(Boolean))];
  const systems = [...new Set((schemas || []).map((s) => s?.system).filter(Boolean))];
  const primarySchema = schemas[0] || null;
  const activeRules = filterRulesForCase(allRules, { templateIds, systems });

  const openChatItems = (drawerState.messages || [])
    .flatMap((m) => m.items || [])
    .filter((it) => !drawerState.appliedIds.has(it.id) && !drawerState.dismissedIds.has(it.id));
  const openRuleItems = (ruleReviewItems || [])
    .filter((it) => !drawerState.appliedIds.has(it.id) && !drawerState.dismissedIds.has(it.id));
  const chatBadgeCount = openChatItems.length + openRuleItems.length;
  const checksBadgeCount = (engineIssues || []).filter((i) => i.level === 'error' || i.level === 'warn').length;

  // ---------- 1. Sticky Drawer Header ----------
  const isPending = !readiness || readiness.score === null || readiness.band === 'pending';
  const scorePill = readiness ? el('span', {
    class: `readiness-pill is-${readiness.tone}`,
    text: isPending ? '\u2014 Drafting' : `${readiness.score}/100 \u00b7 ${readiness.label}`
  }) : null;

  const backBtn = el('button', {
    type: 'button',
    class: 'btn ghost small rv-back-btn',
    title: 'Return to Part form (Esc)',
    'aria-label': 'Back to Part form',
    text: '\u2190 Back to form',
    onclick: () => onClose()
  });

  const tierControl = aiOn && useVertex
    ? el('div', { class: 'rv-tier-switch', role: 'group', 'aria-label': 'AI model tier' },
      el('button', {
        type: 'button',
        class: `rv-tier-btn${drawerState.tier === 'neon' ? ' is-active' : ''}`,
        'aria-pressed': String(drawerState.tier === 'neon'),
        title: 'Gemini 4 Neon with HIGH thinking (deep staging, CPC & proofreading)',
        text: 'Neon \u00b7 HIGH',
        onclick: () => onSelectTier('neon')
      }),
      el('button', {
        type: 'button',
        class: `rv-tier-btn${drawerState.tier === 'fast' ? ' is-active' : ''}`,
        'aria-pressed': String(drawerState.tier === 'fast'),
        title: 'Gemini 3.8 Flash LOW thinking (faster lightweight pass)',
        text: 'Fast',
        onclick: () => onSelectTier('fast')
      })
    )
    : el('span', {
      class: 'rv-model-tag',
      text: aiOn ? targetModel : 'Rule checks only'
    });

  const headTop = el('div', { class: 'rv-head-top' },
    el('div', { class: 'rv-head-left' }, backBtn, scorePill),
    el('div', { class: 'rv-head-right' }, tierControl)
  );

  const tabs = el('div', { class: 'rv-tabs', role: 'tablist', 'aria-label': 'Review & proofread sections' },
    ...[
      { id: 'chat', label: 'AI Review Chat', count: chatBadgeCount },
      { id: 'checks', label: 'Readiness & Checks', count: checksBadgeCount },
      { id: 'prefs', label: 'Preferences', count: activeRules.length }
    ].map((t) => el('button', {
      type: 'button',
      role: 'tab',
      class: 'rv-tab',
      'data-rv-tab': t.id,
      'aria-selected': String(drawerState.tab === t.id),
      onclick: () => onSelectTab(t.id)
    },
    document.createTextNode(t.label),
    t.count > 0 ? el('span', { class: 'rv-tab-badge', text: String(t.count) }) : null))
  );

  const header = el('div', { class: 'rv-head' }, headTop, tabs);

  // ---------- 2. Scrollable Tab Body ----------
  const body = el('div', { class: 'rv-body' });
  let footer = null;

  if (drawerState.tab === 'chat') {
    body.classList.add('is-chat');
    renderChatTab(body, {
      el, drawerState, aiOn, useVertex, targetModel, primarySchema, activeRules,
      openRuleItems, legacyProofNode, tickedCount, canUndo,
      onRunReview, onStopChat, onClearChat, onToggleItem, onApplySingle,
      onApplyTicked, onDismissItem, onHoverSection, onUndo,
      onSaveRememberRule, onDismissRememberRule, onAddRule, onOpenSettings
    });
    footer = renderComposer({
      el, drawerState, schemas, caseState, aiOn, useVertex,
      onSendChat, onStopChat, onOpenSettings
    });
  } else if (drawerState.tab === 'checks') {
    renderChecksTab(body, {
      el, caseState, readiness, engineIssues, openRuleItems,
      reconcileNode, bridgeNode, blockCheckNode, guidelineNode, partProgressMeta,
      drawerState, onToggleItem, onApplySingle, onDismissItem, onHoverSection,
      onJumpField, onJumpPart
    });
  } else {
    renderPrefsTab(body, {
      el, drawerState, allRules, activeRules, primarySchema, manifest,
      enforceBritish, aiRulesStatus,
      onAddRule, onToggleRule, onDeleteRule, onToggleEnforceBritish, onSetPrefsFilter
    });
  }

  container.replaceChildren(header, body, ...(footer ? [footer] : []));

  // Restore scroll & focus cleanly
  if (sameTab && prevScroll > 0) {
    body.scrollTop = prevScroll;
  } else if (drawerState.tab === 'chat' && drawerState.scrollToBottom) {
    body.scrollTop = body.scrollHeight;
    drawerState.scrollToBottom = false;
  }

  if (hadComposerFocus) {
    const inp = container.querySelector('#rv-chat-input');
    if (inp) {
      inp.focus();
      if (prevSelStart !== null && prevSelEnd !== null) {
        try { inp.setSelectionRange(prevSelStart, prevSelEnd); } catch { /* ignore */ }
      }
    }
  } else if (hadRuleFocus) {
    const inp = container.querySelector('#rv-pref-input');
    if (inp) inp.focus();
  }
}

function renderItemRow(item, ctx) {
  const {
    el, drawerState, primarySchema,
    onToggleItem, onApplySingle, onDismissItem, onHoverSection, onAddRule
  } = ctx;
  const applied = drawerState.appliedIds.has(item.id);
  const dismissed = drawerState.dismissedIds.has(item.id);
  if (dismissed) return null;

  const checked = !applied && item.actionable && drawerState.tickedIds.has(item.id);
  const meta = KIND_META[item.kind] || KIND_META.check;

  const targetText = item.fieldPatch
    ? `Part (${item.fieldPatch.partLabel}) \u00b7 ${item.fieldPatch.fieldLabel}`
    : item.textPatch
      ? item.textPatch.sectionLabel
      : item.commentPatch
        ? 'Comment'
        : '';

  const row = el('li', {
    class: `rv-item ${meta.cls}${item.factChange ? ' is-fact' : ''}${applied ? ' is-applied' : ''}${checked ? ' is-ticked' : ''}`,
    'data-rv-item': item.id,
    onmouseenter: () => { if (item.targetSection) onHoverSection(item.targetSection); },
    onmouseleave: () => onHoverSection('')
  });

  // Left checkbox for live-previewable actionable items
  const cbWrap = item.actionable && !applied
    ? el('label', { class: 'rv-item-check', title: checked ? 'Included in Live Proofread Preview — click to untick' : 'Click to include in Live Proofread Preview' },
      el('input', {
        type: 'checkbox',
        checked,
        'aria-label': `Select fix: ${item.title}`,
        onchange: (e) => onToggleItem(item.id, e.target.checked)
      }))
    : el('span', { class: `rv-item-dot ${applied ? 'is-applied' : meta.cls}`, 'aria-hidden': 'true', text: applied ? '\u2713' : '\u2022' });

  const head = el('div', { class: 'rv-item-head' },
    el('span', { class: `rv-badge ${meta.cls}`, text: meta.label }),
    item.factChange && !applied ? el('span', { class: 'rv-fact-pill', text: item.factSummary || 'Clinical change' }) : null,
    targetText ? el('span', { class: 'rv-target-chip', text: targetText }) : null,
    applied ? el('span', { class: 'rv-applied-pill', text: 'Applied \u2713' }) : null
  );

  const desc = el('div', { class: 'rv-item-desc' },
    el('strong', { text: item.title }),
    item.detail && item.detail !== item.title ? el('span', { class: 'rv-item-detail', text: ` \u2014 ${item.detail}` }) : null
  );

  // Exact full diff chip (never truncated!)
  let diffEl = null;
  if (item.fieldPatch) {
    diffEl = el('div', { class: 'rv-diff-box' },
      el('del', { text: fmtFieldVal(item.fieldPatch.before) }),
      el('span', { class: 'rv-diff-arrow', text: ' \u2192 ' }),
      el('ins', { text: fmtFieldVal(item.fieldPatch.after) })
    );
  } else if (item.textPatch) {
    diffEl = el('div', { class: 'rv-diff-box' },
      el('del', { text: item.textPatch.find }),
      el('span', { class: 'rv-diff-arrow', text: ' \u2192 ' }),
      item.textPatch.replace
        ? el('ins', { text: item.textPatch.replace })
        : el('span', { class: 'muted', text: '(removed)' })
    );
  } else if (item.commentPatch) {
    diffEl = el('div', { class: 'rv-diff-box is-comment' },
      el('span', { class: 'rv-diff-tag', text: item.commentPatch.mode === 'replace' ? 'Replace Comment: ' : 'Append to Comment: ' }),
      el('ins', { text: item.commentPatch.text })
    );
  }

  const actions = el('div', { class: 'rv-item-actions' });
  if (!applied && item.actionable) {
    actions.append(el('button', {
      type: 'button',
      class: 'btn small rv-apply-one',
      text: item.fieldPatch ? 'Apply to form' : item.commentPatch ? 'Insert comment' : 'Apply',
      onclick: () => onApplySingle(item)
    }));
  }
  const suggestedRule = `Do not flag: ${item.title}`;
  actions.append(el('button', {
    type: 'button',
    class: 'btn ghost small',
    title: 'Remember as a personal AI preference rule',
    text: '+ Rule',
    onclick: () => onAddRule({
      text: suggestedRule,
      scope: primarySchema?.id ? `template:${primarySchema.id}` : 'global',
      fromChip: true
    })
  }));
  if (!applied) {
    actions.append(el('button', {
      type: 'button',
      class: 'btn ghost small rv-dismiss-btn',
      title: 'Dismiss this item',
      'aria-label': `Dismiss ${item.title}`,
      text: '\u00d7',
      onclick: () => onDismissItem(item)
    }));
  }

  row.append(cbWrap, el('div', { class: 'rv-item-main' }, head, desc, diffEl, actions));
  return row;
}

function renderRememberRuleCard(msg, primarySchema, ctx) {
  const { el, drawerState, onSaveRememberRule, onDismissRememberRule } = ctx;
  const rr = msg.rememberRule;
  if (!rr || drawerState.dismissedRuleCards.has(msg.id)) return null;
  const saved = drawerState.savedRuleCards.has(msg.id);

  const card = el('div', { class: `rv-rule-card${saved ? ' is-saved' : ''}` });
  if (saved) {
    card.append(
      el('span', { class: 'rv-rule-card-title', text: 'Preference saved & synced' }),
      el('span', { class: 'muted', text: ` "${rr.text}"` })
    );
    return card;
  }

  const textInp = el('input', {
    type: 'text',
    class: 'input rv-rule-card-input',
    value: rr.text,
    'aria-label': 'Preference rule text'
  });
  const scopeOpts = [{ value: 'global', label: 'Global (all cases)' }];
  if (primarySchema?.system) scopeOpts.push({ value: `system:${primarySchema.system}`, label: `System: ${primarySchema.system}` });
  if (primarySchema?.id) scopeOpts.push({ value: `template:${primarySchema.id}`, label: `Template: ${primarySchema.name || primarySchema.id}` });
  if (!scopeOpts.some((o) => o.value === rr.scope)) {
    scopeOpts.push({ value: rr.scope, label: formatRuleScope(rr.scope) });
  }
  const scopeSel = el('select', { class: 'input rv-rule-card-scope', 'aria-label': 'Preference scope' },
    ...scopeOpts.map((o) => el('option', { value: o.value, selected: o.value === rr.scope, text: o.label }))
  );

  card.append(
    el('div', { class: 'rv-rule-card-head' },
      el('span', { class: 'rv-rule-card-title', text: 'Save preference to Memory?' }),
      el('span', { class: 'muted', text: 'Syncs to Google Drive (ai-rules.json)' })
    ),
    textInp,
    el('div', { class: 'rv-rule-card-actions' },
      scopeSel,
      el('button', {
        type: 'button',
        class: 'btn primary small',
        text: 'Save preference',
        onclick: () => onSaveRememberRule(msg.id, { text: textInp.value, scope: scopeSel.value })
      }),
      el('button', {
        type: 'button',
        class: 'btn ghost small',
        text: 'Dismiss',
        onclick: () => onDismissRememberRule(msg.id)
      })
    )
  );
  return card;
}

function renderChatTab(body, ctx) {
  const {
    el, drawerState, aiOn, useVertex, targetModel, primarySchema, activeRules,
    openRuleItems, legacyProofNode, tickedCount, canUndo,
    onRunReview, onStopChat, onClearChat, onApplyTicked, onUndo, onOpenSettings
  } = ctx;

  // Top action bar inside Chat tab
  const actionBar = el('div', { class: 'rv-chat-bar' });
  const hasMessages = (drawerState.messages || []).length > 0;

  if (aiOn && useVertex) {
    actionBar.append(el('button', {
      type: 'button',
      class: 'btn small ai-btn rv-run-btn',
      disabled: drawerState.busy,
      text: drawerState.busy
        ? (drawerState.tier === 'fast' ? 'Reviewing (Fast)\u2026' : 'Reviewing (Neon HIGH)\u2026')
        : hasMessages ? 'Re-run review' : `Run ${drawerState.tier === 'fast' ? 'Fast' : 'Neon HIGH'} review`,
      onclick: () => onRunReview()
    }));
  } else if (aiOn) {
    actionBar.append(el('button', {
      type: 'button',
      class: 'btn small ai-btn rv-run-btn',
      text: `Run ${targetModel} proofread`,
      onclick: () => onRunReview()
    }));
  } else {
    actionBar.append(el('button', {
      type: 'button',
      class: 'btn ghost small',
      text: 'Enable AI in Settings\u2026',
      onclick: () => onOpenSettings()
    }));
  }

  if (drawerState.busy) {
    actionBar.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Stop', onclick: () => onStopChat() }));
  }
  if (tickedCount > 0) {
    actionBar.append(el('button', {
      type: 'button',
      class: 'btn primary small rv-apply-ticked-btn',
      text: `Apply ticked (${tickedCount})`,
      onclick: () => onApplyTicked()
    }));
  }
  if (canUndo) {
    actionBar.append(el('button', {
      type: 'button',
      class: 'btn ghost small rv-undo-btn',
      text: 'Undo last apply',
      onclick: () => onUndo()
    }));
  }
  if (hasMessages && !drawerState.busy) {
    actionBar.append(el('button', {
      type: 'button',
      class: 'btn ghost small',
      title: 'Clear this review chat thread',
      text: 'Clear',
      onclick: () => onClearChat()
    }));
  }
  body.append(actionBar);

  if (drawerState.error) {
    body.append(el('p', { class: 'rv-error', role: 'alert', text: drawerState.error }));
  }

  if (drawerState.notice) {
    body.append(el('div', { class: 'rv-notice', role: 'status' },
      el('span', { text: drawerState.notice }),
      el('button', {
        type: 'button', class: 'btn ghost small', text: 'OK',
        onclick: () => { drawerState.notice = ''; ctx.onSelectTab('chat'); }
      })
    ));
  }

  // Deterministic rule checks (always ready offline; live-previewed in #report!)
  if (openRuleItems.length > 0) {
    const rows = openRuleItems.map((it) => renderItemRow(it, ctx)).filter(Boolean);
    if (rows.length) {
      body.append(el('div', { class: 'rv-section-card' },
        el('div', { class: 'rv-section-head' },
          el('span', { class: 'rv-section-title', text: `Instant rule checks (${rows.length})` }),
          el('span', { class: 'muted', text: 'Ticked items preview live in Report \u2192' })
        ),
        el('ul', { class: 'rv-item-list' }, ...rows)
      ));
    }
  }

  // Legacy Han Slide PPLX 27B / standalone Staging Audit panels when on local backend
  if (legacyProofNode) {
    body.append(el('div', { class: 'rv-legacy-wrap' }, legacyProofNode));
  }
  if (ctx.legacyAuditNode) {
    body.append(el('div', { class: 'rv-legacy-wrap' }, ctx.legacyAuditNode));
  }

  // Interactive Chat Feed
  const feed = el('div', { class: 'rv-chat-feed', role: 'log', 'aria-live': 'polite' });

  if (!hasMessages && !drawerState.busy) {
    feed.append(el('div', { class: 'rv-welcome' },
      el('div', { class: 'rv-welcome-title', text: 'Pre-sign-out Clinical Review & Proofread Chat' }),
      el('p', {
        class: 'rv-welcome-copy',
        text: aiOn && useVertex
          ? 'Run a full Gemini 4 Neon (HIGH) pass for staging arithmetic, margin concordance, CPC correlation, and genuine typos — or ask directly below to edit form fields, tighten prose, or remember preferences.'
          : aiOn
            ? 'Run Han Slide proofreading above, or switch to Vertex AI in Settings for interactive Gemini 4 Neon (HIGH) review chat.'
            : 'Deterministic rule checks are active now. Enable AI assistants in Settings for Gemini 4 Neon (HIGH) interactive review chat.'
      }),
      el('div', { class: 'rv-welcome-pills' },
        el('span', { class: 'rv-meta-pill', text: 'Transatlantic UK + US accepted' }),
        el('span', { class: 'rv-meta-pill', text: 'CAP templates preserved' }),
        el('span', { class: 'rv-meta-pill', text: `${activeRules.length} preference${activeRules.length === 1 ? '' : 's'} active` })
      )
    ));
  }

  for (const msg of drawerState.messages || []) {
    if (msg.role === 'user') {
      feed.append(el('div', { class: 'rv-msg is-user' },
        el('div', { class: 'rv-bubble is-user', text: msg.text })
      ));
      continue;
    }

    const msgWrap = el('div', { class: 'rv-msg is-assistant' });
    const metaBits = [msg.modelLabel || 'Gemini 4 Neon · HIGH'];
    if (msg.seconds) metaBits.push(`${msg.seconds}s`);
    if (msg.truncated) metaBits.push('Partial output guard triggered');

    msgWrap.append(el('div', { class: 'rv-msg-meta' },
      el('span', { text: metaBits.join(' \u00b7 ') })
    ));

    if (msg.text) {
      msgWrap.append(el('div', { class: 'rv-bubble is-assistant', text: msg.text }));
    }

    const rows = (msg.items || []).map((it) => renderItemRow(it, ctx)).filter(Boolean);
    if (rows.length) {
      msgWrap.append(el('ul', { class: 'rv-item-list' }, ...rows));
    }

    const rrCard = renderRememberRuleCard(msg, primarySchema, ctx);
    if (rrCard) msgWrap.append(rrCard);

    feed.append(msgWrap);
  }

  if (drawerState.busy) {
    feed.append(el('div', { class: 'rv-msg is-assistant is-busy' },
      el('div', { class: 'rv-bubble is-assistant is-busy' },
        el('span', { class: 'rv-spinner', 'aria-hidden': 'true' }),
        el('span', { text: drawerState.tier === 'fast' ? 'Gemini 3.8 Flash is reviewing the full report\u2026' : 'Gemini 4 Neon (HIGH) is reviewing staging, concordance & prose\u2026' })
      )
    ));
  }

  body.append(feed);
}

function renderComposer(ctx) {
  const { el, drawerState, schemas, caseState, aiOn, useVertex, onSendChat, onStopChat, onOpenSettings } = ctx;
  const wrap = el('div', { class: 'rv-composer' });

  if (!aiOn || !useVertex) {
    wrap.append(el('div', { class: 'rv-composer-disabled' },
      el('span', { class: 'muted', text: aiOn ? 'Interactive chat uses Vertex AI (Gemini 4 Neon HIGH).' : 'Enable Vertex AI in Settings to chat with Neon HIGH.' }),
      el('button', { type: 'button', class: 'btn ghost small', text: 'Settings', onclick: () => onOpenSettings() })
    ));
    return wrap;
  }

  const chips = buildQuickPrompts({ schemas, caseState });
  if (chips.length) {
    wrap.append(el('div', { class: 'rv-chips', role: 'group', 'aria-label': 'Quick prompts' },
      ...chips.map((c) => el('button', {
        type: 'button',
        class: 'rv-chip',
        disabled: drawerState.busy,
        text: c.label,
        onclick: () => onSendChat(c.prompt)
      }))
    ));
  }

  const ta = el('textarea', {
    id: 'rv-chat-input',
    class: 'input rv-chat-input',
    rows: '2',
    placeholder: 'Ask Neon HIGH to edit a field, tighten prose, check staging, or "Remember: ..."'
  });
  ta.value = drawerState.composerDraft || '';

  const submit = () => {
    const val = ta.value.trim();
    if (!val || drawerState.busy) return;
    drawerState.composerDraft = '';
    ta.value = '';
    onSendChat(val);
  };

  ta.addEventListener('input', () => { drawerState.composerDraft = ta.value; });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  });

  const sendBtn = drawerState.busy
    ? el('button', { type: 'button', class: 'btn ghost small rv-send-btn', text: 'Stop', onclick: () => onStopChat() })
    : el('button', { type: 'button', class: 'btn primary small rv-send-btn', text: 'Send', onclick: submit });

  wrap.append(
    el('div', { class: 'rv-composer-row' }, ta, sendBtn),
    el('div', { class: 'rv-composer-foot' },
      el('span', { text: 'Zero PHI \u00b7 Transatlantic UK/US \u00b7 Enter to send' })
    )
  );
  return wrap;
}

function renderChecksTab(body, ctx) {
  const {
    el, caseState, readiness, engineIssues, openRuleItems,
    reconcileNode, bridgeNode, blockCheckNode, guidelineNode, partProgressMeta,
    onJumpField, onJumpPart
  } = ctx;

  // 1. Full Readiness Breakdown
  if (readiness) {
    const isPending = readiness.score === null || readiness.band === 'pending';
    const rCard = el('section', { class: `rv-card rv-readiness is-${readiness.tone}` });
    rCard.append(el('div', { class: 'rv-card-head' },
      el('h4', { text: 'Sign-out Readiness' }),
      el('span', { class: `readiness-pill is-${readiness.tone}`, text: isPending ? '\u2014' : `${readiness.score}/100` }),
      el('span', { class: 'muted', text: readiness.blockingCount ? `${readiness.label} \u00b7 ${readiness.blockingCount} blocking` : readiness.label })
    ));

    if (isPending) {
      rCard.append(el('p', { class: 'muted rv-card-note', text: 'Enter diagnostic findings in the form (or mark status Ready) to calculate sign-out readiness.' }));
    } else {
      if (partProgressMeta?.chips?.length) {
        rCard.append(el('div', { class: 'readiness-parts-list', 'aria-label': 'Parts pending sign-out' },
          ...partProgressMeta.chips.map((ch) => el('button', {
            type: 'button',
            class: `readiness-part-chip${ch.isHold ? ' is-hold' : ''}`,
            text: ch.label,
            title: `Jump to Part ${ch.tag}`,
            onclick: () => onJumpPart(ch.idx)
          }))
        ));
      }
      if (readiness.blocking?.length) {
        rCard.append(el('ul', { class: 'readiness-blocking' },
          ...readiness.blocking.map((b) => el('li', {
            class: b.field ? 'error jump' : 'error',
            title: b.field ? 'Close Review and go to field' : undefined,
            onclick: b.field ? () => onJumpField(b.field) : undefined,
            text: b.label
          }))
        ));
      }
      rCard.append(el('div', { class: 'readiness-grid' },
        ...(readiness.buckets || []).map((b) => {
          const pct = b.max > 0 ? Math.max(0, Math.min(100, Math.round((b.score / b.max) * 100))) : 100;
          const barTone = b.score < b.max * 0.6 ? 'is-low' : b.score < b.max ? 'is-mid' : 'is-full';
          const detailText = b.items?.length
            ? b.items.map((d) => `${d.label} (${d.pts > 0 ? `\u2212${d.pts}` : '0'})`).join('; ')
            : 'Clear';
          return el('div', { class: 'readiness-bucket', title: detailText },
            el('div', { class: 'rb-head' },
              el('span', { class: 'rb-label', text: b.label }),
              el('span', { class: 'rb-score', text: `${b.score}/${b.max}` })),
            el('div', { class: 'readiness-bar' },
              el('div', { class: `readiness-bar-fill ${barTone}`, style: `width:${pct}%` })),
            b.items?.length ? el('div', { class: 'rb-note', text: detailText }) : null
          );
        })
      ));
    }
    body.append(rCard);
  }

  // 2. Full Unclipped Engine Checks
  const eCard = el('section', { class: 'rv-card' });
  eCard.append(el('div', { class: 'rv-card-head' },
    el('h4', { text: 'Engine Checks' }),
    el('span', { class: 'muted', text: engineIssues.length ? `${engineIssues.length} item${engineIssues.length === 1 ? '' : 's'}` : 'All clear' })
  ));
  if (engineIssues.length) {
    eCard.append(el('ul', { class: 'rv-engine-list' },
      ...engineIssues.map((i) => el('li', {
        class: `issue ${i.level}${i.field ? ' jump' : ''}`,
        title: i.field ? 'Return to form and focus this field' : undefined,
        onclick: i.field ? () => onJumpField(i.field) : undefined,
        text: `${(caseState?.parts?.length || 0) > 1 && i.part ? `(${i.part}) ` : ''}${i.message}`
      }))
    ));
  } else {
    eCard.append(el('p', { class: 'muted rv-card-note', text: 'No missing required fields or staging errors.' }));
  }
  body.append(eCard);

  // 3. Multi-part reconciliation, Living Guidelines, Bridge completeness, Block-Key check
  if (reconcileNode) body.append(reconcileNode);
  if (guidelineNode) body.append(guidelineNode);
  if (bridgeNode) body.append(bridgeNode);
  if (blockCheckNode) body.append(blockCheckNode);

  // 4. Deterministic rule checks
  if (openRuleItems.length) {
    const rows = openRuleItems.map((it) => renderItemRow(it, ctx)).filter(Boolean);
    if (rows.length) {
      body.append(el('section', { class: 'rv-card' },
        el('div', { class: 'rv-card-head' },
          el('h4', { text: 'Deterministic Rule Checks' }),
          el('span', { class: 'muted', text: `${rows.length} open` })
        ),
        el('ul', { class: 'rv-item-list' }, ...rows)
      ));
    }
  }
}

function renderPrefsTab(body, ctx) {
  const {
    el, drawerState, allRules, activeRules, primarySchema, manifest,
    enforceBritish, aiRulesStatus,
    onAddRule, onToggleRule, onDeleteRule, onToggleEnforceBritish, onSetPrefsFilter
  } = ctx;

  // 1. Transatlantic Pathology Style built-in setting
  body.append(el('section', { class: 'rv-card rv-transatlantic-card' },
    el('div', { class: 'rv-card-head' },
      el('h4', { text: 'Transatlantic Pathology Style' }),
      el('span', { class: 'rv-meta-pill is-ok', text: enforceBritish ? 'British strict (rules)' : 'UK + US accepted' })
    ),
    el('p', {
      class: 'rv-card-note',
      text: 'Gemini Review Chat and Proofreading accept both British and American pathology spelling (tumour/tumor, haemorrhage/hemorrhage, -ise/-ize) and preserve preset CAP-derived synoptic templates.'
    }),
    el('label', { class: 'check rv-brit-toggle' },
      el('input', {
        type: 'checkbox',
        checked: Boolean(enforceBritish),
        onchange: (e) => onToggleEnforceBritish(e.target.checked)
      }),
      document.createTextNode(' Enforce British spelling in offline deterministic rule checks')
    )
  ));

  // 2. Quick Add Rule Form
  const scopeOptions = [{ value: 'global', label: 'Global (all cases)' }];
  if (primarySchema?.system) scopeOptions.push({ value: `system:${primarySchema.system}`, label: `System: ${primarySchema.system}` });
  if (primarySchema?.id) scopeOptions.push({ value: `template:${primarySchema.id}`, label: `Template: ${primarySchema.name || primarySchema.id}` });

  const inp = el('input', {
    id: 'rv-pref-input',
    type: 'text',
    class: 'input',
    placeholder: 'e.g. Always keep (AE) in block keys; never flag CAP margin phrasing',
    value: drawerState.prefDraft || ''
  });
  inp.addEventListener('input', () => { drawerState.prefDraft = inp.value; });

  const sel = el('select', { class: 'input rv-pref-scope', 'aria-label': 'New preference scope' },
    ...scopeOptions.map((o) => el('option', { value: o.value, selected: o.value === drawerState.prefScope, text: o.label }))
  );
  sel.addEventListener('change', () => { drawerState.prefScope = sel.value; });

  const addSubmit = () => {
    const text = inp.value.trim();
    if (!text) return;
    drawerState.prefDraft = '';
    inp.value = '';
    onAddRule({ text, scope: sel.value });
  };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addSubmit(); } });

  body.append(el('section', { class: 'rv-card' },
    el('div', { class: 'rv-card-head' },
      el('h4', { text: 'Add Preference Rule' }),
      el('span', { class: 'muted', text: 'Syncs to Drive (ai-rules.json)' })
    ),
    el('div', { class: 'rv-pref-form' },
      inp,
      el('div', { class: 'rv-pref-form-row' },
        sel,
        el('button', { type: 'button', class: 'btn primary small', text: 'Add & sync', onclick: addSubmit })
      )
    )
  ));

  // 3. Rule Filter + List
  const filter = drawerState.prefsFilter || 'active';
  const activeIds = new Set(activeRules.map((r) => r.id));
  const globalRules = allRules.filter((r) => r.scope === 'global');
  const shown = filter === 'active'
    ? allRules.filter((r) => activeIds.has(r.id))
    : filter === 'global'
      ? globalRules
      : allRules;

  const listCard = el('section', { class: 'rv-card' });
  listCard.append(
    el('div', { class: 'rv-card-head' },
      el('h4', { text: 'Saved Preferences' }),
      el('span', { class: 'muted', text: `${allRules.length} total` })
    ),
    el('div', { class: 'rv-pref-filters', role: 'group', 'aria-label': 'Filter preferences' },
      ...[
        { id: 'active', label: `Active on this case (${activeRules.length})` },
        { id: 'all', label: `All (${allRules.length})` },
        { id: 'global', label: `Global (${globalRules.length})` }
      ].map((f) => el('button', {
        type: 'button',
        class: `rv-filter-pill${filter === f.id ? ' is-active' : ''}`,
        'aria-pressed': String(filter === f.id),
        text: f.label,
        onclick: () => onSetPrefsFilter(f.id)
      }))
    )
  );

  if (shown.length) {
    listCard.append(el('ul', { class: 'rv-pref-list' },
      ...shown.map((r) => el('li', { class: `rv-pref-item${r.enabled ? '' : ' is-off'}` },
        el('input', {
          type: 'checkbox',
          checked: Boolean(r.enabled),
          'aria-label': `Enable rule: ${r.text}`,
          onchange: (e) => onToggleRule(r.id, e.target.checked)
        }),
        el('div', { class: 'rv-pref-main' },
          el('span', { class: 'rv-pref-text', text: r.text }),
          el('span', { class: `rv-scope-badge${r.scope === 'global' ? ' is-global' : ''}`, text: formatRuleScope(r.scope, manifest) })
        ),
        el('button', {
          type: 'button',
          class: 'btn ghost small rv-dismiss-btn',
          title: 'Delete rule',
          'aria-label': `Delete rule: ${r.text}`,
          text: '\u00d7',
          onclick: () => onDeleteRule(r.id)
        })
      ))
    ));
  } else {
    listCard.append(el('p', {
      class: 'muted rv-card-note',
      text: filter === 'active'
        ? 'No custom rules apply to this template yet. Add one above or ask Neon HIGH to "Remember: ...".'
        : 'No saved preference rules yet.'
    }));
  }

  if (aiRulesStatus) {
    listCard.append(el('p', { class: 'rv-sync-note muted', text: aiRulesStatus }));
  }
  body.append(listCard);
}
