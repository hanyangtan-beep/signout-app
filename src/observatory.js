// Clinical Observatory Engine (Phase 2):
// Pure analytics for Living Guidelines & Cohort Stage Migration (Tab 2),
// Clinical QA & Calibration (Tab 3), and Readiness & Personal Blind-Spot Radar (Tab 4).
// Zero PHI ever leaves the browser.

import { figo2009 as endoFigo2009, figo2023 as endoFigo2023 } from './staging/endometrium.js';
import { T as lungT, N as lungN, M as lungM, stageGroup as lungStage9 } from './staging/lung.js';
import { T as cervixT, N as cervixN, M as cervixM, stageGroup as cervixStage9, figoDiffers as cervixFigoDiffers, base as cervixBase } from './staging/cervix.js';
import { HOSPITAL_IHC_INVENTORY } from './ihcinventory.js';

export const COHORT_CACHE_KEY = 'signout.observatory.cohort.v1';

// ---------- Stage Rank Ordering (for upstage/downstage classification) ----------

const STAGE_ORDER = [
  '0', 'I', 'IA', 'IA1', 'IA2', 'IA3', 'IAm', 'IB', 'IB1', 'IB2', 'IB3', 'IC',
  'II', 'IIA', 'IIA1', 'IIA2', 'IIB', 'IIC', 'IICm',
  'III', 'IIIA', 'IIIA1', 'IIIA2', 'IIIB', 'IIIB1', 'IIIB2', 'IIIC', 'IIIC1', 'IIIC1i', 'IIIC1ii', 'IIIC1p', 'IIIC2', 'IIIC2i', 'IIIC2ii', 'IIIC2p',
  'IV', 'IVA', 'IVB', 'IVC'
];

function stageRank(label) {
  const clean = String(label ?? '').replace(/^Stage\s+/i, '').trim();
  const idx = STAGE_ORDER.indexOf(clean);
  if (idx >= 0) return idx;
  const roman = /^(IV|III|II|I|0)/.exec(clean);
  return roman ? STAGE_ORDER.indexOf(roman[1]) : -1;
}

function migrationDirection(a, b) {
  if (!a || !b) return 'unknown';
  if (a === b) return 'same';
  const ra = stageRank(a);
  const rb = stageRank(b);
  if (ra < 0 || rb < 0 || ra === rb) return 'changed';
  return rb > ra ? 'up' : 'down';
}

// ---------- Lung AJCC 8th Edition Stage Group (for 8th <-> 9th comparison) ----------

function lungStage8(Tc, Nc, Mc) {
  if (/^M1c/.test(Mc)) return 'IVB';
  if (Mc === 'M1a' || Mc === 'M1b') return 'IVA';
  if (Tc === 'TX' || Tc === 'T0') return null;
  const tg = Tc === 'Tis' ? 'Tis' : /^T1/.test(Tc) ? 'T1' : /^T2/.test(Tc) ? 'T2' : Tc === 'T3' ? 'T3' : Tc === 'T4' ? 'T4' : null;
  const n = Nc === 'NX' ? 'N0' : /^N2/.test(Nc) ? 'N2' : Nc;
  if (tg === 'Tis') return n === 'N0' ? '0' : null;
  if (n === 'N3') return tg === 'T1' || tg === 'T2' ? 'IIIB' : 'IIIC';
  if (n === 'N2') return tg === 'T1' || tg === 'T2' ? 'IIIA' : 'IIIB';
  if (n === 'N1') return tg === 'T1' || tg === 'T2' ? 'IIB' : 'IIIA';
  switch (Tc) {
    case 'T1mi': case 'T1a': return 'IA1';
    case 'T1b': return 'IA2';
    case 'T1c': return 'IA3';
    case 'T2a': return 'IB';
    case 'T2b': return 'IIA';
    case 'T3': return 'IIB';
    case 'T4': return 'IIIA';
    default: return null;
  }
}

// ---------- Single-Case Living Guidelines Comparison (Checks toggle + Cohort) ----------

/**
 * Compare staging editions for a single part (`endometrial_carcinoma`, `lung_carcinoma`, `cervical_carcinoma`).
 * Checks-only / Observatory-only: never alters printed report prose.
 */
export function compareStageEditionsForPart(templateId, values = {}) {
  const v = values && typeof values === 'object' ? values : {};

  if (templateId === 'endometrial_carcinoma') {
    const f09 = endoFigo2009(v);
    const f23 = endoFigo2023(v);
    const stageA = f09.stage || null;
    const stageB = f23.stage || null;
    const changed = Boolean(stageA && stageB && stageA !== stageB);
    const direction = migrationDirection(stageA, stageB);
    let explanation = 'Same stage group across FIGO 2009 and FIGO 2023.';
    if (!stageA || !stageB) {
      explanation = f23.basis || f09.note || 'Insufficient staging parameters recorded.';
    } else if (changed) {
      explanation = `Migrates ${stageA} (FIGO 2009) → ${stageB} (FIGO 2023): ${f23.basis}${f23.conditional ? ` (${f23.conditional})` : ''}.`;
    } else if (f23.conditional) {
      explanation = `${stageB}: ${f23.basis} (${f23.conditional}).`;
    }
    return {
      supported: true,
      templateId,
      title: 'Endometrial carcinoma · FIGO 2009 ↔ FIGO 2023',
      editionA: 'FIGO 2009',
      editionB: 'FIGO 2023',
      stageA,
      stageB,
      changed,
      direction,
      explanation,
      detailA: f09.note || '',
      detailB: [f23.basis, f23.conditional].filter(Boolean).join('; ')
    };
  }

  if (templateId === 'lung_carcinoma') {
    const t = lungT(v).cat;
    const n9 = lungN(v).cat;
    const m9 = lungM(v).cat;
    const n8 = /^N2/.test(n9) ? 'N2' : n9;
    const m8 = /^M1c/.test(m9) ? 'M1c' : m9;
    const stageA = lungStage8(t, n8, m8);
    const stageB = lungStage9(t, n9, m9);
    const changed = Boolean(stageA && stageB && stageA !== stageB);
    const direction = migrationDirection(stageA, stageB);
    const reasons = [];
    if (n9 !== n8) reasons.push(`${n8} split to ${n9}`);
    if (m9 !== m8) reasons.push(`${m8} split to ${m9}`);
    if (changed && /^T1/.test(t) && n9 === 'N1') reasons.push('T1 N1 downstaged IIB → IIA in AJCC 9th');
    if (changed && /^T1/.test(t) && n9 === 'N2a') reasons.push('T1 N2a (single mediastinal station) downstaged IIIA → IIB in AJCC 9th');
    if (changed && /^T2/.test(t) && n9 === 'N2b') reasons.push('T2 N2b (multi-station N2) upstaged IIIA → IIIB in AJCC 9th');
    if (changed && t === 'T3' && n9 === 'N2a') reasons.push('T3 N2a downstaged IIIB → IIIA in AJCC 9th');
    const explanation = !stageA || !stageB
      ? 'Tumour size / nodal parameters incomplete for stage grouping.'
      : changed
        ? `Migrates ${stageA} (AJCC 8th, ${t} ${n8}) → ${stageB} (AJCC 9th, ${t} ${n9})${reasons.length ? `: ${reasons.join('; ')}` : ''}.`
        : `Unchanged stage group ${stageB} (${t} ${n9}${m9 !== 'M-' ? ` ${m9}` : ''})${reasons.length ? ` — category refinement: ${reasons.join('; ')}` : ''}.`;
    return {
      supported: true,
      templateId,
      title: 'Lung carcinoma · AJCC 8th ↔ AJCC 9th',
      editionA: 'AJCC 8th',
      editionB: 'AJCC 9th',
      stageA,
      stageB,
      changed,
      direction,
      explanation,
      detailA: `${t} ${n8}${m8 !== 'M-' ? ` ${m8}` : ''}`,
      detailB: `${t} ${n9}${m9 !== 'M-' ? ` ${m9}` : ''}`
    };
  }

  if (templateId === 'cervical_carcinoma') {
    const t = cervixT(v).cat;
    const n = cervixN(v).cat;
    const m = cervixM(v).cat;
    const nEff = n === 'NX' ? 'N0' : n;
    const stageAjcc = cervixStage9(t, nEff, m) || null;
    const differs = cervixFigoDiffers(v);
    let stageFigo = differs ? (cervixStage9(t, nEff, 'M-') || null) : stageAjcc;
    if (stageFigo && /^IIIC[12]$/.test(stageFigo) && n !== 'NX') stageFigo = `${stageFigo}p`;
    const cleanFigo = stageFigo ? stageFigo.replace(/p$/, '') : null;
    const changed = Boolean(stageAjcc && cleanFigo && stageAjcc !== cleanFigo);
    const direction = migrationDirection(cleanFigo, stageAjcc);
    let explanation = 'FIGO 2018 and AJCC 9th edition assign the same stage group.';
    if (!stageAjcc && !stageFigo) {
      explanation = 'Depth of invasion / tumour size incomplete for stage grouping.';
    } else if (differs) {
      explanation = `Divergent staging: adnexal/uterine serosal involvement is pM1 (Stage IVB) in AJCC 9th, whereas FIGO 2018 disregards it (Stage ${stageFigo || 'by T/N'}).`;
    } else if (stageFigo && stageFigo !== stageAjcc) {
      explanation = `Equivalent stage group (${stageFigo} in FIGO 2018 pathological notation ↔ ${stageAjcc} in AJCC 9th).`;
    }
    return {
      supported: true,
      templateId,
      title: 'Cervical carcinoma · FIGO 2018 ↔ AJCC 9th',
      editionA: 'FIGO 2018',
      editionB: 'AJCC 9th',
      stageA: stageFigo,
      stageB: stageAjcc,
      changed,
      direction,
      explanation,
      detailA: `FIGO ${stageFigo || 'unassigned'} (${cervixBase(t)} ${cervixBase(n)})`,
      detailB: `AJCC 9th ${stageAjcc || 'unassigned'} (${t} ${n}${m === 'M1' ? ' M1' : ''})`
    };
  }

  return { supported: false, templateId };
}

export const LIVING_GUIDELINE_TEMPLATES = ['endometrial_carcinoma', 'lung_carcinoma', 'cervical_carcinoma'];

/** Helper: iterate over all parts of all cohort rows safely. */
function eachCohortPart(rows, cb) {
  for (const row of rows || []) {
    const cs = row?.caseState;
    if (!cs || typeof cs !== 'object') continue;
    const parts = Array.isArray(cs.parts) && cs.parts.length
      ? cs.parts
      : [{ label: 'A', templateId: cs.schemaId || row.template || '', values: cs.values || {} }];
    for (const part of parts) {
      const tpl = String(part?.templateId || cs.schemaId || row.template || '').trim();
      if (!tpl) continue;
      cb(row, cs, part, tpl);
    }
  }
}

// ---------- Tab 2: Retrospective Cohort Stage Migration ----------

export function computeStageMigrationReport(rows) {
  const protocols = {
    endometrial_carcinoma: {
      templateId: 'endometrial_carcinoma',
      title: 'Endometrial Carcinoma',
      editionA: 'FIGO 2009',
      editionB: 'FIGO 2023',
      cases: [],
      matrix: new Map(),
      upstaged: 0,
      downstaged: 0,
      unchanged: 0,
      unassigned: 0
    },
    lung_carcinoma: {
      templateId: 'lung_carcinoma',
      title: 'Lung Carcinoma',
      editionA: 'AJCC 8th',
      editionB: 'AJCC 9th',
      cases: [],
      matrix: new Map(),
      upstaged: 0,
      downstaged: 0,
      unchanged: 0,
      unassigned: 0
    },
    cervical_carcinoma: {
      templateId: 'cervical_carcinoma',
      title: 'Cervical Carcinoma',
      editionA: 'FIGO 2018',
      editionB: 'AJCC 9th',
      cases: [],
      matrix: new Map(),
      upstaged: 0,
      downstaged: 0,
      unchanged: 0,
      unassigned: 0
    }
  };

  eachCohortPart(rows, (row, _cs, part, tpl) => {
    const proto = protocols[tpl];
    if (!proto) return;
    const diff = compareStageEditionsForPart(tpl, part.values || {});
    if (!diff.supported) return;
    proto.cases.push({
      accession: row.accession,
      updated: row.updated || '',
      partLabel: part.label || 'A',
      stageA: diff.stageA,
      stageB: diff.stageB,
      changed: diff.changed,
      direction: diff.direction,
      explanation: diff.explanation
    });
    if (!diff.stageA || !diff.stageB) {
      proto.unassigned += 1;
    } else {
      const pairKey = `${diff.stageA} → ${diff.stageB}`;
      const existing = proto.matrix.get(pairKey) || { from: diff.stageA, to: diff.stageB, direction: diff.direction, count: 0, accessions: [] };
      existing.count += 1;
      existing.accessions.push(row.accession);
      proto.matrix.set(pairKey, existing);
      if (diff.direction === 'up') proto.upstaged += 1;
      else if (diff.direction === 'down') proto.downstaged += 1;
      else proto.unchanged += 1;
    }
  });

  return Object.values(protocols).map((p) => ({
    templateId: p.templateId,
    title: p.title,
    editionA: p.editionA,
    editionB: p.editionB,
    total: p.cases.length,
    upstaged: p.upstaged,
    downstaged: p.downstaged,
    unchanged: p.unchanged,
    unassigned: p.unassigned,
    migrated: p.upstaged + p.downstaged,
    migrations: [...p.matrix.values()].sort((a, b) => (b.from !== b.to) - (a.from !== a.to) || b.count - a.count),
    cases: p.cases
  }));
}

// ---------- Tab 3: Clinical QA & Calibration ----------

function gleasonGradeGroup(primary, secondary) {
  const p = Number(primary);
  const s = Number(secondary);
  if (![3, 4, 5].includes(p) || ![3, 4, 5].includes(s)) return null;
  const sum = p + s;
  if (sum <= 6) return 'GG1 (3+3)';
  if (p === 3 && s === 4) return 'GG2 (3+4)';
  if (p === 4 && s === 3) return 'GG3 (4+3)';
  if (sum === 8) return 'GG4 (8)';
  return 'GG5 (9–10)';
}

function parsePctGp4Bucket(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/^<\s*5\b/.test(s)) return '<5%';
  const m = /(\d+(?:\.\d+)?)/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  if (n < 5) return '<5%';
  if (n <= 20) return '5–20%';
  if (n <= 45) return '25–45%';
  return '≥50%';
}

function isPositiveMargin(val) {
  const s = String(val ?? '').trim().toLowerCase();
  return Boolean(s && /\b(involved|positive)\b/.test(s) && !/\b(uninvolved|not involved|clear|negative)\b/.test(s));
}

// Build fast IHC matcher against QMH live 190-stain inventory (displaying standard pathology names only).
const IHC_MATCHERS = (() => {
  const seen = new Set();
  const list = [];
  for (const item of HOSPITAL_IHC_INVENTORY) {
    if (item.isControl) continue;
    const display = item.displayName;
    if (!display || seen.has(display.toLowerCase())) continue;
    seen.add(display.toLowerCase());
    const aliases = new Set([display]);
    if (item.code && item.code.length >= 3 && !/^-ve$/i.test(item.code)) aliases.add(item.code);
    const escaped = [...aliases]
      .filter((a) => a.length >= 2)
      .sort((a, b) => b.length - a.length)
      .map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (escaped.length) {
      list.push({
        displayName: display,
        re: new RegExp(`(?<![a-z0-9])${escaped.join('|')}(?![a-z0-9])`, 'i')
      });
    }
  }
  return list;
})();

function extractStainsFromValues(values) {
  const found = new Set();
  const texts = [];
  for (const [k, val] of Object.entries(values || {})) {
    if (!/(ihc|stain|ancillary|mmr|p16|p53|her2|er|pr|ki67|pdl1|eber|calretinin|additionalNotes|comment)/i.test(k)) continue;
    if (typeof val === 'string' && val.trim() && !/^(not performed|not assessed|none|absent|negative|n\/a|pending)$/i.test(val.trim())) {
      texts.push(`${k}: ${val}`);
    } else if (Array.isArray(val)) {
      for (const x of val) if (typeof x === 'string' && x.trim()) texts.push(x);
    }
  }
  if (!texts.length) return [];
  const joined = texts.join(' ; ');
  for (const m of IHC_MATCHERS) {
    if (m.re.test(joined)) found.add(m.displayName);
  }
  return [...found];
}

export function computeClinicalQa(rows) {
  // 1. Prostate biopsy QA
  const prostate = {
    cases: new Set(),
    parts: 0,
    positiveParts: 0,
    targetedParts: 0,
    targetedPositive: 0,
    systematicParts: 0,
    systematicPositive: 0,
    categories: {},
    gradeGroups: { 'GG1 (3+3)': 0, 'GG2 (3+4)': 0, 'GG3 (4+3)': 0, 'GG4 (8)': 0, 'GG5 (9–10)': 0 },
    gp4Buckets: { '<5%': 0, '5–20%': 0, '25–45%': 0, '≥50%': 0 }
  };

  // 2. GI & Cancer resection QA
  const crc = {
    cases: 0,
    lnAssessed: 0,
    lnGe12: 0,
    lnSum: 0,
    marginAssessed: 0,
    marginPositive: 0
  };
  const polyps = {
    parts: 0,
    types: {},
    hgdCount: 0,
    sslCount: 0,
    adenomaCount: 0
  };
  const gastric = {
    parts: 0,
    hpPositive: 0,
    imPresent: 0,
    atrophyPresent: 0,
    highRiskAtrophyOrIm: 0
  };

  // 3. Frozen section QA
  const frozen = {
    parts: 0,
    concordant: 0,
    discordant: 0,
    deferred: 0,
    reasons: {}
  };

  // 4. IHC Stain Utilisation Radar
  const ihcCounts = new Map();
  let ihcCases = 0;
  let ihcTotalOrders = 0;
  const widePanels = [];

  for (const row of rows || []) {
    const cs = row?.caseState;
    if (!cs) continue;
    const caseStains = new Set();
    const parts = Array.isArray(cs.parts) && cs.parts.length
      ? cs.parts
      : [{ label: 'A', templateId: cs.schemaId || row.template || '', values: cs.values || {} }];

    for (const part of parts) {
      const tpl = String(part?.templateId || cs.schemaId || row.template || '').trim();
      const v = part?.values || {};

      // Collect IHC stains per case
      for (const st of extractStainsFromValues(v)) caseStains.add(st);

      // Prostate biopsy
      if (tpl === 'prostate_biopsy') {
        prostate.cases.add(row.accession);
        prostate.parts += 1;
        const cat = String(v.category || 'Unspecified').trim() || 'Unspecified';
        prostate.categories[cat] = (prostate.categories[cat] || 0) + 1;
        const isPos = /^adenocarcinoma/i.test(cat);
        if (isPos) prostate.positiveParts += 1;
        if (/mri[- ]?targeted/i.test(String(v.samplingType || ''))) {
          prostate.targetedParts += 1;
          if (isPos) prostate.targetedPositive += 1;
        } else {
          prostate.systematicParts += 1;
          if (isPos) prostate.systematicPositive += 1;
        }
        if (isPos) {
          const gg = gleasonGradeGroup(v.primary, v.secondary);
          if (gg) prostate.gradeGroups[gg] += 1;
          const b = parsePctGp4Bucket(v.pct45);
          if (b) prostate.gp4Buckets[b] += 1;
        }
      }

      // Colorectal resection
      if (tpl === 'colon_resection') {
        crc.cases += 1;
        const nEx = Number(v.nodesExamined);
        if (Number.isFinite(nEx) && nEx > 0) {
          crc.lnAssessed += 1;
          crc.lnSum += nEx;
          if (nEx >= 12) crc.lnGe12 += 1;
        }
        const mVals = [v.proximalMargin, v.distalMargin, v.radialMargin].filter((x) => typeof x === 'string' && x.trim());
        if (mVals.length > 0) {
          crc.marginAssessed += 1;
          if (mVals.some(isPositiveMargin)) crc.marginPositive += 1;
        }
      }

      // Colonic polyp
      if (tpl === 'colonic_polyp') {
        polyps.parts += 1;
        const pt = String(v.type || 'Unspecified').trim() || 'Unspecified';
        polyps.types[pt] = (polyps.types[pt] || 0) + 1;
        if (/sessile serrated/i.test(pt)) polyps.sslCount += 1;
        if (/adenoma/i.test(pt)) polyps.adenomaCount += 1;
        if (/high[- ]?grade/i.test(String(v.dysplasia || '')) || v.hgdFocal === true) polyps.hgdCount += 1;
      }

      // Gastric biopsy
      if (tpl === 'gastric_biopsy') {
        gastric.parts += 1;
        const hp = String(v.hp || '').trim();
        if (hp && !/^absent$/i.test(hp)) gastric.hpPositive += 1;
        const im = String(v.imDegree || '').trim();
        if (im && !/^absent$/i.test(im)) gastric.imPresent += 1;
        const at = String(v.atrophy || '').trim();
        if (at && !/^absent$/i.test(at)) gastric.atrophyPresent += 1;
        if (/^(moderate|marked)$/i.test(im) || /^(moderate|marked)$/i.test(at)) gastric.highRiskAtrophyOrIm += 1;
      }

      // Frozen section
      if (tpl === 'frozen_section') {
        frozen.parts += 1;
        const corr = String(v.correlation || '').trim();
        if (/^concordant$/i.test(corr)) frozen.concordant += 1;
        else if (/^discordant$/i.test(corr)) {
          frozen.discordant += 1;
          const rsn = String(v.discordanceReason || 'Unspecified').trim() || 'Unspecified';
          frozen.reasons[rsn] = (frozen.reasons[rsn] || 0) + 1;
        } else if (/^deferred$/i.test(corr) || Object.entries(v).some(([k, val]) => /Result$/i.test(k) && /defer/i.test(String(val || '')))) {
          frozen.deferred += 1;
        }
      }
    }

    if (caseStains.size > 0) {
      ihcCases += 1;
      ihcTotalOrders += caseStains.size;
      for (const st of caseStains) ihcCounts.set(st, (ihcCounts.get(st) || 0) + 1);
      if (caseStains.size >= 8) {
        widePanels.push({ accession: row.accession, template: row.template || cs.schemaId || '', count: caseStains.size, stains: [...caseStains].sort() });
      }
    }
  }

  const topStains = [...ihcCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 20);

  return {
    totalCases: (rows || []).length,
    prostate: {
      ...prostate,
      caseCount: prostate.cases.size,
      cases: undefined,
      positivityPct: prostate.parts ? Math.round((100 * prostate.positiveParts) / prostate.parts) : null,
      targetedPct: prostate.targetedParts ? Math.round((100 * prostate.targetedPositive) / prostate.targetedParts) : null,
      systematicPct: prostate.systematicParts ? Math.round((100 * prostate.systematicPositive) / prostate.systematicParts) : null
    },
    crc: {
      ...crc,
      lnMean: crc.lnAssessed ? Number((crc.lnSum / crc.lnAssessed).toFixed(1)) : null,
      lnCompliancePct: crc.lnAssessed ? Math.round((100 * crc.lnGe12) / crc.lnAssessed) : null,
      marginPositivePct: crc.marginAssessed ? Math.round((100 * crc.marginPositive) / crc.marginAssessed) : null
    },
    polyps: {
      ...polyps,
      sslPct: polyps.parts ? Math.round((100 * polyps.sslCount) / polyps.parts) : null,
      hgdPct: polyps.parts ? Math.round((100 * polyps.hgdCount) / polyps.parts) : null
    },
    gastric: {
      ...gastric,
      hpPct: gastric.parts ? Math.round((100 * gastric.hpPositive) / gastric.parts) : null,
      imPct: gastric.parts ? Math.round((100 * gastric.imPresent) / gastric.parts) : null,
      atrophyPct: gastric.parts ? Math.round((100 * gastric.atrophyPresent) / gastric.parts) : null
    },
    frozen: {
      ...frozen,
      correlatedTotal: frozen.concordant + frozen.discordant,
      concordancePct: (frozen.concordant + frozen.discordant)
        ? Math.round((100 * frozen.concordant) / (frozen.concordant + frozen.discordant))
        : null,
      deferralPct: frozen.parts ? Math.round((100 * frozen.deferred) / frozen.parts) : null
    },
    ihc: {
      casesWithIhc: ihcCases,
      totalStainOrders: ihcTotalOrders,
      avgPanelSize: ihcCases ? Number((ihcTotalOrders / ihcCases).toFixed(1)) : 0,
      topStains,
      widePanels: widePanels.sort((a, b) => b.count - a.count).slice(0, 12)
    }
  };
}

// ---------- Tab 4: Readiness & Personal Blind-Spot Radar ----------

export function computeReadinessBlindSpots(rows, aiLogEntries = []) {
  const scored = [];
  const bands = { ready: 0, review: 0, attention: 0, unreviewed: 0 };
  const byTemplate = new Map();
  const blindSpots = new Map();

  for (const row of rows || []) {
    const rawScore = row?.review_score ?? row?.caseState?.review?.score;
    const score = rawScore !== '' && rawScore != null && Number.isFinite(Number(rawScore)) ? Number(rawScore) : null;
    const rawBand = String(row?.review_band || row?.caseState?.review?.band || '').trim().toLowerCase();
    const tpl = String(row?.template || row?.caseState?.schemaId || 'unknown').trim() || 'unknown';

    if (score !== null) {
      scored.push({ accession: row.accession, score, band: rawBand, updated: row.review_at || row.updated || '', template: tpl });
      if (rawBand === 'ready' || score >= 85) bands.ready += 1;
      else if (rawBand === 'review' || score >= 65) bands.review += 1;
      else bands.attention += 1;

      const tRec = byTemplate.get(tpl) || { template: tpl, count: 0, sum: 0 };
      tRec.count += 1;
      tRec.sum += score;
      byTemplate.set(tpl, tRec);
    } else {
      bands.unreviewed += 1;
    }

    // Collect persisted review/check issues and clinical AI audit findings if present in saved caseState
    const items = Array.isArray(row?.caseState?.review?.items) ? row.caseState.review.items : [];
    for (const it of items) {
      const text = String(it?.summary || it?.message || it?.title || it || '').trim();
      if (!text) continue;
      const cat = String(it?.source || it?.category || 'check').trim();
      const key = `${tpl}::${cat}::${text.slice(0, 90).toLowerCase()}`;
      const rec = blindSpots.get(key) || { template: tpl, source: cat, label: text.slice(0, 120), count: 0, accessions: [] };
      rec.count += 1;
      if (rec.accessions.length < 5) rec.accessions.push(row.accession);
      blindSpots.set(key, rec);
    }
    const auditFindings = Array.isArray(row?.caseState?.audit?.findings) ? row.caseState.audit.findings : [];
    for (const af of auditFindings) {
      const text = String(af?.summary || af?.title || '').trim();
      if (!text) continue;
      const cat = String(af?.category || 'audit').trim();
      const key = `${tpl}::${cat}::${text.slice(0, 90).toLowerCase()}`;
      const rec = blindSpots.get(key) || { template: tpl, source: cat, label: text.slice(0, 120), count: 0, accessions: [] };
      rec.count += 1;
      if (rec.accessions.length < 5) rec.accessions.push(row.accession);
      blindSpots.set(key, rec);
    }
  }

  // Incorporate local AI telemetry events (src/aifeedback.js) for accepted/recurring audit & proofread findings
  for (const ev of aiLogEntries || []) {
    if (!ev || typeof ev !== 'object') continue;
    const task = String(ev.workflow || ev.task || ev.kind || '').trim();
    const tpl = String(ev.templateId || ev.template || '').trim() || 'general';
    const findings = Array.isArray(ev.findings) ? ev.findings : [];
    for (const f of findings) {
      const label = String(f?.summary || f?.title || f?.rule || f || '').trim();
      if (!label) continue;
      const key = `${tpl}::${task || 'ai'}::${label.slice(0, 90).toLowerCase()}`;
      const rec = blindSpots.get(key) || { template: tpl, source: task || 'ai', label: label.slice(0, 120), count: 0, accessions: [] };
      rec.count += 1;
      blindSpots.set(key, rec);
    }
    const acceptedCount = Number(ev.accepted) > 0
      ? Number(ev.accepted)
      : ((ev.action === 'accepted' || ev.action === 'applied') ? (Number(ev.count) || 1) : 0);
    if (!findings.length && acceptedCount > 0) {
      const tagSuffix = ev.tag ? `: ${ev.tag}` : '';
      const label = `${task || 'AI check'}${tagSuffix} edits accepted (${tpl})`;
      const key = `${tpl}::${task || 'ai'}::${String(ev.tag || 'accepted').toLowerCase()}`;
      const rec = blindSpots.get(key) || { template: tpl, source: task || 'ai', label, count: 0, accessions: [] };
      rec.count += acceptedCount;
      blindSpots.set(key, rec);
    }
  }

  scored.sort((a, b) => String(a.updated).localeCompare(String(b.updated)));
  const scoresOnly = scored.map((s) => s.score).sort((a, b) => a - b);
  const meanScore = scoresOnly.length ? Math.round(scoresOnly.reduce((a, b) => a + b, 0) / scoresOnly.length) : null;
  const medianScore = scoresOnly.length ? scoresOnly[Math.floor(scoresOnly.length / 2)] : null;

  const templateStats = [...byTemplate.values()]
    .map((t) => ({ template: t.template, count: t.count, meanScore: Math.round(t.sum / t.count) }))
    .sort((a, b) => a.meanScore - b.meanScore || b.count - a.count);

  const topBlindSpots = [...blindSpots.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, 20);

  return {
    totalCases: (rows || []).length,
    scoredCount: scored.length,
    meanScore,
    medianScore,
    bands,
    recentTrend: scored.slice(-24),
    templateStats,
    topBlindSpots
  };
}

// ---------- Local Cohort Cache (fast repeat opens < 100ms, never leaves browser) ----------

/**
 * Strip clinical/imaging/macro/blockKey free text and report edits before caching cohort rows in
 * localStorage: keeps only structured part values and review/audit summaries needed by Tabs 2-4,
 * preventing clinical notes from persisting in localStorage and shrinking cache size ~15x so it
 * never exhausts the 5 MB origin quota shared with signout.config.v1.
 */
export function slimCohortRowsForCache(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => {
    if (!r || typeof r !== 'object') return null;
    const cs = r.caseState;
    let slimCase = null;
    if (cs && typeof cs === 'object') {
      const parts = Array.isArray(cs.parts)
        ? cs.parts.map((p) => ({
          label: p?.label || 'A',
          templateId: p?.templateId || cs.schemaId || '',
          values: p?.values && typeof p.values === 'object' ? p.values : {}
        }))
        : undefined;
      slimCase = {
        schemaId: cs.schemaId || '',
        ...(parts ? { parts } : {}),
        ...(cs.review ? { review: { score: cs.review.score, band: cs.review.band, items: cs.review.items } } : {}),
        ...(cs.audit ? { audit: { verdict: cs.audit.verdict, summary: cs.audit.summary, findings: cs.audit.findings } } : {})
      };
    }
    return {
      rowNumber: r.rowNumber,
      accession: r.accession || '',
      updated: r.updated || '',
      status: r.status || '',
      template: r.template || '',
      parts: r.parts || '',
      review_score: r.review_score ?? '',
      review_band: r.review_band ?? '',
      review_at: r.review_at ?? '',
      caseState: slimCase
    };
  }).filter(Boolean);
}

export function loadCohortCache() {
  try {
    const raw = localStorage.getItem(COHORT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.rows)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveCohortCache(rows) {
  const slimRows = slimCohortRowsForCache(rows);
  const payload = { version: 1, cachedAt: new Date().toISOString(), rows: slimRows };
  try { localStorage.setItem(COHORT_CACHE_KEY, JSON.stringify(payload)); } catch { /* quota exceeded: skip cache */ }
  return { version: 1, cachedAt: payload.cachedAt, rows: Array.isArray(rows) ? rows : [] };
}

