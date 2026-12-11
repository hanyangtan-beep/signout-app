// Unit tests for Review & Proofread Chat (src/reviewchat.js), Transatlantic rules,
// anti-truncation vetting, Full-Report Live Proofread Preview, reversible Apply/Undo,
// scoped Drive-synced preference rules (src/aifeedback.js), and vertexReviewChat routing.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  REVIEW_CHAT_SYSTEM_PROMPT,
  REVIEW_CHAT_RESPONSE_SCHEMA,
  buildQuickPrompts,
  checkChatPhi,
  buildReviewChatPrompt,
  parseReviewChatReply,
  vetReviewChatReply,
  ruleItemsToReviewItems,
  computeLivePreview,
  applyReviewItems,
  restoreReviewSnapshot
} from '../src/reviewchat.js';
import { VERTEX_PROOFREAD_SYSTEM_PROMPT, vertexReviewChat } from '../src/vertexai.js';
import { SECTIONS, ruleChecks, vetReply, reportSections } from '../src/proofread.js';
import {
  normaliseScopedRules,
  addScopedAiRule,
  toggleScopedAiRule,
  deleteScopedAiRule,
  mergeScopedAiRules,
  filterRulesForCase,
  loadScopedAiRules,
  loadEnforceBritish,
  saveEnforceBritish
} from '../src/aifeedback.js';
import { loadTemplate } from '../src/registry.js';
import { createCase, generateCase } from '../src/engine.js';

const sec = (key, text) => ({ ...SECTIONS.find((s) => s.key === key), text });

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); }
  };
}

describe('Transatlantic pathology style & CAP template preservation', () => {
  it('REVIEW_CHAT_SYSTEM_PROMPT and VERTEX_PROOFREAD_SYSTEM_PROMPT accept both UK and US spelling and preserve CAP templates', () => {
    for (const prompt of [REVIEW_CHAT_SYSTEM_PROMPT, VERTEX_PROOFREAD_SYSTEM_PROMPT]) {
      assert.match(prompt, /Transatlantic/i);
      assert.match(prompt, /American English/i);
      assert.match(prompt, /British English/i);
      assert.match(prompt, /CAP-derived/i);
    }
  });

  it('ruleChecks({ transatlantic: true }) skips US vs UK spelling while still catching typos, LIS non-ASCII, and laterality mismatches', () => {
    const sections = [
      sec('specimens', '(A) Breast, right, excision'),
      sec('microscopy', 'Sections shows histologic tumor with hemorrhage, edema, and the the margin measuring 5 × 4 mm.'),
      sec('diagnosis', 'BREAST, left, excision:\n- INVASIVE CARCINOMA.')
    ];
    const trans = ruleChecks(sections, { transatlantic: true });
    assert.equal(trans.some((i) => i.why === 'British spelling'), false, 'should not flag American spelling in transatlantic mode');
    assert.ok(trans.some((i) => i.find === 'Sections shows'), 'should still catch grammar typo');
    assert.ok(trans.some((i) => i.find === 'the the'), 'should still catch doubled word');
    assert.ok(trans.some((i) => i.why === 'Plain text for the LIS'), 'should still catch non-ASCII ×');
    assert.ok(trans.some((i) => i.kind === 'check' && /right.*left/i.test(i.why)), 'should still catch laterality mismatch');

    const strict = ruleChecks(sections, { transatlantic: false });
    assert.ok(strict.some((i) => i.find === 'tumor' && i.replace === 'tumour'), 'strict British mode still flags tumor');
  });

  it('enforceBritish storage preference defaults to false (Transatlantic)', () => {
    const st = makeMemoryStorage();
    assert.equal(loadEnforceBritish(st), false);
    saveEnforceBritish(true, st);
    assert.equal(loadEnforceBritish(st), true);
    saveEnforceBritish(false, st);
    assert.equal(loadEnforceBritish(st), false);
  });
});

describe('Anti-truncation guards in proofread.js and reviewchat.js', () => {
  it('proofread.vetReply refuses rewrites that drop >18% of original text length', () => {
    const longMicro = 'Sections show lung parenchyma with a moderately differentiated invasive adenocarcinoma measuring 24 mm in greatest dimension. Acinar predominant pattern is seen with focal visceral pleural invasion. All surgical resection margins are uninvolved.';
    const truncated = 'Sections show lung parenchyma with a moderately differentiated invasive adenocarcinoma measuring 24 mm.';
    const { items, dropped } = vetReply({ rewrites: [{ section: 'MICRO', text: truncated, why: 'tightened' }] }, [sec('microscopy', longMicro)]);
    assert.equal(items.length, 0);
    assert.equal(dropped.size, 1);
  });

  it('vetReviewChatReply drops unexpected >50% span truncation when allowShorten is false, and flags MAX_TOKENS', () => {
    const longLine = 'Sections show moderately differentiated invasive adenocarcinoma with predominant acinar architecture, focal micropapillary nests, background emphysematous change, and anthracotic pigmentation throughout the sampled lobe.';
    const sections = [sec('microscopy', longLine)];
    const parsed = parseReviewChatReply(JSON.stringify({
      reply: 'Reviewed report.',
      verdict: 'review',
      items: [{
        kind: 'style',
        severity: 'info',
        title: 'Shorten microscopy',
        detail: 'Cut description',
        textPatch: { section: 'MICRO', find: longLine, replace: 'Adenocarcinoma present.' }
      }]
    }), 'MAX_TOKENS');
    assert.equal(parsed.truncated, true);

    const vetted = vetReviewChatReply(parsed, { parts: [], schemaFor: () => null, sections, allowShorten: false });
    assert.equal(vetted.dropped.truncated, 1);
    assert.equal(vetted.items[0].textPatch, null);
    assert.equal(vetted.items[0].actionable, false);
    assert.equal(vetted.truncated, true);
  });
});

describe('Review Chat vetting, PHI guard, Live Proofread Preview & reversible Apply/Undo', () => {
  it('checkChatPhi flags HKID, patient honorifics, phone numbers, and DOB before egress', () => {
    const hits = checkChatPhi({
      caseState: { meta: { clinical: 'Mr Chan, HKID A123456(7)', imaging: 'DOB 01/02/1970' } },
      userMessage: 'Call 9123 4567'
    });
    assert.ok(hits.length >= 3, `expected >=3 PHI warnings, got ${JSON.stringify(hits)}`);
    assert.equal(checkChatPhi({ caseState: { meta: { clinical: 'F58 lung nodule RUL 24 mm' } }, userMessage: 'Why pT2a?' }).length, 0);
  });

  it('buildReviewChatPrompt includes form state, full report sections, history, and conversation turns', async () => {
    const skin = await loadTemplate('skin_excision');
    const cs = createCase(skin.schema);
    cs.parts[0].values = { ...cs.parts[0].values, ...skin.schema.example.parts[0].values };
    cs.meta = { clinical: 'Pearly nodule on right cheek', imaging: 'Dermoscopy: arborising vessels' };
    const templates = { skin_excision: skin };
    const out = generateCase(templates, cs);
    const sections = reportSections(out);
    const req = buildReviewChatPrompt({
      caseState: cs,
      parts: cs.parts,
      schemaFor: () => skin.schema,
      sections,
      messages: [{ role: 'user', text: 'Check margins' }, { role: 'assistant', text: 'Margins look clear.' }],
      userMessage: 'Change lesion size to 0.9 cm'
    });
    assert.equal(req.error, undefined);
    assert.ok(req.prompt.includes('[FORM STATE]'));
    assert.ok(req.prompt.includes('lesionSize'));
    assert.ok(req.prompt.includes('[REPORT]'));
    assert.ok(req.prompt.includes('[CONVERSATION SO FAR]'));
    assert.ok(req.prompt.includes('Change lesion size to 0.9 cm'));
    assert.ok(buildQuickPrompts({ schemas: [skin.schema], caseState: cs }).length >= 2);
  });

  it('vets fieldPatch, textPatch, commentPatch, rememberRule, computes full-report Live Preview, and applies/undoes cleanly', async () => {
    const skin = await loadTemplate('skin_excision');
    const templates = { skin_excision: skin };
    const cs = createCase(skin.schema);
    cs.parts[0].values = { ...cs.parts[0].values, ...skin.schema.example.parts[0].values };
    cs.parts[0].values.additionalNotes = 'The specimen was recieved intact.';
    const baseOut = generateCase(templates, cs);
    const sections = reportSections(baseOut);
    const origSize = cs.parts[0].values.lesionSize;
    assert.equal(origSize, '0.8');

    const rawReply = JSON.stringify({
      reply: 'Updated lesion size to 0.9 cm, fixed spelling typo, and drafted a comment.',
      verdict: 'review',
      items: [
        {
          kind: 'clinical',
          severity: 'warn',
          title: 'Update lesion size to 0.9 cm',
          detail: 'Matches macroscopic measurement.',
          factChange: true,
          fieldPatch: { partIndex: 0, fieldId: 'lesionSize', value: '0.9' }
        },
        {
          kind: 'typo',
          severity: 'info',
          title: 'Fix typo "recieved"',
          detail: 'Genuine misspelling',
          factChange: false,
          textPatch: { section: 'MICRO', find: 'recieved intact', replace: 'received intact' }
        },
        {
          kind: 'note',
          severity: 'info',
          title: 'Add correlation comment',
          detail: 'Suggest clinical correlation.',
          factChange: true,
          commentPatch: { mode: 'append', text: 'Clinical correlation is advised.' }
        },
        {
          kind: 'clinical',
          severity: 'warn',
          title: 'Hallucinated field should not vet',
          detail: 'Invalid field id',
          fieldPatch: { partIndex: 0, fieldId: 'doesNotExist', value: '123' }
        }
      ],
      rememberRule: { text: 'Always report BCC margin distances in mm.', scope: 'template:skin_excision' }
    });

    const parsed = parseReviewChatReply(rawReply);
    assert.equal(parsed.readable, true);

    // Opening review: clinical fieldPatch & commentPatch start unticked; safe typo starts ticked
    const vettedOpening = vetReviewChatReply(parsed, {
      parts: cs.parts,
      schemaFor: () => skin.schema,
      sections,
      isFollowUp: false
    });
    const sizeItem = vettedOpening.items.find((i) => i.fieldPatch?.fieldId === 'lesionSize');
    const typoItem = vettedOpening.items.find((i) => i.textPatch?.section === 'microscopy');
    const commentItem = vettedOpening.items.find((i) => i.commentPatch);
    const badItem = vettedOpening.items.find((i) => i.title.includes('Hallucinated'));

    assert.ok(sizeItem && sizeItem.factChange === true && sizeItem.defaultTicked === false, 'opening review must NOT auto-tick fieldPatch');
    assert.ok(typoItem && typoItem.factChange === false && typoItem.defaultTicked === true, 'safe typo starts ticked');
    assert.ok(commentItem && commentItem.defaultTicked === false, 'opening commentPatch starts unticked');
    assert.equal(badItem.fieldPatch, null, 'invalid fieldPatch rejected');
    assert.deepEqual(vettedOpening.rememberRule, { text: 'Always report BCC margin distances in mm.', scope: 'template:skin_excision' });

    // Compute full-report Live Proofread Preview with all 3 actionable items ticked (non-destructive!)
    const preview = computeLivePreview({
      caseState: cs,
      templates,
      tickedItems: [sizeItem, typoItem, commentItem],
      baseOut
    });
    assert.equal(cs.parts[0].values.lesionSize, '0.8', 'computeLivePreview must NEVER mutate live caseState');
    assert.equal(preview.appliedCount, 3);
    assert.equal(preview.factCount, 2);
    assert.ok(preview.changedKeys.includes('macro'), 'macro changed in preview');
    assert.ok(preview.changedKeys.includes('microscopy'), 'microscopy changed in preview');
    assert.ok(preview.changedKeys.includes('comment'), 'comment appeared in preview');
    assert.ok(preview.previewOut.macro.includes('0.9 cm'));
    assert.ok(preview.previewOut.microscopy.includes('received intact'));
    assert.ok(preview.previewOut.comment.includes('Clinical correlation is advised.'));
    assert.ok(preview.diffByBlock.macro.hunks.length >= 1);

    // Apply items into live caseState & verify form + report updated, then Undo cleanly
    const applied = applyReviewItems({ caseState: cs, templates, items: [sizeItem, typoItem, commentItem] });
    assert.equal(applied.appliedIds.length, 3);
    assert.equal(cs.parts[0].values.lesionSize, '0.9', 'fieldPatch committed directly to part.values');
    assert.equal(cs.comment, 'Clinical correlation is advised.');
    const afterOut = generateCase(templates, cs);
    assert.ok(afterOut.macro.includes('0.9 cm'));
    assert.ok(afterOut.microscopy.includes('received intact'));

    // Undo restores exact prior state
    assert.equal(restoreReviewSnapshot(cs, applied.snapshot), true);
    assert.equal(cs.parts[0].values.lesionSize, '0.8');
    assert.equal(cs.comment || '', '');
    const restoredOut = generateCase(templates, cs);
    assert.equal(restoredOut.macro, baseOut.macro);
    assert.equal(restoredOut.microscopy, baseOut.microscopy);
  });

  it('ruleItemsToReviewItems converts deterministic rule checks into live-previewable items', () => {
    const rItems = ruleChecks([sec('microscopy', 'Sections shows the the mucosa.')], { transatlantic: true });
    const converted = ruleItemsToReviewItems(rItems);
    assert.equal(converted.length, 2);
    assert.ok(converted.every((i) => i.source === 'rule' && i.actionable && i.defaultTicked && i.textPatch));
  });
});

describe('Scoped Preference Memory & vertexReviewChat routing', () => {
  it('upgrades legacy string rules to v2 scoped rules, filters by case context, and merges Drive rules cleanly', () => {
    const st = makeMemoryStorage();
    st.setItem('signout.ai.rules.v1', JSON.stringify(['Keep (AE) in block keys.']));

    const loaded = loadScopedAiRules(st);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].scope, 'global');
    assert.equal(loaded[0].enabled, true);

    addScopedAiRule({ text: 'Report bronchial margin in mm.', scope: 'system:Lung' }, st);
    addScopedAiRule({ text: 'Keep CAP synoptic headings verbatim.', scope: 'template:lung_carcinoma' }, st);
    const resBreast = addScopedAiRule({ text: 'Use Allred score for ER/PR.', scope: 'template:breast_carcinoma' }, st);

    const lungActive = filterRulesForCase(loadScopedAiRules(st), { templateIds: ['lung_carcinoma'], systems: ['Lung'] });
    assert.equal(lungActive.length, 3, 'global + system:Lung + template:lung_carcinoma');
    assert.equal(lungActive.some((r) => /Allred/.test(r.text)), false);

    // Disable a rule and verify it drops out of active filter
    toggleScopedAiRule(resBreast.rule.id, false, st);
    assert.equal(filterRulesForCase(loadScopedAiRules(st), { templateIds: ['breast_carcinoma'], systems: ['Breast'] }).length, 1);

    // Delete a rule
    deleteScopedAiRule(resBreast.rule.id, st);
    assert.equal(loadScopedAiRules(st).length, 3);

    // Merge v1 remote string + v2 local scoped rules without duplicates
    const merged = mergeScopedAiRules(loadScopedAiRules(st), ['keep (ae) in block keys.', { text: 'Remote global rule', scope: 'global', enabled: true }]);
    assert.equal(merged.length, 4);
    assert.equal(normaliseScopedRules(merged).length, 4);
  });

  it('vertexReviewChat defaults to Neon HIGH (task: audit, 12000 tokens) and supports Fast tier (task: proofread, LOW)', async () => {
    const calls = [];
    const fetchImpl = async (_url, init) => {
      calls.push(JSON.parse(init.body));
      return { ok: true, status: 200, async json() { return { text: '{"reply":"OK","verdict":"clear","items":[]}', model: 'gemini-4-neon', thinkingLevel: 'HIGH', seconds: 2.1 }; } };
    };

    await vertexReviewChat({
      system: REVIEW_CHAT_SYSTEM_PROMPT,
      prompt: 'Review case',
      responseSchema: REVIEW_CHAT_RESPONSE_SCHEMA,
      token: 'tok-1',
      fetchImpl
    });
    assert.equal(calls[0].task, 'audit');
    assert.equal(calls[0].thinkingLevel, 'HIGH');
    assert.equal(calls[0].maxOutputTokens, 12000);

    await vertexReviewChat({
      system: REVIEW_CHAT_SYSTEM_PROMPT,
      prompt: 'Quick check',
      responseSchema: REVIEW_CHAT_RESPONSE_SCHEMA,
      tier: 'fast',
      token: 'tok-1',
      fetchImpl
    });
    assert.equal(calls[1].task, 'proofread');
    assert.equal(calls[1].thinkingLevel, 'LOW');
    assert.equal(calls[1].maxOutputTokens, 8192);
  });
});
