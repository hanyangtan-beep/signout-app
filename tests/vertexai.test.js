import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { vertexAudit, vertexProofread, VERTEX_PROOFREAD_SYSTEM_PROMPT, PROOFREAD_RESPONSE_SCHEMA } from '../src/vertexai.js';
import { isAuditEligible } from '../src/aiaudit.js';

function mockFetch(reply = { text: '{}', model: 'gemini-4-neon', seconds: 4.2, thinkingLevel: 'HIGH' }) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: init?.body ? JSON.parse(init.body) : null });
    return {
      ok: true,
      status: 200,
      async json() { return reply; }
    };
  };
  return { fetchImpl, calls };
}

describe('Build 2b — Vertex AI staging audit & proofreading routing', () => {
  it('vertexAudit defaults to HIGH thinking and 12000 maxOutputTokens', async () => {
    const { fetchImpl, calls } = mockFetch();
    const res = await vertexAudit({
      system: 'Audit system prompt',
      prompt: 'Audit case prompt',
      responseSchema: { type: 'OBJECT', properties: {} },
      token: 'test-token',
      fetchImpl
    });
    assert.equal(res.model, 'gemini-4-neon');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.task, 'audit');
    assert.equal(calls[0].body.kind, 'cancer resection');
    assert.equal(calls[0].body.thinkingLevel, 'HIGH');
    assert.equal(calls[0].body.maxOutputTokens, 12000);
  });

  it('vertexAudit honours explicit thinkingLevel and maxOutputTokens overrides', async () => {
    const { fetchImpl, calls } = mockFetch({ text: '{}', model: 'gemini-4-neon', thinkingLevel: 'MEDIUM' });
    await vertexAudit({
      system: 'Audit system prompt',
      prompt: 'Audit case prompt',
      thinkingLevel: 'MEDIUM',
      maxOutputTokens: 6000,
      token: 'test-token',
      fetchImpl
    });
    assert.equal(calls[0].body.thinkingLevel, 'MEDIUM');
    assert.equal(calls[0].body.maxOutputTokens, 6000);
  });

  it('vertexProofread uses VERTEX_PROOFREAD_SYSTEM_PROMPT and PROOFREAD_RESPONSE_SCHEMA', async () => {
    const { fetchImpl, calls } = mockFetch({ text: '{"edits":[],"flags":[],"rewrites":[]}', model: 'gemini-4-neon', thinkingLevel: 'MEDIUM' });
    await vertexProofread({
      prompt: '[DIAGNOSIS]\nInvasive carcinoma.',
      kind: 'cancer resection',
      token: 'test-token',
      fetchImpl
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.task, 'proofread');
    assert.equal(calls[0].body.kind, 'cancer resection');
    assert.equal(calls[0].body.system, VERTEX_PROOFREAD_SYSTEM_PROMPT);
    assert.deepEqual(calls[0].body.responseSchema, PROOFREAD_RESPONSE_SCHEMA);
    assert.equal(calls[0].body.thinkingLevel, undefined);
  });

  it('isAuditEligible selects cancer resections, biomarkers, CNS, lymphoma, melanoma, and sarcoma only', () => {
    assert.equal(isAuditEligible([{ id: 'colonic_carcinoma', kind: 'cancer resection' }]), true);
    assert.equal(isAuditEligible([{ id: 'breast_ish', kind: 'biomarker' }]), true);
    assert.equal(isAuditEligible([{ id: 'cns_tumour', kind: 'resection' }]), true);
    assert.equal(isAuditEligible([{ id: 'lymphoma_node', kind: 'biopsy' }]), true);
    assert.equal(isAuditEligible([{ id: 'soft_tissue_sarcoma', kind: 'resection' }]), true);
    assert.equal(isAuditEligible([{ id: 'bowel_benign', kind: 'benign resection' }]), false);
    assert.equal(isAuditEligible([{ id: 'gastric_biopsy', kind: 'biopsy' }]), false);
  });
});

describe('Batch 2.16 — Cloud Run proxy label vision & block_key routes', () => {
  it('routeChain configures label, block_key, and block_key_complex tiers', async () => {
    const { routeChain } = await import('../cloud-run-proxy/server.mjs');
    const label = routeChain({ task: 'label' });
    assert.equal(label[0].model, 'gemini-helium');
    assert.equal(label[0].thinkingLevel, 'MINIMAL');
    assert.equal(label[1].model, 'gemini-3.5-flash-lite');

    const bk = routeChain({ task: 'block_key' });
    assert.equal(bk[0].model, 'gemini-helium');
    assert.equal(bk[0].thinkingLevel, 'LOW');

    const bkc = routeChain({ task: 'block_key_complex' });
    assert.equal(bkc[0].model, 'gemini-4-neon');
    assert.equal(bkc[0].thinkingLevel, 'MEDIUM');
    assert.equal(bkc[1].model, 'gemini-helium');
  });

  it('validateImage accepts JPEG/PNG base64 and rejects invalid types or encoding', async () => {
    const { validateImage } = await import('../cloud-run-proxy/server.mjs');
    const sample = btoa('synthetic-768px-jpeg');
    const ok = validateImage({ mimeType: 'image/jpeg', data: sample });
    assert.equal(ok.ok, true);
    assert.equal(ok.image.mimeType, 'image/jpeg');
    assert.equal(validateImage({ mimeType: 'image/tiff', data: sample }).ok, false);
    assert.equal(validateImage({ mimeType: 'image/png', data: 'not base64!!!' }).ok, false);
  });

  it('checkPhi allows accessions only when allowAccession is set while still blocking HKID/names', async () => {
    const { checkPhi } = await import('../cloud-run-proxy/server.mjs');
    assert.ok(checkPhi('Case S26-01185 macro').some((h) => h.includes('accession')));
    assert.equal(checkPhi('Case S26-01185 macro', { allowAccession: true }).length, 0);
    assert.ok(checkPhi('Mr Chan A123456(7)', { allowAccession: true }).length >= 2);
  });

  it('callWithFallback sends multimodal inlineData parts for label vision and clamps MINIMAL on fallback', async () => {
    const { callWithFallback } = await import('../cloud-run-proxy/server.mjs');
    const { describeVertexStatus } = await import('../src/vertexai.js');
    assert.match(describeVertexStatus({}), /gemini-helium for biopsies/);
    const calls = [];
    const aiClient = {
      models: {
        async generateContent(req) {
          calls.push(req);
          return { text: '{"lines":["26ZZ012345"]}', usageMetadata: { promptTokenCount: 400, candidatesTokenCount: 50, thoughtsTokenCount: 20 } };
        }
      }
    };
    const b64 = btoa('label-bytes');
    const out = await callWithFallback(aiClient, {
      task: 'label',
      prompt: 'Read this slide label.',
      image: { mimeType: 'image/jpeg', data: b64 }
    });
    assert.equal(out.model, 'gemini-helium');
    assert.equal(out.thinkingLevel, 'MINIMAL');
    assert.equal(calls.length, 1);
    assert.ok(Array.isArray(calls[0].contents));
    assert.equal(calls[0].contents[0].text, 'Read this slide label.');
    assert.deepEqual(calls[0].contents[1], { inlineData: { mimeType: 'image/jpeg', data: b64 } });

    const fallbackCalls = [];
    const fallbackClient = {
      models: {
        async generateContent(req) {
          fallbackCalls.push({ model: req.model, level: req.config.thinkingConfig.thinkingLevel });
          if (req.model === 'gemini-helium') {
            const err = new Error('UNAVAILABLE');
            err.status = 503;
            throw err;
          }
          return { text: '{"lines":[]}', usageMetadata: {} };
        }
      }
    };
    const fb = await callWithFallback(fallbackClient, { task: 'label', prompt: 'Read label', thinkingLevel: 'MINIMAL' });
    assert.equal(fb.model, 'gemini-3.5-flash-lite');
    assert.equal(fb.thinkingLevel, 'LOW');
    assert.equal(fallbackCalls[fallbackCalls.length - 1].level, 'LOW');
  });
});

describe('Han Bridge v2 — Exam REST routing, compact accession PHI guard & Live Viva helpers', () => {
  it('routeChain routes exam_* tasks to Gemini Carbon/Neon/Helium with tier overrides', async () => {
    const { routeChain } = await import('../cloud-run-proxy/server.mjs');
    const essay = routeChain({ task: 'exam_essay' });
    assert.equal(essay[0].model, 'gemini-4-carbon');
    assert.equal(essay[0].thinkingLevel, 'HIGH');
    assert.equal(essay[1].model, 'gemini-4-neon');

    const debrief = routeChain({ task: 'exam_viva_debrief' });
    assert.equal(debrief[0].model, 'gemini-4-carbon');
    assert.equal(debrief[0].thinkingLevel, 'HIGH');

    const mcqFast = routeChain({ task: 'exam_mcq_emq', modelTier: 'fast' });
    assert.equal(mcqFast[0].model, 'gemini-helium');

    const diff = routeChain({ task: 'exam_answer_diff' });
    assert.equal(diff[0].model, 'gemini-4-neon');
    assert.equal(diff[0].thinkingLevel, 'MEDIUM');

    const draftHighest = routeChain({ task: 'exam_note_draft', modelTier: 'highest' });
    assert.equal(draftHighest[0].model, 'gemini-4-carbon');
  });

  it('checkPhi blocks compact HK accessions (26ZZ012345) while permitting F42 clinical stems', async () => {
    const { checkPhi } = await import('../cloud-run-proxy/server.mjs');
    assert.ok(checkPhi('Slide 26ZZ012345 F42 thyroid').some((h) => h.includes('accession')));
    assert.equal(checkPhi('Slide 26ZZ012345 F42 thyroid', { allowAccession: true }).length, 0);
    assert.equal(checkPhi('F42. Thyroid nodule, lobectomy. pT1bN0, BRAF V600E.').length, 0);
  });

  it('validateVivaSetup rejects PHI and enforces hard session timeout clamping', async () => {
    const { checkPhi } = await import('../cloud-run-proxy/server.mjs');
    const { validateVivaSetup, clampSessionSeconds } = await import('../cloud-run-proxy/live-viva.mjs');
    assert.equal(clampSessionSeconds(9999), 900);
    assert.equal(clampSessionSeconds(10), 30);
    assert.equal(validateVivaSetup({ stem: 'Case 26ZZ012345 F42 liver' }, { checkPhi }).ok, false);
    const valid = validateVivaSetup({
      stationTitle: 'Liver medical biopsy',
      stem: 'F42. Liver core biopsy.',
      anchors: ['Interface hepatitis', 'Plasma cells']
    }, { checkPhi });
    assert.equal(valid.ok, true);
    assert.equal(valid.setup.maxSessionSeconds, 480);
  });
});


