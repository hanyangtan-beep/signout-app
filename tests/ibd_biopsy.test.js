// Upgraded IBD biopsy series tests: presets, backward compatibility, dysplasia work-up,
// CMV, necrotising granulomas (TB), treated UC distribution caveat, microscopic colitis,
// non-IBD mimics, ileal pouch/cuff series, snippets, and Checks panel validations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, applyPreset, generate, isVisible } from '../src/engine.js';
import { loadAll } from '../src/registry.js';
import { organPhrase, itisNoun, isIleal, isPouch, isCmvPositive, isMicroscopicColitis, dysplasiaRank } from '../generators/ibd.js';

const registry = await loadAll();
const ibd = registry.ibd_biopsy;

const run = (c) => generate(ibd.schema, ibd.generator, c);
const one = (patch = {}, opts = {}, caseFields = {}) => {
  const c = createCase(ibd.schema, 1);
  Object.assign(c, caseFields);
  Object.assign(c.options, opts);
  Object.assign(c.parts[0].values, patch);
  return run(c);
};
const series = (partPatches, opts = {}, caseFields = {}) => {
  const c = createCase(ibd.schema, partPatches.length);
  Object.assign(c, caseFields);
  Object.assign(c.options, opts);
  partPatches.forEach((p, i) => Object.assign(c.parts[i].values, p));
  return run(c);
};

test('presets construct expected anatomical mapping sets', () => {
  const byId = Object.fromEntries((ibd.schema.presets || []).map((p) => [p.id, p]));
  assert.deepEqual(Object.keys(byId), ['ileocolonoscopy7', 'colon6', 'left3', 'microscopic2', 'pouch3']);
  assert.deepEqual(applyPreset(ibd.schema, byId.ileocolonoscopy7).parts.map((p) => p.values.site),
    ['Terminal ileum', 'Caecum', 'Ascending colon', 'Transverse colon', 'Descending colon', 'Sigmoid colon', 'Rectum']);
  assert.deepEqual(applyPreset(ibd.schema, byId.colon6).parts.map((p) => p.values.site),
    ['Caecum', 'Ascending colon', 'Transverse colon', 'Descending colon', 'Sigmoid colon', 'Rectum']);
  assert.deepEqual(applyPreset(ibd.schema, byId.left3).parts.map((p) => p.values.site),
    ['Descending colon', 'Sigmoid colon', 'Rectum']);
  assert.deepEqual(applyPreset(ibd.schema, byId.microscopic2).parts.map((p) => p.values.site),
    ['Ascending colon', 'Descending colon']);
  const pouchCase = applyPreset(ibd.schema, byId.pouch3);
  assert.deepEqual(pouchCase.parts.map((p) => p.values.site), ['Terminal ileum', 'Ileal pouch', 'Rectal cuff']);
  assert.equal(pouchCase.parts[0].values.specimenDetail, 'pre-pouch ileum');
});

test('legacy saved case_json (original 10 fields only) loads and generates cleanly', () => {
  const legacy = {
    schemaId: 'ibd_biopsy',
    schemaVersion: '2026.09',
    caseTitle: '',
    options: { includeHeader: false, summary: true, nancy: false },
    parts: [
      { label: 'A', values: { site: 'Caecum', villi: 'Preserved', distortion: 'Absent', basalPlasma: 'Absent', chronic: 'Normal', activity: 'Absent', granulomas: 'Absent', metaplasia: 'Absent', dysplasia: 'No dysplasia', additionalNotes: '' } },
      { label: 'B', values: { site: 'Rectum', villi: 'Preserved', distortion: 'Moderate', basalPlasma: 'Diffuse', chronic: 'Moderate', activity: 'Mild', granulomas: 'Absent', metaplasia: 'Paneth cell metaplasia', dysplasia: 'No dysplasia', additionalNotes: '' } }
    ]
  };
  const r = run(legacy);
  assert.ok(!r.report.includes('undefined'));
  assert.ok(r.diagnosis.includes('(B) RECTUM, biopsy - CHRONIC ACTIVE PROCTITIS, mild activity'));
  assert.ok(r.diagnosis.includes('the distribution favours ulcerative colitis.'));
  assert.equal(r.comment, '');
});

test('erosion vs frank ulceration prints cleanly and triggers Nancy erosion check when Nancy is on', () => {
  const er = one({ site: 'Rectum', distortion: 'Marked', basalPlasma: 'Diffuse', chronic: 'Marked', activity: 'Severe', ulcerType: 'Erosion only', cmv: 'CMV IHC negative' }, { nancy: true });
  assert.equal(er.diagnosis, 'RECTUM, biopsy - CHRONIC ACTIVE PROCTITIS, severe activity, with erosion');
  assert.ok(er.microscopy.includes('- Activity: Severe (erosion only)'));
  assert.ok(er.issues.some((i) => i.field === 'ulcerType' && /Nancy Grade 4/.test(i.message)));

  const ulc = one({ site: 'Rectum', distortion: 'Marked', basalPlasma: 'Diffuse', chronic: 'Marked', activity: 'Severe', ulcerType: 'Frank ulceration (granulation tissue)', cmv: 'CMV IHC negative' }, { nancy: true });
  assert.equal(ulc.diagnosis, 'RECTUM, biopsy - CHRONIC ACTIVE PROCTITIS, severe activity, with ulceration');
  assert.ok(ulc.microscopy.includes('- Activity: Severe (ulceration with granulation tissue)'));
  assert.ok(!ulc.issues.some((i) => i.field === 'ulcerType'));
});

test('multi-grade dysplasia summary reports all grades from highest to lowest and scopes snippet parts', () => {
  const r = series([
    { site: 'Caecum', distortion: 'Mild', basalPlasma: 'Focal', chronic: 'Mild', dysplasia: 'Low grade dysplasia', dysplasiaContext: 'Invisible / random biopsy', secondOpinion: 'Confirmed by second GI pathologist' },
    { site: 'Sigmoid colon', specimenDetail: 'targeted raised lesion', distortion: 'Moderate', basalPlasma: 'Diffuse', chronic: 'Moderate', dysplasia: 'High grade dysplasia', dysplasiaSubtype: 'Hypermucinous', dysplasiaContext: 'Visible / targeted lesion', p53Ihc: 'Overexpression (diffuse strong)', secondOpinion: 'Confirmed by second GI pathologist' },
    { site: 'Rectum', distortion: 'Moderate', basalPlasma: 'Diffuse', chronic: 'Moderate' }
  ]);
  const dxLines = r.diagnosis.split('\n');
  assert.equal(dxLines[1], '(B) COLON, sigmoid colon (targeted raised lesion), biopsy - CHRONIC INACTIVE COLITIS; HIGH GRADE DYSPLASIA (hypermucinous; visible / targeted lesion)');
  assert.ok(dxLines[dxLines.length - 1].includes('high grade dysplasia in the sigmoid colon and low grade dysplasia in the caecum'));
  assert.ok(r.microscopy.includes('- p53 immunohistochemistry: Overexpression (diffuse strong)'));
  assert.ok(r.microscopy.includes('- Second GI pathologist review: Confirmed by second GI pathologist'));
  assert.ok(r.comment.includes('parts A and B'));
  assert.ok(!r.comment.includes('part C'));
  assert.ok(r.issues.some((i) => i.part === 'B' && i.field === 'dysplasiaSubtype' && /Non-conventional/.test(i.message)));
});

test('indefinite for dysplasia auto-suggests repeat sampling snippet and second-opinion warning', () => {
  const r = series([
    { site: 'Descending colon', distortion: 'Mild', basalPlasma: 'Focal', chronic: 'Moderate', activity: 'Moderate' },
    { site: 'Rectum', distortion: 'Moderate', basalPlasma: 'Diffuse', chronic: 'Marked', activity: 'Severe', dysplasia: 'Indefinite for dysplasia' }
  ]);
  assert.ok(r.comment.includes('indefinite for dysplasia') && r.comment.includes('part B'));
  assert.ok(!r.comment.includes('multidisciplinary review'));
  assert.ok(r.issues.some((i) => i.part === 'B' && i.level === 'warn' && i.field === 'secondOpinion'));
  assert.ok(r.issues.some((i) => i.part === 'B' && i.level === 'info' && i.field === 'dysplasiaContext'));
});

test('invasive adenocarcinoma prints cleanly without firing dysplasia snippet', () => {
  const r = one({ site: 'Sigmoid colon', distortion: 'Moderate', basalPlasma: 'Diffuse', chronic: 'Moderate', dysplasia: 'Invasive adenocarcinoma', dysplasiaContext: 'Visible / targeted lesion' });
  assert.equal(r.diagnosis, 'COLON, sigmoid colon, biopsy - CHRONIC INACTIVE COLITIS; INVASIVE ADENOCARCINOMA (visible / targeted lesion)');
  assert.equal(dysplasiaRank({ dysplasia: 'Invasive adenocarcinoma' }), 4);
  assert.equal(r.comment, '');
});

test('necrotising granulomas with ZN stain exclude Crohn verdict, warn TB, and auto-suggest TB snippet', () => {
  const r = series([
    { site: 'Caecum', distortion: 'Moderate', basalPlasma: 'Focal', chronic: 'Marked', activity: 'Moderate', granulomas: 'Necrotising / caseating', znStain: 'Positive (acid-fast bacilli seen)' },
    { site: 'Rectum' }
  ]);
  assert.ok(r.diagnosis.includes('with necrotising epithelioid granuloma(s); acid-fast bacilli identified on Ziehl-Neelsen stain'));
  assert.ok(r.diagnosis.includes('an infectious aetiology including intestinal tuberculosis should be excluded.'));
  assert.ok(!r.diagnosis.includes("favour Crohn's disease"));
  assert.ok(r.microscopy.includes('- Ziehl-Neelsen (AFB) stain: Positive (acid-fast bacilli seen)'));
  assert.ok(r.comment.includes('intestinal tuberculosis') && r.comment.includes('part A'));
  assert.ok(r.issues.some((i) => i.part === 'A' && i.level === 'warn' && i.field === 'granulomas'));
});

test('CMV positivity prints in diagnosis, summary, and comment; severe activity without CMV fires Check', () => {
  const r = series([
    { site: 'Descending colon', distortion: 'Moderate', basalPlasma: 'Diffuse', chronic: 'Moderate', activity: 'Severe' },
    { site: 'Rectum', distortion: 'Marked', basalPlasma: 'Diffuse', chronic: 'Marked', activity: 'Severe', cmv: 'CMV positive (numerous inclusions)' }
  ]);
  assert.ok(r.diagnosis.includes('CYTOMEGALOVIRUS PROCTITIS'));
  assert.ok(r.diagnosis.includes('cytomegalovirus superinfection in the rectum'));
  assert.ok(r.comment.includes('superimposed CMV colitis') && r.comment.includes('part B'));
  assert.equal(isCmvPositive({ cmv: 'CMV positive (rare inclusions)' }), true);
  assert.ok(r.issues.some((i) => i.part === 'A' && i.field === 'cmv' && /CMV superinfection/.test(i.message)));
  assert.ok(!r.issues.some((i) => i.part === 'B' && i.field === 'cmv'));
});

test('treated UC with rectal sparing / patchy healing does not misassign Crohn disease', () => {
  const r = series([
    { site: 'Ascending colon', distortion: 'Moderate', basalPlasma: 'Diffuse', chronic: 'Moderate', activity: 'Mild' },
    { site: 'Descending colon' },
    { site: 'Sigmoid colon', distortion: 'Moderate', basalPlasma: 'Diffuse', chronic: 'Moderate' },
    { site: 'Rectum' }
  ], {}, { clinicalContext: 'Known ulcerative colitis', treatment: 'Topical rectal therapy (enema / suppository)' });
  assert.ok(!r.diagnosis.includes("favour Crohn's disease"));
  assert.ok(r.diagnosis.includes('may reflect medical or topical therapy and does not exclude ulcerative colitis'));
  assert.ok(r.comment.includes('patchy histological healing or rectal sparing'));
  assert.ok(r.issues.some((i) => /topical rectal therapy/.test(i.message)));
});

test('microscopic colitis patterns produce dedicated diagnosis, summary, snippet, and threshold checks', () => {
  const r = series([
    { site: 'Ascending colon', chronic: 'Mild', specialPattern: 'Collagenous colitis', collagenBand: 'Thickened (>10 microns)', ielCount: 'Borderline (10-20 per 100)', otherStains: 'Masson trichrome confirms thickened subepithelial collagen band' },
    { site: 'Descending colon', chronic: 'Mild', specialPattern: 'Collagenous colitis', collagenBand: 'Borderline (5-10 microns)' }
  ], {}, { clinicalContext: 'Chronic diarrhoea (rule out microscopic colitis)' });
  assert.equal(isMicroscopicColitis({ specialPattern: 'Collagenous colitis' }), true);
  assert.ok(r.diagnosis.includes('(A) COLON, ascending colon, biopsy - COLLAGENOUS COLITIS'));
  assert.ok(r.diagnosis.endsWith('SUMMARY: Collagenous colitis involving the ascending colon and descending colon; no dysplasia.'));
  assert.ok(r.microscopy.includes('- Subepithelial collagen band: Thickened (>10 microns)'));
  assert.ok(r.microscopy.includes('- Special / ancillary stains: Masson trichrome confirms thickened subepithelial collagen band'));
  assert.ok(r.comment.includes('NSAIDs, proton pump inhibitors'));
  assert.ok(r.issues.some((i) => i.part === 'B' && i.level === 'warn' && i.field === 'collagenBand'));

  const lc = one({ site: 'Descending colon', chronic: 'Mild', specialPattern: 'Lymphocytic colitis', ielCount: 'Normal (<10 per 100)' });
  assert.equal(lc.diagnosis, 'COLON, descending colon, biopsy - LYMPHOCYTIC COLITIS');
  assert.ok(lc.issues.some((i) => i.level === 'warn' && i.field === 'ielCount'));
});

test('non-IBD mimics and incidental patterns print cleanly standalone and alongside colitis', () => {
  assert.equal(one({ site: 'Sigmoid colon', specialPattern: 'Ischaemic-type injury' }).diagnosis, 'COLON, sigmoid colon, biopsy - ISCHAEMIC-TYPE MUCOSAL INJURY');
  assert.equal(one({ site: 'Sigmoid colon', specialPattern: 'Pseudomembranous colitis' }).diagnosis, 'COLON, sigmoid colon, biopsy - PSEUDOMEMBRANOUS COLITIS');
  assert.equal(one({ site: 'Rectum', specialPattern: 'Diversion colitis' }).diagnosis, 'RECTUM, biopsy - DIVERSION PROCTITIS');
  assert.equal(one({ site: 'Rectum', specialPattern: 'Mucosal prolapse / solitary rectal ulcer' }).diagnosis, 'RECTUM, biopsy - MUCOSAL PROLAPSE-TYPE CHANGES');
  assert.equal(one({ site: 'Descending colon', specialPattern: 'Apoptotic / drug-related colopathy' }).diagnosis, 'COLON, descending colon, biopsy - APOPTOTIC / DRUG-RELATED COLOPATHY');
  assert.equal(one({ site: 'Caecum', specialPattern: 'Melanosis coli' }).diagnosis, 'COLON, caecum, biopsy - NO SIGNIFICANT HISTOLOGICAL ABNORMALITY, no evidence of active or chronic colitis; melanosis coli');
  assert.equal(one({ site: 'Rectum', distortion: 'Mild', basalPlasma: 'Focal', specialPattern: 'Intestinal spirochaetosis' }).diagnosis, 'RECTUM, biopsy - CHRONIC INACTIVE PROCTITIS; intestinal spirochaetosis');
});

test('ileal pouch series reports pouchitis, cuffitis and pre-pouch ileitis cleanly', () => {
  assert.equal(isIleal('Ileal pouch'), true);
  assert.equal(isPouch('Ileal pouch'), true);
  assert.equal(organPhrase('Ileal pouch'), 'ILEAL POUCH');
  assert.equal(organPhrase('Rectal cuff'), 'RECTAL CUFF');
  assert.equal(itisNoun('Ileal pouch'), 'POUCHITIS');
  assert.equal(itisNoun('Rectal cuff'), 'CUFFITIS');

  const r = series([
    { site: 'Terminal ileum', specimenDetail: 'pre-pouch ileum', villi: 'Preserved' },
    { site: 'Ileal pouch', villi: 'Markedly blunted / flat', distortion: 'Moderate', basalPlasma: 'Diffuse', chronic: 'Marked', activity: 'Moderate' },
    { site: 'Rectal cuff', distortion: 'Mild', basalPlasma: 'Focal', chronic: 'Moderate', activity: 'Mild' }
  ]);
  assert.ok(r.diagnosis.includes('(A) TERMINAL ILEUM (pre-pouch ileum), biopsy - NO SIGNIFICANT HISTOLOGICAL ABNORMALITY'));
  assert.ok(r.diagnosis.includes('(B) ILEAL POUCH, biopsy - CHRONIC ACTIVE POUCHITIS, moderate activity, with marked villous blunting'));
  assert.ok(r.diagnosis.includes('(C) RECTAL CUFF, biopsy - CHRONIC ACTIVE CUFFITIS, mild activity'));
  assert.ok(r.diagnosis.endsWith('SUMMARY: Chronic active pouchitis; pre-pouch ileum without significant abnormality; chronic active cuffitis; no dysplasia.'));
});

test('clinical checks catch Paneth metaplasia in right colon, right-colon cellularity, backwash ileitis, duplicate sites and 1 piece', () => {
  const rightPaneth = one({ site: 'Caecum', metaplasia: 'Paneth cell metaplasia', pieces: '1' });
  assert.ok(rightPaneth.issues.some((i) => i.level === 'warn' && i.field === 'metaplasia'));
  assert.ok(rightPaneth.issues.some((i) => i.level === 'info' && i.field === 'pieces'));

  const leftPaneth = one({ site: 'Descending colon', metaplasia: 'Paneth cell metaplasia' });
  assert.ok(!leftPaneth.issues.some((i) => i.field === 'metaplasia'));

  const rightMild = one({ site: 'Ascending colon', chronic: 'Mild' });
  assert.ok(rightMild.issues.some((i) => i.level === 'info' && i.field === 'chronic'));

  const dup = series([{ site: 'Rectum' }, { site: 'Rectum' }]);
  assert.ok(dup.issues.some((i) => i.part === 'B' && i.level === 'warn' && i.field === 'site' && /Duplicate site/.test(i.message)));

  const backwash = series([
    { site: 'Terminal ileum', distortion: 'Mild', chronic: 'Mild', activity: 'Mild' },
    { site: 'Caecum', distortion: 'Moderate', basalPlasma: 'Diffuse', chronic: 'Moderate', activity: 'Moderate' },
    { site: 'Rectum', distortion: 'Marked', basalPlasma: 'Diffuse', chronic: 'Marked', activity: 'Moderate' }
  ]);
  assert.ok(backwash.issues.some((i) => i.level === 'info' && /backwash ileitis/i.test(i.message)));
});

test('every conditional field visibility rule and check field reference is valid on ibd_biopsy', () => {
  const ids = new Set(ibd.schema.fields.map((f) => f.id));
  const fById = Object.fromEntries(ibd.schema.fields.map((f) => [f.id, f]));
  assert.equal(isVisible(fById.villi, { site: 'Ileal pouch' }), true);
  assert.equal(isVisible(fById.villi, { site: 'Sigmoid colon' }), false);
  assert.equal(isVisible(fById.ulcerType, { activity: 'Severe' }), true);
  assert.equal(isVisible(fById.ulcerType, { activity: 'Moderate' }), false);
  assert.equal(isVisible(fById.znStain, { granulomas: 'Necrotising / caseating' }), true);
  assert.equal(isVisible(fById.znStain, { granulomas: 'Crypt-rupture associated' }), false);
  assert.equal(isVisible(fById.collagenBand, { specialPattern: 'Collagenous colitis' }), true);
  assert.equal(isVisible(fById.collagenBand, { specialPattern: 'Ischaemic-type injury' }), false);
  assert.equal(isVisible(fById.p53Ihc, { dysplasia: 'Low grade dysplasia' }), true);
  assert.equal(isVisible(fById.p53Ihc, { dysplasia: 'No dysplasia' }), false);

  // Trigger a broad set of checks and verify every named field exists in schema.fields
  const r = series([
    { site: 'Caecum', pieces: '1', metaplasia: 'Paneth cell metaplasia', activity: 'Severe', ulcerType: 'Erosion only', granulomas: 'Necrotising / caseating', dysplasia: 'High grade dysplasia', dysplasiaSubtype: 'Hypermucinous', specialPattern: 'Collagenous colitis', collagenBand: 'Normal (<5 microns)' },
    { site: 'Caecum', chronic: 'Mild', specialPattern: 'Lymphocytic colitis', ielCount: 'Borderline (10-20 per 100)' }
  ], { nancy: true });
  assert.ok(r.issues.length >= 8);
  for (const issue of r.issues) {
    if (issue.field) assert.ok(ids.has(issue.field), `unknown check field ${issue.field}`);
  }
  // Report-register rule: no textbook citations or numeric thresholds leak into printed prose
  assert.ok(!/ECCO|SCENIC|BSG|Choi|Marchal-Bressenot/i.test(r.report));
});
