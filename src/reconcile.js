// Multi-part case reconciliation (Phase 1: deterministic lymph node aggregation & sync).
//
// Pure functions: collects structured `contribution()` records from satellite parts (e.g.
// `lymph_node`) and compares them against the primary cancer synoptic part(s) in the same case.
// Produces non-destructive reconciliation items with reversible field patches so the pathologist
// can sync satellite totals/stations into the primary synoptic in one click, and formats a
// concise summary for the Neon HIGH Staging audit prompt.

import { parseStations, side as lungSide } from './staging/lung.js';

const intOrNull = (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = parseInt(String(v).trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const numOrNull = (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = parseFloat(String(v).trim());
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const listLabels = (labels) => {
  const uniq = [...new Set(labels.filter(Boolean))];
  if (!uniq.length) return '';
  if (uniq.length === 1) return `(${uniq[0]})`;
  const codes = uniq.map((l) => (l.length === 1 ? l.charCodeAt(0) : -1));
  const contiguous = codes.length >= 3 && codes.every((c, i) => c >= 65 && (i === 0 || c === codes[i - 1] + 1));
  if (contiguous) return `(${uniq[0]}\u2013${uniq[uniq.length - 1]})`;
  return uniq.map((l) => `(${l})`).join(', ');
};

const isCancerSynoptic = (schema, gen) => {
  if (!schema || !gen) return false;
  const kind = String(schema.kind || '').toLowerCase();
  return kind.includes('cancer') && typeof gen.synoptic === 'function';
};

// Extract an IASLC lung station code or named station from a lymph node part's site string.
const LUNG_NUM_RE = /(?:station\s*)?(?:level\s*)?\b(1[0-4]|[1-9])\s*([RL])?\b/i;
const LUNG_NAMED_RE = /\b(supraclavicular|scalene|subcarinal|hilar|interlobar|lobar|segmental|subsegmental|intrapulmonary|paratracheal|prevascular|retrotracheal|para-?aortic|aorto-?pulmonary|subaortic|paraoesophageal|pulmonary ligament)\b(?:\s+([RL]|right|left)\b)?/i;
const LUNG_ALIAS_RULES = [
  [/\ba-?p\s*window\b/i, '5'],
  [/\bparabronchial\b/i, '10'],
  [/\bparaesophageal\b/i, '8'],
  [/\bsubcarina\b/i, '7'],
  [/\bpre-vascular\b/i, '3']
];

export function extractLungStation(site) {
  const s = String(site || '').trim();
  if (!s) return '';
  const mNum = LUNG_NUM_RE.exec(s);
  if (mNum) {
    let sd = (mNum[2] || '').toUpperCase();
    if (!sd) {
      if (/\bright\b/i.test(s)) sd = 'R';
      else if (/\bleft\b/i.test(s)) sd = 'L';
    }
    return `${mNum[1]}${sd}`;
  }
  const mNamed = LUNG_NAMED_RE.exec(s);
  if (mNamed) {
    const name = mNamed[1].toLowerCase();
    const rawSd = (mNamed[2] || '').toLowerCase();
    const sd = rawSd === 'r' || rawSd === 'right' ? 'R' : rawSd === 'l' || rawSd === 'left' ? 'L' : '';
    return sd ? `${name} ${sd}` : name;
  }
  for (const [re, num] of LUNG_ALIAS_RULES) {
    if (re.test(s)) {
      const sd = /\bright\b/i.test(s) ? 'R' : /\bleft\b/i.test(s) ? 'L' : '';
      return num === '10' && sd ? `10${sd}` : num;
    }
  }
  return '';
}

function summarizeNodes(contribs) {
  let examined = 0;
  let positive = 0;
  let macro = 0;
  let micro = 0;
  let itc = 0;
  let sentinelExamined = 0;
  let hasSentinel = false;
  let hasNonSentinel = false;
  let enePresent = false;
  let maxDepositMm = null;
  let maxDepositSite = '';

  for (const c of contribs) {
    const ex = c.examined || 0;
    const pos = c.positive || 0;
    examined += ex;
    positive += pos;
    macro += c.macro || 0;
    micro += c.micro || 0;
    itc += c.itc || 0;
    if (c.sentinel) {
      hasSentinel = true;
      sentinelExamined += ex;
    } else {
      hasNonSentinel = true;
    }
    if (c.ene === 'Present') enePresent = true;
    if (c.depositMm !== null && c.depositMm !== undefined && (maxDepositMm === null || c.depositMm > maxDepositMm)) {
      maxDepositMm = c.depositMm;
      maxDepositSite = c.site || `Part ${c.partLabel}`;
    }
  }
  return { examined, positive, macro, micro, itc, sentinelExamined, hasSentinel, hasNonSentinel, enePresent, maxDepositMm, maxDepositSite };
}

function reconcileLung(primary, primaryIndex, schema, contribs) {
  const v = primary.values || {};
  const spSide = lungSide(v);
  const existing = parseStations(v.nodeStations || '', spSide);
  const satEntries = [];
  const unmapped = [];

  for (const c of contribs) {
    const st = extractLungStation(c.site);
    if (!st) {
      unmapped.push(c);
      continue;
    }
    satEntries.push({
      station: st,
      key: st.toLowerCase().replace(/\s+/g, ''),
      involved: c.positive || 0,
      examined: c.examined || 0,
      ene: c.ene === 'Present',
      partLabel: c.partLabel
    });
  }

  // Group satellite entries by normalized station key (in case two parts share a station).
  const satMap = new Map();
  for (const e of satEntries) {
    const prev = satMap.get(e.key);
    if (prev) {
      prev.involved += e.involved;
      prev.examined += e.examined;
      prev.ene = prev.ene || e.ene;
      prev.partLabels.push(e.partLabel);
    } else {
      satMap.set(e.key, { ...e, partLabels: [e.partLabel] });
    }
  }

  // Build existing station lookup from Part A's nodeStations.
  const existMap = new Map();
  for (const r of existing.rows) {
    const key = String(r.label || '').toLowerCase().replace(/\s+/g, '');
    existMap.set(key, r);
  }

  const missingOrDiff = [];
  for (const [key, sat] of satMap) {
    const cur = existMap.get(key);
    if (!cur || cur.examined < sat.examined || cur.involved < sat.involved) {
      missingOrDiff.push(sat);
    }
  }

  const agg = summarizeNodes(contribs);
  const fields = {};

  if (missingOrDiff.length) {
    // Preserve any non-satellite stations already typed in Part A, and append/update satellite stations.
    const mergedTokens = [];
    for (const r of existing.rows) {
      const key = String(r.label || '').toLowerCase().replace(/\s+/g, '');
      if (satMap.has(key)) continue;
      mergedTokens.push(`${r.label}: ${r.involved}/${r.examined}`);
    }
    for (const sat of satMap.values()) {
      mergedTokens.push(`${sat.station}: ${sat.involved}/${sat.examined}${sat.ene ? ' (ENE)' : ''}`);
    }
    fields.nodeStations = mergedTokens.join('; ');
  }

  if (agg.enePresent && v.nodeEne !== 'Present') fields.nodeEne = 'Present';
  const curDep = numOrNull(v.nodeDepositMm);
  if (agg.maxDepositMm !== null && (curDep === null || agg.maxDepositMm > curDep)) {
    fields.nodeDepositMm = String(agg.maxDepositMm);
  }

  const needsSync = Object.keys(fields).length > 0;
  const previewText = fields.nodeStations ?? (v.nodeStations || '');
  const preview = parseStations(previewText, spSide);
  const n2Pos = preview.rows.filter((r) => r.zone === 'N2' && r.involved > 0);
  const n3Pos = preview.rows.filter((r) => r.zone === 'N3' && r.involved > 0);
  const n1Pos = preview.rows.filter((r) => r.zone === 'N1' && r.involved > 0);
  const pNPreview = !preview.rows.length ? ''
    : n3Pos.length ? 'pN3'
      : n2Pos.length > 1 ? 'pN2b'
        : n2Pos.length === 1 ? 'pN2a'
          : n1Pos.length ? 'pN1'
            : 'pN0';

  const satLabels = contribs.map((c) => c.partLabel);
  const unmappedNote = unmapped.length
    ? ` (${unmapped.map((u) => `Part ${u.partLabel}: "${u.site || 'unnamed'}" — add station number to auto-map`).join('; ')})`
    : '';

  const summary = needsSync
    ? `${listLabels(satLabels)} (${agg.positive}/${agg.examined} nodes${pNPreview ? ` → ${pNPreview}` : ''}) not yet reflected in Part ${primary.label}`
    : `${listLabels(satLabels)} (${agg.positive}/${agg.examined} nodes${pNPreview ? `, ${pNPreview}` : ''}) synced with Part ${primary.label}`;

  const detail = fields.nodeStations
    ? `Sets Part ${primary.label} stations to: ${fields.nodeStations}${unmappedNote}`
    : (unmappedNote ? `All mapped stations match.${unmappedNote}` : 'All mapped nodal stations are reflected in the primary synoptic.');

  return {
    id: `nodes:${primaryIndex}`,
    kind: 'nodes',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary,
    detail,
    patch: needsSync ? { partIndex: primaryIndex, fields } : null,
    totals: { examined: agg.examined, positive: agg.positive, pNPreview }
  };
}

function reconcileBreast(primary, primaryIndex, schema, contribs) {
  const v = primary.values || {};
  const agg = summarizeNodes(contribs);
  const curEx = intOrNull(v.nodesExamined) || 0;
  const curSln = intOrNull(v.nodesSentinel) || 0;
  const curMacro = intOrNull(v.nodesMacro) || 0;
  const curMicro = intOrNull(v.nodesMicro) || 0;
  const curItc = intOrNull(v.nodesItc) || 0;
  const curNone = !v.nodeSampling || v.nodeSampling === 'No nodes submitted';

  const targetSampling = agg.hasSentinel && agg.hasNonSentinel
    ? 'Sentinel node biopsy and axillary dissection'
    : agg.hasSentinel
      ? 'Sentinel node biopsy only'
      : 'Axillary dissection';

  const fields = {};
  const needsCounts = curNone || curEx < agg.examined || curMacro < agg.macro || curMicro < agg.micro || curItc < agg.itc || (agg.sentinelExamined > 0 && curSln < agg.sentinelExamined);

  if (needsCounts) {
    fields.nodeSampling = targetSampling;
    fields.nodesExamined = String(agg.examined);
    if (agg.sentinelExamined > 0) fields.nodesSentinel = String(agg.sentinelExamined);
    fields.nodesMacro = String(agg.macro);
    fields.nodesMicro = String(agg.micro);
    fields.nodesItc = String(agg.itc);
  }
  if (agg.enePresent && v.ene !== 'Present') fields.ene = 'Present';
  const curMm = numOrNull(v.largestNodeMm);
  if (agg.maxDepositMm !== null && (curMm === null || agg.maxDepositMm > curMm)) {
    fields.largestNodeMm = String(agg.maxDepositMm);
    if (agg.maxDepositSite && !v.largestNodeSite) fields.largestNodeSite = agg.maxDepositSite;
  }

  const needsSync = Object.keys(fields).length > 0;
  const satLabels = contribs.map((c) => c.partLabel);
  const breakdown = [
    agg.macro ? `${agg.macro} macro` : '',
    agg.micro ? `${agg.micro} micro` : '',
    agg.itc ? `${agg.itc} ITC` : ''
  ].filter(Boolean).join(', ');

  return {
    id: `nodes:${primaryIndex}`,
    kind: 'nodes',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (${agg.positive}/${agg.examined} nodes${breakdown ? `: ${breakdown}` : ''}) not yet reflected in Part ${primary.label}`
      : `${listLabels(satLabels)} (${agg.positive}/${agg.examined} nodes) reflected in Part ${primary.label}`,
    detail: needsSync
      ? `Sets Part ${primary.label} to ${targetSampling}, ${agg.examined} examined (${agg.macro} macro, ${agg.micro} micro, ${agg.itc} ITC)${agg.enePresent ? ', ENE present' : ''}.`
      : 'Part A regional lymph node counts include the separate node part(s).',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null,
    totals: { examined: agg.examined, positive: agg.positive, macro: agg.macro, micro: agg.micro, itc: agg.itc }
  };
}

function reconcileColon(primary, primaryIndex, schema, contribs) {
  const v = primary.values || {};
  const agg = summarizeNodes(contribs);
  const apicalContribs = contribs.filter((c) => /\bapical\b/i.test(c.site || ''));
  const apical = summarizeNodes(apicalContribs);

  const curEx = intOrNull(v.nodesExamined);
  const curPos = intOrNull(v.nodesPositive);
  const curApEx = intOrNull(v.apicalExamined);
  const curApPos = intOrNull(v.apicalPositive);

  const fields = {};
  if (curEx === null || curEx === 0) {
    fields.nodesExamined = String(agg.examined);
    fields.nodesPositive = String(agg.positive);
    if (apical.examined > 0) {
      fields.apicalExamined = String(apical.examined);
      fields.apicalPositive = String(apical.positive);
    }
  } else {
    // Primary resection already has mesenteric nodes; check if apical satellite nodes are missing or total is too low.
    if (apical.examined > 0 && (curApEx === null || curApEx < apical.examined || (curApPos || 0) < apical.positive)) {
      const addEx = apical.examined - (curApEx || 0);
      const addPos = apical.positive - (curApPos || 0);
      fields.nodesExamined = String(curEx + Math.max(0, addEx));
      fields.nodesPositive = String((curPos || 0) + Math.max(0, addPos));
      fields.apicalExamined = String(apical.examined);
      fields.apicalPositive = String(apical.positive);
    } else if (curEx < agg.examined || (curPos || 0) < agg.positive) {
      fields.nodesExamined = String(agg.examined);
      fields.nodesPositive = String(agg.positive);
    }
  }
  if (agg.enePresent && v.ene !== 'Present') fields.ene = 'Present';

  const needsSync = Object.keys(fields).length > 0;
  const satLabels = contribs.map((c) => c.partLabel);
  return {
    id: `nodes:${primaryIndex}`,
    kind: 'nodes',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (${agg.positive}/${agg.examined} nodes${apical.examined ? `, incl. apical ${apical.positive}/${apical.examined}` : ''}) not yet reflected in Part ${primary.label}`
      : `${listLabels(satLabels)} (${agg.positive}/${agg.examined} nodes) consistent with Part ${primary.label}`,
    detail: needsSync
      ? `Updates Part ${primary.label} to ${fields.nodesPositive ?? (curPos || 0)}/${fields.nodesExamined ?? curEx} total nodes${fields.apicalExamined ? ` (apical ${fields.apicalPositive}/${fields.apicalExamined})` : ''}.`
      : 'Primary resection node totals already include the separate node part(s).',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null,
    totals: { examined: agg.examined, positive: agg.positive }
  };
}

function detectLaterality(contribs) {
  let right = false;
  let left = false;
  for (const c of contribs) {
    if ((c.positive || 0) + (c.itc || 0) <= 0) continue;
    if (/\bbilateral\b/i.test(c.site || '')) { right = true; left = true; }
    else if (/\bright\b/i.test(c.site || '')) right = true;
    else if (/\bleft\b/i.test(c.site || '')) left = true;
  }
  if (right && left) return 'Bilateral';
  if (right) return 'Right';
  if (left) return 'Left';
  return '';
}

function reconcileEndometrial(primary, primaryIndex, schema, contribs) {
  const v = primary.values || {};
  const paContribs = contribs.filter((c) => /\b(para-?aortic|aortic)\b/i.test(c.site || ''));
  const pelvicContribs = contribs.filter((c) => !/\b(para-?aortic|aortic)\b/i.test(c.site || ''));
  const pelvic = summarizeNodes(pelvicContribs);
  const pa = summarizeNodes(paContribs);
  const agg = summarizeNodes(contribs);

  const fields = {};
  if (pelvic.examined > 0) {
    if ((intOrNull(v.pelvicExamined) || 0) < pelvic.examined || (intOrNull(v.pelvicMacro) || 0) < pelvic.macro || (intOrNull(v.pelvicMicro) || 0) < pelvic.micro || (intOrNull(v.pelvicItc) || 0) < pelvic.itc) {
      fields.pelvicExamined = String(pelvic.examined);
      fields.pelvicMacro = String(pelvic.macro);
      fields.pelvicMicro = String(pelvic.micro);
      fields.pelvicItc = String(pelvic.itc);
    }
    if (pelvic.hasSentinel && !v.pelvicSentinel) fields.pelvicSentinel = true;
    if (pelvic.enePresent && v.pelvicEne !== 'Present') fields.pelvicEne = 'Present';
    const lat = detectLaterality(pelvicContribs);
    if (lat && (!v.pelvicLaterality || v.pelvicLaterality === 'Not applicable')) fields.pelvicLaterality = lat;
  }
  if (pa.examined > 0) {
    if ((intOrNull(v.paExamined) || 0) < pa.examined || (intOrNull(v.paMacro) || 0) < pa.macro || (intOrNull(v.paMicro) || 0) < pa.micro || (intOrNull(v.paItc) || 0) < pa.itc) {
      fields.paExamined = String(pa.examined);
      fields.paMacro = String(pa.macro);
      fields.paMicro = String(pa.micro);
      fields.paItc = String(pa.itc);
    }
    if (pa.hasSentinel && !v.paSentinel) fields.paSentinel = true;
    if (pa.enePresent && v.paEne !== 'Present') fields.paEne = 'Present';
    const lat = detectLaterality(paContribs);
    if (lat && (!v.paLaterality || v.paLaterality === 'Not applicable')) fields.paLaterality = lat;
  }

  const needsSync = Object.keys(fields).length > 0;
  const satLabels = contribs.map((c) => c.partLabel);
  const partsDesc = [
    pelvic.examined ? `pelvic ${pelvic.positive}/${pelvic.examined}` : '',
    pa.examined ? `para-aortic ${pa.positive}/${pa.examined}` : ''
  ].filter(Boolean).join(', ');

  return {
    id: `nodes:${primaryIndex}`,
    kind: 'nodes',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (${partsDesc}) not yet reflected in Part ${primary.label}`
      : `${listLabels(satLabels)} (${partsDesc}) reflected in Part ${primary.label}`,
    detail: needsSync
      ? `Updates Part ${primary.label} pelvic/para-aortic lymph node counts (${partsDesc}).`
      : 'Pelvic and para-aortic lymph node counts already reflect the separate node part(s).',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null,
    totals: { examined: agg.examined, positive: agg.positive }
  };
}

function oralNodeLaterality(primarySide, contribs) {
  let right = false;
  let left = false;
  for (const c of contribs) {
    if ((c.positive || 0) <= 0) continue;
    const s = c.site || '';
    if (/\bbilateral\b/i.test(s)) { right = true; left = true; }
    else if (/\b(right|rt\.?)\b/i.test(s)) right = true;
    else if (/\b(left|lt\.?)\b/i.test(s)) left = true;
  }
  if (right && left) return 'Bilateral';
  if (!right && !left) return '';
  const p = String(primarySide || '').toLowerCase();
  if (p === 'right') return left ? 'Contralateral' : 'Ipsilateral (including midline)';
  if (p === 'left') return right ? 'Contralateral' : 'Ipsilateral (including midline)';
  return 'Ipsilateral (including midline)';
}

const HEAD_NECK_NODE_TEMPLATES = new Set([
  'oral_carcinoma',
  'larynx_carcinoma',
  'hypopharynx_oropharynx_carcinoma',
  'nasopharyngeal_carcinoma',
  'sinonasal_carcinoma',
  'skin_scc'
]);

function pickEneOption(schema, hasMajorEne) {
  const f = (schema.fields || []).find((x) => x.id === 'ene');
  const opts = f?.options || [];
  if (!opts.length) return '';
  if (hasMajorEne) {
    return opts.find((o) => /^Present.*major/i.test(o)) || opts.find((o) => /^Present$/i.test(o)) || opts.find((o) => /^Present/i.test(o)) || '';
  }
  return opts.find((o) => /^Present.*minor/i.test(o)) || opts.find((o) => /^Present$/i.test(o)) || opts.find((o) => /^Present/i.test(o)) || '';
}

function reconcileHeadNeck(primary, primaryIndex, schema, contribs) {
  const v = primary.values || {};
  const fieldIds = new Set((schema.fields || []).map((f) => f.id));
  const agg = summarizeNodes(contribs);
  const curEx = intOrNull(v.nodesExamined) || 0;
  const curPos = intOrNull(v.nodesInvolved) || 0;

  const fields = {};
  if (curEx < agg.examined || curPos < agg.positive) {
    fields.nodesExamined = String(agg.examined);
    fields.nodesInvolved = String(agg.positive);
  }

  const lat = oralNodeLaterality(v.laterality, contribs);
  if (fieldIds.has('nodeLaterality') && lat && v.nodeLaterality !== lat) fields.nodeLaterality = lat;

  const hasMajorEne = contribs.some((c) => c.ene === 'Present' && /more than 2 mm/i.test(c.eneExtent || ''));
  if (fieldIds.has('ene') && agg.enePresent && !/^Present/i.test(v.ene || '')) {
    const eneOpt = pickEneOption(schema, hasMajorEne);
    if (eneOpt) fields.ene = eneOpt;
  }

  const depField = fieldIds.has('largestDepositMm') ? 'largestDepositMm' : fieldIds.has('largestNodeMm') ? 'largestNodeMm' : '';
  const curMm = depField ? numOrNull(v[depField]) : null;
  if (depField && agg.maxDepositMm !== null && (curMm === null || agg.maxDepositMm > curMm)) {
    fields[depField] = String(agg.maxDepositMm);
    if (fieldIds.has('largestDepositSite') && agg.maxDepositSite && !String(v.largestDepositSite || '').trim()) {
      fields.largestDepositSite = agg.maxDepositSite;
    }
  }

  if (fieldIds.has('nodeLevels')) {
    const levelSummary = contribs.map((c) => `(${c.partLabel}) ${c.site || 'Neck nodes'}: ${c.positive}/${c.examined}`).join('; ');
    if (levelSummary && !String(v.nodeLevels || '').includes(`(${contribs[0].partLabel})`)) {
      fields.nodeLevels = levelSummary;
    }
  }

  const needsSync = Object.keys(fields).length > 0;
  const satLabels = contribs.map((c) => c.partLabel);
  const effEne = agg.enePresent || /^Present/i.test(v.ene || '');
  const effLat = lat || v.nodeLaterality || '';
  const effMm = Math.max(curMm || 0, agg.maxDepositMm || 0);
  const pNPreview = agg.positive === 0 ? 'pN0'
    : effEne ? (agg.positive === 1 && effMm <= 30 && !/contralateral|bilateral/i.test(effLat) ? 'pN2a' : 'pN3b')
      : effMm > 60 ? 'pN3a'
        : /contralateral|bilateral/i.test(effLat) ? 'pN2c'
          : agg.positive > 1 ? 'pN2b'
            : effMm > 30 ? 'pN2a'
              : 'pN1';

  return {
    id: `nodes:${primaryIndex}`,
    kind: 'nodes',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (${agg.positive}/${agg.examined} neck nodes \u2192 ${pNPreview}) not yet reflected in (${primary.label})`
      : `${listLabels(satLabels)} (${agg.positive}/${agg.examined} neck nodes, ${pNPreview}) synced with (${primary.label})`,
    detail: needsSync
      ? `Updates (${primary.label}) to ${agg.positive}/${agg.examined} nodes${lat ? `, ${lat.toLowerCase()}` : ''}${fields.ene ? ', ENE present' : ''}.`
      : 'Primary head and neck nodal fields already reflect the separate neck dissection part(s).',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null,
    totals: { examined: agg.examined, positive: agg.positive, pNPreview }
  };
}

const GASTRIC_M1_STATION_RE = /(?:\bstation\s*(?:13|14|15|16[ab]?|16)\b|\b(?:para-?aortic|retropancreatic|mesenteric root|middle colic|supraclavicular|virchow)\b)/i;

function isGastricNonRegional(site) {
  return GASTRIC_M1_STATION_RE.test(String(site || ''));
}

function reconcileGastric(primary, primaryIndex, schema, contribs) {
  const v = primary.values || {};
  const regional = contribs.filter((c) => !isGastricNonRegional(c.site));
  const nonRegional = contribs.filter((c) => isGastricNonRegional(c.site));
  const nonRegPos = nonRegional.filter((c) => (c.positive || 0) > 0);

  const reg = summarizeNodes(regional);
  const curEx = intOrNull(v.nodesExamined) || 0;
  const curPos = intOrNull(v.nodesInvolved) || 0;

  const fields = {};
  if (regional.length && (curEx < reg.examined || curPos < reg.positive)) {
    fields.nodesExamined = String(reg.examined);
    fields.nodesInvolved = String(reg.positive);
  }
  if (reg.enePresent && v.ene !== 'Present') fields.ene = 'Present';

  const curDep = numOrNull(v.largestDepositMm);
  if (reg.maxDepositMm !== null && (curDep === null || reg.maxDepositMm > curDep)) {
    fields.largestDepositMm = String(reg.maxDepositMm);
    const best = regional.find((c) => c.depositMm === reg.maxDepositMm);
    if (best && !String(v.largestNodeSite || '').trim()) {
      fields.largestNodeSite = `${best.site || 'Lymph node'} (${best.partLabel})`;
    }
  }

  if (nonRegPos.length) {
    const mergedMets = mergeMulti(v.distantMets, ['Non-regional lymph node(s)']);
    if (mergedMets) {
      fields.distantMets = mergedMets;
      const desc = nonRegPos.map((c) => `${c.site || 'Non-regional node'} (${c.partLabel})`).join(', ');
      if (!String(v.distantDetail || '').trim()) fields.distantDetail = desc;
    }
  }

  const needsSync = Object.keys(fields).length > 0;
  const satLabels = contribs.map((c) => c.partLabel);
  const effPos = Math.max(curPos, reg.positive);
  const pNPreview = !regional.length ? ''
    : effPos === 0 ? 'pN0'
      : effPos <= 2 ? 'pN1'
        : effPos <= 6 ? 'pN2'
          : effPos <= 15 ? 'pN3a'
            : 'pN3b';
  const stageTag = [pNPreview, nonRegPos.length ? 'pM1' : ''].filter(Boolean).join(' ');
  const partsDesc = [
    regional.length ? `${reg.positive}/${reg.examined} regional` : '',
    nonRegPos.length ? `${nonRegPos.reduce((s, c) => s + (c.positive || 0), 0)} non-regional (pM1)` : ''
  ].filter(Boolean).join(', ');

  return {
    id: `nodes:${primaryIndex}`,
    kind: 'nodes',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (${partsDesc}${stageTag ? ` \u2192 ${stageTag}` : ''}) not yet reflected in (${primary.label})`
      : `${listLabels(satLabels)} (${partsDesc}${stageTag ? `, ${stageTag}` : ''}) synced with (${primary.label})`,
    detail: needsSync
      ? `Updates (${primary.label})${fields.nodesExamined ? ` regional nodes to ${fields.nodesInvolved}/${fields.nodesExamined}` : ''}${fields.distantMets ? `${fields.nodesExamined ? ' and' : ''} distant metastasis to Non-regional lymph node(s)` : ''}.`
      : 'Primary gastric carcinoma regional and non-regional nodal fields already reflect the separate node part(s).',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null,
    totals: { examined: reg.examined, positive: reg.positive, pNPreview, pM1: nonRegPos.length > 0 }
  };
}

const THYROID_CENTRAL_RE = /\b(central|level\s*(?:vi|vii|6|7)\b|pretracheal|paratracheal|prelaryngeal|delphian|perithyroid|mediastin)/i;

function reconcileThyroid(primary, primaryIndex, schema, contribs) {
  const v = primary.values || {};
  const centralList = contribs.filter((c) => THYROID_CENTRAL_RE.test(c.site || ''));
  const lateralList = contribs.filter((c) => !THYROID_CENTRAL_RE.test(c.site || ''));
  const cen = summarizeNodes(centralList);
  const lat = summarizeNodes(lateralList);
  const agg = summarizeNodes(contribs);

  const fields = {};
  if (centralList.length && ((intOrNull(v.centralExamined) || 0) < cen.examined || (intOrNull(v.centralInvolved) || 0) < cen.positive)) {
    fields.centralExamined = String(cen.examined);
    fields.centralInvolved = String(cen.positive);
    const sites = centralList.map((c) => `${c.site || 'Central compartment'} (${c.partLabel})`).join(', ');
    if (sites && !String(v.centralSites || '').includes(`(${centralList[0].partLabel})`)) fields.centralSites = sites;
  }
  if (lateralList.length && ((intOrNull(v.lateralExamined) || 0) < lat.examined || (intOrNull(v.lateralInvolved) || 0) < lat.positive)) {
    fields.lateralExamined = String(lat.examined);
    fields.lateralInvolved = String(lat.positive);
    const sites = lateralList.map((c) => `${c.site || 'Lateral neck'} (${c.partLabel})`).join(', ');
    if (sites && !String(v.lateralSites || '').includes(`(${lateralList[0].partLabel})`)) fields.lateralSites = sites;
  }
  if (agg.enePresent && v.ene !== 'Present') fields.ene = 'Present';
  const curDep = numOrNull(v.largestDepositMm);
  if (agg.maxDepositMm !== null && (curDep === null || agg.maxDepositMm > curDep)) {
    fields.largestDepositMm = String(agg.maxDepositMm);
    const best = contribs.find((c) => c.depositMm === agg.maxDepositMm);
    if (best && !String(v.largestDepositSite || '').trim()) fields.largestDepositSite = `${best.site || 'Lymph node'} (${best.partLabel})`;
  }

  const needsSync = Object.keys(fields).length > 0;
  const satLabels = contribs.map((c) => c.partLabel);
  const pNPreview = lat.positive > 0 ? 'pN1b' : cen.positive > 0 ? 'pN1a' : 'pN0';
  const desc = [
    centralList.length ? `central ${cen.positive}/${cen.examined}` : '',
    lateralList.length ? `lateral ${lat.positive}/${lat.examined}` : ''
  ].filter(Boolean).join(', ');
  return {
    id: `nodes:${primaryIndex}`,
    kind: 'nodes',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (${desc} \u2192 ${pNPreview}) not yet reflected in (${primary.label})`
      : `${listLabels(satLabels)} (${desc}, ${pNPreview}) synced with (${primary.label})`,
    detail: needsSync
      ? `Updates (${primary.label}) thyroid nodal compartments (${desc}).`
      : 'Central and lateral thyroid nodal compartments already reflect the separate node part(s).',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null,
    totals: { examined: agg.examined, positive: agg.positive, pNPreview }
  };
}

function reconcileCervical(primary, primaryIndex, schema, contribs) {
  const v = primary.values || {};
  const paContribs = contribs.filter((c) => /\b(para-?aortic|aortic)\b/i.test(c.site || ''));
  const pelvicContribs = contribs.filter((c) => !/\b(para-?aortic|aortic)\b/i.test(c.site || ''));
  const pelvic = summarizeNodes(pelvicContribs);
  const pa = summarizeNodes(paContribs);
  const agg = summarizeNodes(contribs);

  const fields = {};
  if (pelvic.examined > 0) {
    if ((intOrNull(v.pelvicExamined) || 0) < pelvic.examined || (intOrNull(v.pelvicMacro) || 0) < pelvic.macro || (intOrNull(v.pelvicMicro) || 0) < pelvic.micro || (intOrNull(v.pelvicItc) || 0) < pelvic.itc) {
      fields.pelvicExamined = String(pelvic.examined);
      fields.pelvicMacro = String(pelvic.macro);
      fields.pelvicMicro = String(pelvic.micro);
      fields.pelvicItc = String(pelvic.itc);
      if (pelvic.sentinelExamined > 0) fields.pelvicSentinel = String(pelvic.sentinelExamined);
    }
    const sites = pelvicContribs.map((c) => `${c.site || 'Pelvic'} (${c.partLabel})`).join(', ');
    if (sites && !String(v.pelvicSites || '').includes(`(${pelvicContribs[0].partLabel})`) && !String(v.pelvicSites || '').trim()) fields.pelvicSites = sites;
    if (pelvic.enePresent && v.pelvicEne !== 'Present') fields.pelvicEne = 'Present';
    const curDep = numOrNull(v.pelvicDepositMm);
    if (pelvic.maxDepositMm !== null && (curDep === null || pelvic.maxDepositMm > curDep)) fields.pelvicDepositMm = String(pelvic.maxDepositMm);
  }
  if (pa.examined > 0) {
    if ((intOrNull(v.paExamined) || 0) < pa.examined || (intOrNull(v.paMacro) || 0) < pa.macro || (intOrNull(v.paMicro) || 0) < pa.micro || (intOrNull(v.paItc) || 0) < pa.itc) {
      fields.paExamined = String(pa.examined);
      fields.paMacro = String(pa.macro);
      fields.paMicro = String(pa.micro);
      fields.paItc = String(pa.itc);
      if (pa.sentinelExamined > 0) fields.paSentinel = String(pa.sentinelExamined);
    }
    const sites = paContribs.map((c) => `${c.site || 'Para-aortic'} (${c.partLabel})`).join(', ');
    if (sites && !String(v.paSites || '').includes(`(${paContribs[0].partLabel})`) && !String(v.paSites || '').trim()) fields.paSites = sites;
    if (pa.enePresent && v.paEne !== 'Present') fields.paEne = 'Present';
    const curDep = numOrNull(v.paDepositMm);
    if (pa.maxDepositMm !== null && (curDep === null || pa.maxDepositMm > curDep)) fields.paDepositMm = String(pa.maxDepositMm);
  }

  const needsSync = Object.keys(fields).length > 0;
  const satLabels = contribs.map((c) => c.partLabel);
  const figoHint = pa.positive > 0 ? 'FIGO IIIC2' : pelvic.positive > 0 ? 'FIGO IIIC1' : 'pN0';
  const partsDesc = [
    pelvic.examined ? `pelvic ${pelvic.positive}/${pelvic.examined}` : '',
    pa.examined ? `para-aortic ${pa.positive}/${pa.examined}` : ''
  ].filter(Boolean).join(', ');
  return {
    id: `nodes:${primaryIndex}`,
    kind: 'nodes',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (${partsDesc} \u2192 ${figoHint}) not yet reflected in (${primary.label})`
      : `${listLabels(satLabels)} (${partsDesc}, ${figoHint}) synced with (${primary.label})`,
    detail: needsSync
      ? `Updates (${primary.label}) pelvic/para-aortic lymph node counts (${partsDesc}).`
      : 'Cervical pelvic and para-aortic lymph node counts already reflect the separate node part(s).',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null,
    totals: { examined: agg.examined, positive: agg.positive, figoHint }
  };
}

function reconcileOvaryNodes(primary, primaryIndex, schema, contribs) {
  const v = primary.values || {};
  let examined = 0;
  let macro10 = 0;
  let micro10 = 0;
  let itc = 0;
  let enePresent = false;
  let maxDepositMm = null;
  let maxDepositSite = '';

  for (const c of contribs) {
    examined += c.examined || 0;
    itc += c.itc || 0;
    if ((c.positive || 0) > 0) {
      if (c.depositMm !== null && c.depositMm > 10) macro10 += c.positive;
      else micro10 += c.positive;
    }
    if (c.ene === 'Present') enePresent = true;
    if (c.depositMm !== null && c.depositMm !== undefined && (maxDepositMm === null || c.depositMm > maxDepositMm)) {
      maxDepositMm = c.depositMm;
      maxDepositSite = `${c.site || 'Lymph node'} (${c.partLabel})`;
    }
  }

  const curEx = intOrNull(v.nodesExamined) || 0;
  const curMacro = intOrNull(v.nodesMacro) || 0;
  const curMicro = intOrNull(v.nodesMicro) || 0;
  const curItc = intOrNull(v.nodesItc) || 0;
  const fields = {};
  if (curEx < examined || curMacro < macro10 || curMicro < micro10 || curItc < itc) {
    fields.nodesExamined = String(examined);
    fields.nodesMacro = String(macro10);
    fields.nodesMicro = String(micro10);
    fields.nodesItc = String(itc);
  }
  const siteDesc = contribs.map((c) => `${c.site || 'Lymph node'} ${c.examined} (${c.partLabel})`).join(', ');
  if (siteDesc && !String(v.nodesSites || '').includes(`(${contribs[0].partLabel})`) && !String(v.nodesSites || '').trim()) {
    fields.nodesSites = siteDesc;
  }
  if (enePresent && v.nodeEne !== 'Present') fields.nodeEne = 'Present';
  const curDep = numOrNull(v.nodeDepositMm);
  if (maxDepositMm !== null && (curDep === null || maxDepositMm > curDep)) {
    fields.nodeDepositMm = String(maxDepositMm);
    if (maxDepositSite && !String(v.nodeDepositSite || '').trim()) fields.nodeDepositSite = maxDepositSite;
  }

  const needsSync = Object.keys(fields).length > 0;
  const satLabels = contribs.map((c) => c.partLabel);
  const pos = macro10 + micro10;
  const pNPreview = macro10 > 0 ? 'pN1b (FIGO IIIA1(ii))' : micro10 > 0 ? 'pN1a (FIGO IIIA1(i))' : itc > 0 ? 'pN0(i+)' : 'pN0';
  return {
    id: `nodes:${primaryIndex}`,
    kind: 'nodes',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (${pos}/${examined} nodes \u2192 ${pNPreview}) not yet reflected in (${primary.label})`
      : `${listLabels(satLabels)} (${pos}/${examined} nodes, ${pNPreview}) synced with (${primary.label})`,
    detail: needsSync
      ? `Updates (${primary.label}) to ${examined} examined (${macro10} >10 mm, ${micro10} <=10 mm, ${itc} ITC).`
      : 'Ovarian nodal counts already reflect the separate lymph node part(s).',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null,
    totals: { examined, positive: pos, pNPreview }
  };
}

function reconcileBladder(primary, primaryIndex, schema, contribs) {
  const v = primary.values || {};
  const agg = summarizeNodes(contribs);
  const commonIliac = contribs.filter((c) => /\bcommon\s+iliac\b/i.test(c.site || ''));
  const ciPos = commonIliac.reduce((s, c) => s + (c.positive || 0), 0);
  const curEx = intOrNull(v.nodesExamined) || 0;
  const curPos = intOrNull(v.nodesInvolved) || 0;
  const curCi = intOrNull(v.commonIliacInvolved) || 0;

  const fields = {};
  if (curEx < agg.examined || curPos < agg.positive) {
    fields.nodesExamined = String(agg.examined);
    fields.nodesInvolved = String(agg.positive);
  }
  if (ciPos > 0 && curCi < ciPos) fields.commonIliacInvolved = String(ciPos);
  const siteDesc = contribs.map((c) => `${c.site || 'Pelvic'} (${c.partLabel})`).join(', ');
  if (siteDesc && !String(v.nodeSites || '').includes(`(${contribs[0].partLabel})`) && !String(v.nodeSites || '').trim()) {
    fields.nodeSites = siteDesc;
  }
  if (agg.enePresent && v.ene !== 'Present') fields.ene = 'Present';
  const curDep = numOrNull(v.largestDepositMm);
  if (agg.maxDepositMm !== null && (curDep === null || agg.maxDepositMm > curDep)) fields.largestDepositMm = String(agg.maxDepositMm);

  const needsSync = Object.keys(fields).length > 0;
  const satLabels = contribs.map((c) => c.partLabel);
  const pNPreview = ciPos > 0 ? 'pN3' : agg.positive > 1 ? 'pN2' : agg.positive === 1 ? 'pN1' : 'pN0';
  return {
    id: `nodes:${primaryIndex}`,
    kind: 'nodes',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (${agg.positive}/${agg.examined} nodes${ciPos ? `, ${ciPos} common iliac` : ''} \u2192 ${pNPreview}) not yet reflected in (${primary.label})`
      : `${listLabels(satLabels)} (${agg.positive}/${agg.examined} nodes, ${pNPreview}) synced with (${primary.label})`,
    detail: needsSync
      ? `Updates (${primary.label}) to ${agg.positive}/${agg.examined} regional nodes${ciPos ? ` (${ciPos} common iliac)` : ''}.`
      : 'Bladder regional and common iliac nodal counts already reflect the separate node part(s).',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null,
    totals: { examined: agg.examined, positive: agg.positive, pNPreview }
  };
}

function reconcileGenericNodes(primary, primaryIndex, schema, contribs) {
  const fieldIds = new Set((schema.fields || []).map((f) => f.id));
  const exField = fieldIds.has('nodesExamined') ? 'nodesExamined' : '';
  const posField = fieldIds.has('nodesInvolved') ? 'nodesInvolved' : fieldIds.has('nodesPositive') ? 'nodesPositive' : '';
  if (!exField || !posField) return null;

  const v = primary.values || {};
  const agg = summarizeNodes(contribs);
  const curEx = intOrNull(v[exField]) || 0;
  const curPos = intOrNull(v[posField]) || 0;

  const fields = {};
  if (curEx < agg.examined || curPos < agg.positive) {
    fields[exField] = String(agg.examined);
    fields[posField] = String(agg.positive);
  }
  const eneField = fieldIds.has('ene') ? 'ene' : fieldIds.has('nodeEne') ? 'nodeEne' : '';
  if (eneField && agg.enePresent && v[eneField] !== 'Present') fields[eneField] = 'Present';

  const needsSync = Object.keys(fields).length > 0;
  const satLabels = contribs.map((c) => c.partLabel);
  return {
    id: `nodes:${primaryIndex}`,
    kind: 'nodes',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (${agg.positive}/${agg.examined} nodes) not yet reflected in Part ${primary.label}`
      : `${listLabels(satLabels)} (${agg.positive}/${agg.examined} nodes) consistent with Part ${primary.label}`,
    detail: needsSync
      ? `Updates Part ${primary.label} to ${agg.positive}/${agg.examined} regional lymph nodes${fields[eneField] ? ', ENE present' : ''}.`
      : 'Primary synoptic node counts already include the separate node part(s).',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null,
    totals: { examined: agg.examined, positive: agg.positive }
  };
}

const asArr = (v) => (Array.isArray(v) ? v.filter(Boolean) : v ? [String(v)] : []);
const PLACEHOLDER_OPTS = new Set(['Not applicable', 'Not identified', 'Cannot be determined']);

function mergeMulti(current, additions) {
  const base = asArr(current).filter((x) => !PLACEHOLDER_OPTS.has(x));
  let changed = false;
  for (const a of additions) {
    if (!base.includes(a)) { base.push(a); changed = true; }
  }
  if (!changed) return null;
  return base;
}

function depositPartDesc(contribs) {
  return contribs.map((c) => `${c.siteLabel} (${c.partLabel})`).join(', ');
}

function reconcileEndometrialDeposits(primary, primaryIndex, schema, contribs) {
  const v = primary.values || {};
  const pelvic = contribs.filter((c) => c.region === 'pelvic');
  const extrapelvic = contribs.filter((c) => c.region !== 'pelvic');
  const pelvicPos = pelvic.filter((c) => c.malignant);
  const pelvicNegOnly = pelvic.length > 0 && pelvicPos.length === 0 && pelvic.every((c) => c.negative);
  const extraPos = extrapelvic.filter((c) => c.malignant);

  const fields = {};
  if (pelvicPos.length && v.pelvicPeritoneum !== 'Present') {
    fields.pelvicPeritoneum = 'Present';
  } else if (pelvicNegOnly && (!v.pelvicPeritoneum || v.pelvicPeritoneum === 'Not submitted')) {
    fields.pelvicPeritoneum = 'Not identified';
  }

  if (extraPos.length) {
    const add = [];
    if (extraPos.some((c) => c.region === 'omentum')) add.push('Omentum');
    if (extraPos.some((c) => c.region !== 'omentum')) add.push('Extrapelvic peritoneum');
    const merged = mergeMulti(v.distantMets, add);
    if (merged) {
      fields.distantMets = merged;
      if (!String(v.distantDetail || '').trim()) fields.distantDetail = depositPartDesc(extraPos);
    }
  }

  const relevant = [...pelvicPos, ...(pelvicNegOnly ? pelvic : []), ...extraPos];
  if (!relevant.length) return null;
  const needsSync = Object.keys(fields).length > 0;
  const satLabels = relevant.map((c) => c.partLabel);
  const posList = [...pelvicPos, ...extraPos];
  const stageHint = extraPos.length ? ' → pM1 / FIGO IVB' : pelvicPos.length ? ' → pelvic peritoneum involved' : '';

  return {
    id: `deposits:${primaryIndex}`,
    kind: 'deposit',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (${posList.length ? `metastatic deposit: ${posList.map((c) => c.siteLabel).join(', ')}` : 'pelvic peritoneum negative'}${stageHint}) not yet reflected in Part ${primary.label}`
      : `${listLabels(satLabels)} peritoneal finding(s) reflected in Part ${primary.label}`,
    detail: needsSync
      ? `Updates Part ${primary.label}${fields.pelvicPeritoneum ? ` pelvic peritoneum to "${fields.pelvicPeritoneum}"` : ''}${fields.pelvicPeritoneum && fields.distantMets ? ' and' : ''}${fields.distantMets ? ` distant metastasis to ${fields.distantMets.join(', ')}` : ''}.`
      : 'Peritoneal and distant metastasis fields already reflect the separate biopsy part(s).',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null
  };
}

function reconcileOvaryDeposits(primary, primaryIndex, schema, contribs) {
  const pos = contribs.filter((c) => c.malignant);
  if (!pos.length) return null;
  const v = primary.values || {};
  const mapRegion = {
    pelvic: 'Pelvic peritoneum',
    omentum: 'Omentum',
    diaphragm: 'Diaphragm',
    mesentery: 'Mesentery',
    extrapelvic: 'Extrapelvic peritoneum'
  };
  const add = [...new Set(pos.map((c) => mapRegion[c.region] || 'Extrapelvic peritoneum'))];
  const merged = mergeMulti(v.otherInvolvement, add);
  const fields = {};
  if (merged) fields.otherInvolvement = merged;
  const extraPos = pos.filter((c) => c.region !== 'pelvic');
  if (extraPos.length && !String(v.extrapelvicSite || '').trim()) {
    fields.extrapelvicSite = extraPos.map((c) => c.siteLabel).join(', ');
  }

  const needsSync = Object.keys(fields).length > 0;
  const satLabels = pos.map((c) => c.partLabel);
  const focusNote = extraPos.length && (!v.extrapelvicFocus || v.extrapelvicFocus === 'Not applicable')
    ? ' Remember to set Largest extrapelvic peritoneal focus (microscopic / <=2 cm / >2 cm) for pT3a–c.'
    : '';

  return {
    id: `deposits:${primaryIndex}`,
    kind: 'deposit',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (metastatic deposit: ${pos.map((c) => c.siteLabel).join(', ')}) not yet reflected in Part ${primary.label}`
      : `${listLabels(satLabels)} peritoneal involvement reflected in Part ${primary.label}`,
    detail: needsSync
      ? `Adds ${add.join(', ')} to Part ${primary.label} tissue/organ involvement.${focusNote}`
      : `Part ${primary.label} already records ${add.join(', ')}.${focusNote}`,
    patch: needsSync ? { partIndex: primaryIndex, fields } : null
  };
}

function reconcileColonDeposits(primary, primaryIndex, schema, contribs) {
  const pos = contribs.filter((c) => c.malignant);
  if (!pos.length) return null;
  const v = primary.values || {};
  const merged = mergeMulti(v.distantMetastasis, ['Peritoneum']);
  const fields = {};
  if (merged) {
    fields.distantMetastasis = merged;
    if (!String(v.metastasisDetail || '').trim()) fields.metastasisDetail = depositPartDesc(pos);
  }
  const needsSync = Object.keys(fields).length > 0;
  const satLabels = pos.map((c) => c.partLabel);
  return {
    id: `deposits:${primaryIndex}`,
    kind: 'deposit',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (peritoneal metastasis: ${pos.map((c) => c.siteLabel).join(', ')} → pM1c) not yet reflected in Part ${primary.label}`
      : `${listLabels(satLabels)} peritoneal metastasis reflected in Part ${primary.label}`,
    detail: needsSync
      ? `Adds Peritoneum to Part ${primary.label} distant metastasis (${depositPartDesc(pos)}).`
      : 'Part A distant metastasis already records peritoneal involvement.',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null
  };
}

function reconcileAppendixDeposits(primary, primaryIndex, schema, contribs) {
  const pos = contribs.filter((c) => c.malignant);
  if (!pos.length) return null;
  const v = primary.values || {};
  const opt = 'Intraperitoneal metastasis only (including peritoneal mucinous deposits containing tumour cells) (specify)';
  const merged = mergeMulti(v.distantMets, [opt]);
  const fields = {};
  if (merged) {
    fields.distantMets = merged;
    if (!String(v.distantDetail || '').trim()) fields.distantDetail = depositPartDesc(pos);
  }
  const needsSync = Object.keys(fields).length > 0;
  const satLabels = pos.map((c) => c.partLabel);
  return {
    id: `deposits:${primaryIndex}`,
    kind: 'deposit',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (intraperitoneal metastasis: ${pos.map((c) => c.siteLabel).join(', ')} → pM1b) not yet reflected in Part ${primary.label}`
      : `${listLabels(satLabels)} intraperitoneal metastasis reflected in Part ${primary.label}`,
    detail: needsSync
      ? `Adds intraperitoneal metastasis with tumour cells to Part ${primary.label} (${depositPartDesc(pos)}).`
      : 'Part A distant metastasis already records intraperitoneal metastasis.',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null
  };
}

function reconcileGenericDeposits(primary, primaryIndex, schema, contribs) {
  const pos = contribs.filter((c) => c.malignant);
  if (!pos.length) return null;
  const field = (schema.fields || []).find((f) => (f.id === 'distantMets' || f.id === 'distantMetastasis') && f.type === 'multiselect');
  if (!field) return null;
  const opts = field.options || [];
  const preferred = ['Peritoneum', 'Extrapelvic peritoneum', 'Omentum', 'Other (specify)', 'Other', 'Other site'];
  const pick = preferred.find((o) => opts.includes(o));
  if (!pick) return null;

  const v = primary.values || {};
  const merged = mergeMulti(v[field.id], [pick]);
  const fields = {};
  if (merged) {
    fields[field.id] = merged;
    const detailField = (schema.fields || []).find((f) => f.id === 'distantDetail' || f.id === 'metastasisDetail');
    if (detailField && !String(v[detailField.id] || '').trim()) fields[detailField.id] = depositPartDesc(pos);
  }
  const needsSync = Object.keys(fields).length > 0;
  const satLabels = pos.map((c) => c.partLabel);
  return {
    id: `deposits:${primaryIndex}`,
    kind: 'deposit',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (metastatic deposit: ${pos.map((c) => c.siteLabel).join(', ')} → pM1) not yet reflected in Part ${primary.label}`
      : `${listLabels(satLabels)} metastatic deposit reflected in Part ${primary.label}`,
    detail: needsSync
      ? `Adds "${pick}" to Part ${primary.label} distant metastasis (${depositPartDesc(pos)}).`
      : 'Primary synoptic distant metastasis already records this deposit.',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null
  };
}

function pickMarginOption(schema, fieldId, status) {
  const f = (schema.fields || []).find((x) => x.id === fieldId);
  if (!f?.options?.length) return '';
  if (status === 'clear') {
    return f.options.find((o) => /^Uninvolved by invasive carcinoma$/i.test(o))
      || f.options.find((o) => /^Uninvolved by carcinoma$/i.test(o))
      || f.options.find((o) => /^Uninvolved/i.test(o))
      || '';
  }
  if (status === 'involved') {
    return f.options.find((o) => /^Involved by invasive carcinoma$/i.test(o))
      || f.options.find((o) => /^Involved by carcinoma$/i.test(o))
      || f.options.find((o) => /^Involved/i.test(o))
      || '';
  }
  return '';
}

function reconcileBreastMargins(primary, primaryIndex, schema, contribs) {
  const known = contribs.filter((c) => c.status === 'clear' || c.status === 'involved');
  if (!known.length) return null;
  const v = primary.values || {};
  const current = String(v.marginsInvasive || '').trim();
  const linesToAdd = [];

  for (const c of known) {
    if (current.includes(`(${c.partLabel})`)) continue;
    const statusPhrase = c.status === 'clear'
      ? `uninvolved by invasive carcinoma${c.distanceMm !== null ? ` (${c.distanceMm} mm)` : ''}`
      : 'involved by invasive carcinoma';
    linesToAdd.push(`${c.site} (${c.partLabel}): ${statusPhrase}`);
  }

  const fields = {};
  if (linesToAdd.length) {
    fields.marginsInvasive = current ? `${current}\n${linesToAdd.join('\n')}` : linesToAdd.join('\n');
  }
  const needsSync = Object.keys(fields).length > 0;
  const satLabels = known.map((c) => c.partLabel);
  return {
    id: `margins:${primaryIndex}`,
    kind: 'margin',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (${known.map((c) => `${c.site}: ${c.status}`).join('; ')}) not yet reflected in (${primary.label}) margins`
      : `${listLabels(satLabels)} separate margin(s) reflected in (${primary.label})`,
    detail: needsSync
      ? `Appends ${linesToAdd.join('; ')} to (${primary.label}) invasive margins.`
      : 'Primary resection margins already cite the separate cavity shave / margin part(s).',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null,
    provenancePart: known.map((c) => `(${c.partLabel}) ${c.site} (${c.status})`).join(', ')
  };
}

function reconcileSelectMargins(primary, primaryIndex, schema, contribs) {
  const known = contribs.filter((c) => c.status === 'clear' || c.status === 'involved');
  if (!known.length) return null;
  const v = primary.values || {};
  const fieldIds = new Set((schema.fields || []).map((f) => f.id));
  const fields = {};
  const matched = [];
  const otherClear = [];
  const otherInvolved = [];

  for (const c of known) {
    const fieldMap = {
      proximal: 'proximalMargin',
      distal: 'distalMargin',
      radial: 'radialMargin',
      omental: 'omentalMargin',
      bronchial: 'bronchialMargin',
      vascular: 'vascularMargin',
      parenchymal: 'parenchymalMargin'
    };
    const mapped = fieldMap[c.target];
    if (mapped && fieldIds.has(mapped)) {
      const cur = String(v[mapped] || '');
      const desired = pickMarginOption(schema, mapped, c.status);
      if (desired) {
        const curInvolved = /^Involved/i.test(cur);
        const curUninvolved = /^Uninvolved/i.test(cur);
        if ((c.status === 'clear' && !curUninvolved) || (c.status === 'involved' && !curInvolved)) {
          fields[mapped] = desired;
        }
        matched.push(c);
        continue;
      }
    }
    if (c.status === 'clear') otherClear.push(c);
    else if (c.status === 'involved') otherInvolved.push(c);
  }

  const otherAll = [...otherInvolved, ...otherClear];
  if (otherAll.length && fieldIds.has('otherMargin')) {
    const aggStatus = otherInvolved.length ? 'involved' : 'clear';
    const desired = pickMarginOption(schema, 'otherMargin', aggStatus);
    const cur = String(v.otherMargin || '');
    const nameField = fieldIds.has('otherMarginName') ? 'otherMarginName' : fieldIds.has('otherMarginDetail') ? 'otherMarginDetail' : '';
    const desc = otherAll.map((c) => `${c.site} (${c.partLabel})`).join(', ');
    if (desired && ((aggStatus === 'clear' && !/^Uninvolved/i.test(cur)) || (aggStatus === 'involved' && !/^Involved/i.test(cur)))) {
      fields.otherMargin = desired;
      if (nameField && !String(v[nameField] || '').includes(`(${otherAll[0].partLabel})`)) fields[nameField] = desc;
    } else if (nameField && !String(v[nameField] || '').includes(`(${otherAll[0].partLabel})`) && !String(v[nameField] || '').trim()) {
      fields[nameField] = desc;
    }
    matched.push(...otherAll);
  }

  if (!matched.length) return null;
  const needsSync = Object.keys(fields).length > 0;
  const satLabels = matched.map((c) => c.partLabel);
  return {
    id: `margins:${primaryIndex}`,
    kind: 'margin',
    primaryIndex,
    primaryLabel: primary.label,
    primaryTemplateId: primary.templateId,
    primaryName: schema.name || primary.templateId,
    satelliteLabels: satLabels,
    status: needsSync ? 'needs-sync' : 'synced',
    summary: needsSync
      ? `${listLabels(satLabels)} (${matched.map((c) => `${c.site}: ${c.status}`).join('; ')}) not yet reflected in (${primary.label}) margins`
      : `${listLabels(satLabels)} separate margin(s) consistent with (${primary.label})`,
    detail: needsSync
      ? `Updates (${primary.label}) margin status from ${matched.map((c) => `${c.site} (${c.partLabel})`).join(', ')}.`
      : 'Primary resection margin fields are consistent with the separate margin / donut part(s).',
    patch: needsSync ? { partIndex: primaryIndex, fields } : null,
    provenancePart: matched.map((c) => `(${c.partLabel}) ${c.site} (${c.status})`).join(', ')
  };
}

function buildProvenanceNote(items, contributions) {
  const synced = items.filter((it) => it.status === 'synced');
  if (!synced.length) return '';
  const clauses = [];
  for (const it of synced) {
    if (it.kind === 'nodes') {
      const nodes = contributions.filter((c) => c.kind === 'nodes' && it.satelliteLabels.includes(c.partLabel));
      const desc = nodes.map((c) => `(${c.partLabel})${c.site ? ` ${c.site}` : ''} (${c.positive}/${c.examined})`).join(', ');
      if (desc) clauses.push(`regional lymph nodes from ${desc}`);
    } else if (it.kind === 'deposit') {
      const deps = contributions.filter((c) => c.kind === 'deposit' && it.satelliteLabels.includes(c.partLabel));
      const desc = deps.map((c) => `(${c.partLabel}) ${c.siteLabel}`).join(', ');
      if (desc) clauses.push(`peritoneal findings from ${desc}`);
    } else if (it.kind === 'margin' && it.provenancePart) {
      clauses.push(`separate margin(s) from ${it.provenancePart}`);
    }
  }
  if (!clauses.length) return '';
  return `Consolidated staging and synoptic findings incorporate ${clauses.join('; ')}.`;
}

/**
 * Reconcile satellite parts (`lymph_node`, `peritoneal_nodule`, separate margin `generic` parts)
 * against primary cancer synoptic parts.
 * Returns `{ contributions, items, provenance }`.
 */
export function reconcileCase(templates, caseState, parts) {
  if (!Array.isArray(parts) || parts.length < 2) return { contributions: [], items: [], provenance: '' };

  const contributions = [];
  const primaries = [];

  parts.forEach((p, idx) => {
    const entry = templates[p.templateId];
    if (!entry) return;
    if (typeof entry.generator?.contribution === 'function') {
      const c = entry.generator.contribution(p);
      if (c) contributions.push({ ...c, partIndex: idx });
    }
    if (isCancerSynoptic(entry.schema, entry.generator)) {
      primaries.push({ part: p, index: idx, schema: entry.schema });
    }
  });

  if (!primaries.length || !contributions.length) return { contributions, items: [], provenance: '' };

  const nodeContribs = contributions.filter((c) => c.kind === 'nodes' && (c.examined > 0 || c.positive > 0 || c.itc > 0));
  const depositContribs = contributions.filter((c) => c.kind === 'deposit');
  const marginContribs = contributions.filter((c) => c.kind === 'margin');
  const items = [];

  // Reconcile against the primary cancer synoptic (when there is a single primary, all satellites belong to it).
  if (primaries.length === 1) {
    const { part, index, schema } = primaries[0];
    const otherNodes = nodeContribs.filter((c) => c.partIndex !== index);
    if (otherNodes.length) {
      let item = null;
      if (part.templateId === 'lung_carcinoma') item = reconcileLung(part, index, schema, otherNodes);
      else if (part.templateId === 'breast_carcinoma') item = reconcileBreast(part, index, schema, otherNodes);
      else if (part.templateId === 'colon_resection') item = reconcileColon(part, index, schema, otherNodes);
      else if (part.templateId === 'endometrial_carcinoma') item = reconcileEndometrial(part, index, schema, otherNodes);
      else if (part.templateId === 'cervical_carcinoma') item = reconcileCervical(part, index, schema, otherNodes);
      else if (part.templateId === 'ovary_ft_peritoneum') item = reconcileOvaryNodes(part, index, schema, otherNodes);
      else if (part.templateId === 'thyroid_carcinoma') item = reconcileThyroid(part, index, schema, otherNodes);
      else if (part.templateId === 'bladder_carcinoma') item = reconcileBladder(part, index, schema, otherNodes);
      else if (HEAD_NECK_NODE_TEMPLATES.has(part.templateId)) item = reconcileHeadNeck(part, index, schema, otherNodes);
      else if (part.templateId === 'gastric_carcinoma') item = reconcileGastric(part, index, schema, otherNodes);
      else item = reconcileGenericNodes(part, index, schema, otherNodes);
      if (item) items.push(item);
    }

    const otherDeposits = depositContribs.filter((c) => c.partIndex !== index);
    if (otherDeposits.length) {
      let depItem = null;
      if (part.templateId === 'endometrial_carcinoma') depItem = reconcileEndometrialDeposits(part, index, schema, otherDeposits);
      else if (part.templateId === 'ovary_ft_peritoneum') depItem = reconcileOvaryDeposits(part, index, schema, otherDeposits);
      else if (part.templateId === 'colon_resection') depItem = reconcileColonDeposits(part, index, schema, otherDeposits);
      else if (part.templateId === 'appendix_carcinoma') depItem = reconcileAppendixDeposits(part, index, schema, otherDeposits);
      else depItem = reconcileGenericDeposits(part, index, schema, otherDeposits);
      if (depItem) items.push(depItem);
    }

    const otherMargins = marginContribs.filter((c) => c.partIndex !== index);
    if (otherMargins.length) {
      let mItem = null;
      if (part.templateId === 'breast_carcinoma') mItem = reconcileBreastMargins(part, index, schema, otherMargins);
      else mItem = reconcileSelectMargins(part, index, schema, otherMargins);
      if (mItem) items.push(mItem);
    }
  }

  const provenance = buildProvenanceNote(items, contributions);
  return { contributions, items, provenance };
}

/** Concise plain-text summary of deterministic reconciliation for the Neon HIGH Staging audit prompt. */
export function formatReconciliationForAudit(recon) {
  if (!recon?.items?.length) return '';
  const lines = [];
  for (const it of recon.items) {
    lines.push(`- [${it.status}] ${it.summary}. ${it.detail}`);
  }
  return lines.join('\n');
}

const SPLICE_BLOCKS = ['microscopy', 'diagnosis', 'comment'];

function replaceOnce(haystack, needle, replacement) {
  if (!needle) return null;
  const at = haystack.indexOf(needle);
  if (at < 0 || haystack.indexOf(needle, at + 1) >= 0) return null;
  return haystack.slice(0, at) + replacement + haystack.slice(at + needle.length);
}

/**
 * Carry the minimal generated-text diff (`beforeGen` -> `afterGen`) into any manually `edited`
 * report blocks (`edits[block]`) without touching unrelated custom prose.
 * Returns `{ edits, updated, skipped }`.
 */
export function spliceEditedBlocks(edits, beforeGen = {}, afterGen = {}) {
  const nextEdits = edits ? { ...edits } : {};
  const updated = [];
  const skipped = [];

  for (const key of SPLICE_BLOCKS) {
    const curEdit = nextEdits[key];
    if (typeof curEdit !== 'string' || !curEdit.trim()) continue;
    const beforeText = String(beforeGen?.[key] ?? '').trim();
    const afterText = String(afterGen?.[key] ?? '').trim();
    if (beforeText === afterText) continue;

    const bLines = beforeText ? beforeText.split('\n') : [];
    const aLines = afterText ? afterText.split('\n') : [];
    let prefix = 0;
    while (prefix < bLines.length && prefix < aLines.length && bLines[prefix] === aLines[prefix]) prefix++;
    let suffix = 0;
    while (
      suffix < (bLines.length - prefix) &&
      suffix < (aLines.length - prefix) &&
      bLines[bLines.length - 1 - suffix] === aLines[aLines.length - 1 - suffix]
    ) suffix++;

    const oldChunk = bLines.slice(prefix, bLines.length - suffix).join('\n');
    const newChunk = aLines.slice(prefix, aLines.length - suffix).join('\n');

    let patched = null;
    if (oldChunk) {
      patched = replaceOnce(curEdit, oldChunk, newChunk);
      if (patched !== null && !newChunk) patched = patched.replace(/\n{3,}/g, '\n\n').trim();
    } else if (newChunk) {
      // Pure insertion: anchor on the immediately preceding or following unchanged line.
      const prevAnchor = prefix > 0 ? bLines[prefix - 1] : '';
      const nextAnchor = suffix > 0 ? bLines[bLines.length - suffix] : '';
      if (prevAnchor) patched = replaceOnce(curEdit, prevAnchor, `${prevAnchor}\n${newChunk}`);
      if (patched === null && nextAnchor) patched = replaceOnce(curEdit, nextAnchor, `${newChunk}\n${nextAnchor}`);
    }

    if (patched !== null && patched !== curEdit) {
      nextEdits[key] = patched;
      updated.push(key);
    } else {
      skipped.push(key);
    }
  }

  return { edits: nextEdits, updated, skipped };
}
