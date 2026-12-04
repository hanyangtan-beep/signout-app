// Prostate biopsy generator. Pure functions: (part, ctx) -> string.
// Supports single-core sextant, multisector transperineal, and MRI-targeted multi-core
// containers, with an in-built core-by-core calculator and individual-core carcinoma
// calculator (generators/prostate_calculator.js), CAP IDC-P reporting, summed
// discontinuous foci, deterministic validation checks, and separated systematic vs
// MRI-targeted case summaries.

import {
  gradeGroup,
  gleasonText,
  num,
  fmtNum,
  formatPct,
  tallyContainer,
  tallySingleCore,
  deriveProstate,
  summariseProstateCase,
  isIdcpPresent
} from './prostate_calculator.js';

export { gradeGroup, gleasonText };

const low = (v) => String(v || '').trim().toLowerCase();
const fmt = (n) => fmtNum(n);

/**
 * The specimen block line. A pasted part with no laterality or zone ("Prostate, transperineal
 * biopsy") has no Site, so the line names the specimen itself rather than reading "Part D".
 */
export function specimenName(part, ctx) {
  const named = String(part.values.specimenName || '').trim();
  const isTarget = part.values.samplingType === 'MRI-targeted';
  const pirads = isTarget && part.values.pirads && part.values.pirads !== 'Not specified' ? ` (${part.values.pirads})` : '';
  if (named) return `${named}${pirads}`;
  if (ctx?.schema?.organ) {
    const organ = low(ctx.schema.organ).replace(/^[a-z]/, (c) => c.toUpperCase());
    return `${organ}, ${ctx.schema.specimenNoun}${pirads}`;
  }
  return `Part ${part.label}`;
}

/**
 * The site as the diagnosis line says it. A pasted specimen with no laterality or zone
 * ("Prostate, transperineal biopsy") leaves Site empty; the line then reads
 * "(A) PROSTATE, biopsy - …" rather than naming the part twice.
 */
function siteClause(part) {
  const site = String(part.values.specimenName || '').trim();
  const isTarget = part.values.samplingType === 'MRI-targeted';
  const pirads = isTarget && part.values.pirads && part.values.pirads !== 'Not specified' ? ` (${part.values.pirads})` : '';
  if (site) return `${low(site)}${pirads}, `;
  if (isTarget) return `MRI-targeted${pirads}, `;
  return '';
}

const isCa = (part) => part.values.category === 'Adenocarcinoma';
const isInadequate = (part) => part.values.category === 'Inadequate';

function coreCount(part) {
  const n = num(part.values.coresTotal);
  return n === null || n < 1 ? 1 : Math.round(n);
}

function coresPositive(part) {
  const total = coreCount(part);
  const n = num(part.values.coresPositive);
  if (n === null) return Math.min(1, total);
  return Math.max(0, Math.min(Math.round(n), total));
}

function idcpDiagnosisPhrase(val) {
  if (!isIdcpPresent(val)) return '';
  if (val === 'Present, IDC incorporated in grade') return 'intraductal carcinoma present (incorporated in grade)';
  if (val === 'Present, IDC not incorporated in grade') return 'intraductal carcinoma present (not incorporated in grade)';
  return 'intraductal carcinoma present';
}

export function microscopy(part) {
  const s = part.values;
  const total = coreCount(part);
  const named = String(s.specimenName || '').trim();
  const isTarget = s.samplingType === 'MRI-targeted';
  const piradsTag = isTarget && s.pirads && s.pirads !== 'Not specified' ? ` [${s.pirads}]` : (isTarget ? ' [MRI-targeted]' : '');
  const totalCoreMm = num(s.totalCoreMm);
  const coreLenTag = totalCoreMm !== null ? `, total core length ${fmt(totalCoreMm)} mm` : '';
  const head = `(${part.label}) ${named ? `${named}, ` : ''}${total} ${total === 1 ? 'core' : 'cores'}${coreLenTag}${piradsTag}`;
  const lines = [head];

  if (isCa(part)) {
    const pos = coresPositive(part);
    const t = tallyContainer(s.coreEntries);
    const multiAggregate = total > 1 && pos > 1 && (isTarget || t.active || num(s.totalTumourMm) !== null);
    lines.push('- Diagnosis: Acinar adenocarcinoma');
    lines.push(`- Gleason score${multiAggregate ? ' (aggregate)' : ''}: ${gleasonText(s.primary, s.secondary)}${s.tertiary5 === 'Present' ? ', minor pattern 5 present' : ''}`);
    const pctText = formatPct(s.pct45);
    if (pctText) lines.push(`- Pattern 4/5: ${pctText}`);
    lines.push(`- Cribriform pattern 4: ${s.cribriform}`);
    lines.push(`- Intraductal carcinoma: ${s.idcp}`);
    lines.push(`- Cores involved: ${pos} of ${total}`);
    const totTum = num(s.totalTumourMm);
    if (totTum !== null) {
      const denom = totalCoreMm !== null ? ` of ${fmt(totalCoreMm)} mm total core length` : '';
      lines.push(`- Total linear tumour length: ${fmt(totTum)} mm${denom}`);
    }
    const mm = num(s.extentMm);
    if (mm !== null) lines.push(`- Maximum linear extent: ${fmt(mm)} mm`);
    const pt = num(s.pctTissue);
    if (pt !== null) lines.push(`- Tissue involved: ${fmt(pt)}%`);
    if (s.discontinuousFoci === 'Present (foci summed)') {
      lines.push('- Discontinuous tumour foci: Present (individual foci summed, excluding intervening benign tissue)');
    }
    if (s.showCoreBreakdown && t.active && t.perCoreLines.length) {
      lines.push('- Per-core breakdown:');
      for (const cl of t.perCoreLines) lines.push(`  - ${cl}`);
    }
    lines.push(`- Perineural invasion: ${s.pni}`);
    lines.push(`- Extraprostatic extension: ${s.epe}`);
    lines.push(`- Lymphovascular invasion: ${s.lvi}`);
    lines.push(`- Adjacent high grade PIN: ${s.hgpinAdjacent}`);
  } else if (isInadequate(part)) {
    const coreText = total === 1 ? 'a core' : `${total} cores`;
    lines.push(`Sections show ${coreText} of fibromuscular tissue only. No prostatic glandular tissue is present for assessment.`);
  } else if (s.category === 'Benign') {
    const coreText = total === 1 ? 'a core' : `${total} cores`;
    lines.push(`Sections show ${coreText} of prostatic tissue containing prostatic glands within a fibromuscular stroma. They are lined by a layer of epithelial cells and basal cells. There is no evidence of high grade prostatic intraepithelial neoplasia or malignancy.`);
    if (s.inflammation && s.inflammation !== 'Absent') lines.push(`- Inflammation: ${s.inflammation}`);
    if (s.atrophy && s.atrophy !== 'Absent') lines.push(`- Other benign changes: ${s.atrophy}`);
  } else if (s.category === 'Isolated IDC-P') {
    lines.push('- Diagnosis: Intraductal carcinoma of the prostate (IDC-P) without identifiable invasive carcinoma (not assigned a Gleason grade)');
    if (s.inflammation && s.inflammation !== 'Absent') lines.push(`- Inflammation: ${s.inflammation}`);
    if (s.atrophy && s.atrophy !== 'Absent') lines.push(`- Other benign changes: ${s.atrophy}`);
  } else if (s.category === 'AIP') {
    lines.push('- Diagnosis: Atypical intraductal proliferation (AIP), suspicious for intraductal carcinoma, without identifiable invasive carcinoma');
    if (s.inflammation && s.inflammation !== 'Absent') lines.push(`- Inflammation: ${s.inflammation}`);
    if (s.atrophy && s.atrophy !== 'Absent') lines.push(`- Other benign changes: ${s.atrophy}`);
  } else {
    const label = { HGPIN: 'High grade prostatic intraepithelial neoplasia', ASAP: 'Atypical small acinar proliferation' }[s.category] || s.category;
    lines.push(`- Diagnosis: ${label}`);
    lines.push(`- Inflammation: ${s.inflammation || 'Absent'}`);
    lines.push(`- Other benign changes: ${s.atrophy || 'Absent'}`);
  }
  const note = (s.additionalNotes || '').trim();
  if (note !== '') lines.push(`- Additional notes: ${note}`);
  return lines.join('\n');
}

function benignQualifier(s) {
  const bits = [];
  if (s.inflammation && s.inflammation !== 'Absent') bits.push(`${low(s.inflammation)} inflammation`);
  if (s.atrophy && s.atrophy !== 'Absent') bits.push(low(s.atrophy));
  return bits.length ? ` with ${bits.join(' and ')}` : '';
}

export function diagnosis(part, ctx) {
  const s = part.values;
  const noun = s.samplingType === 'MRI-targeted' ? 'MRI-targeted biopsy' : ctx.schema.specimenNoun;
  let line = `(${part.label}) ${ctx.schema.organ}, ${siteClause(part)}${noun} - `;
  if (isInadequate(part)) {
    return line + 'INADEQUATE FOR DIAGNOSIS - fibromuscular tissue only, no prostatic glands sampled';
  }
  if (s.category === 'Benign') {
    const isTarget = s.samplingType === 'MRI-targeted';
    const qual = isTarget ? benignQualifier(s) : '';
    return line + `NO EVIDENCE OF MALIGNANCY${qual}`;
  }
  if (s.category === 'HGPIN') {
    return line + `HIGH GRADE PROSTATIC INTRAEPITHELIAL NEOPLASIA${benignQualifier(s)}, no evidence of invasive malignancy`;
  }
  if (s.category === 'ASAP') {
    return line + 'ATYPICAL SMALL ACINAR PROLIFERATION, suspicious for but not diagnostic of adenocarcinoma';
  }
  if (s.category === 'AIP') {
    return line + 'ATYPICAL INTRADUCTAL PROLIFERATION (AIP), suspicious for intraductal carcinoma, no invasive carcinoma identified';
  }
  if (s.category === 'Isolated IDC-P') {
    return line + 'INTRADUCTAL CARCINOMA OF THE PROSTATE (IDC-P) without identifiable invasive carcinoma (not graded)';
  }
  const total = coreCount(part);
  const pos = coresPositive(part);
  line += `ACINAR ADENOCARCINOMA, Gleason score ${gleasonText(s.primary, s.secondary)}`;
  const pctText = formatPct(s.pct45);
  if (pctText) line += `, pattern 4/5 ${pctText}`;
  line += `, involving ${pos} of ${total} ${total === 1 ? 'core' : 'cores'}`;
  const totTum = num(s.totalTumourMm);
  if (totTum !== null) line += `, total tumour length ${fmt(totTum)} mm`;
  const mm = num(s.extentMm);
  if (mm !== null) line += `, maximum linear extent ${fmt(mm)} mm`;
  const pt = num(s.pctTissue);
  if (pt !== null) line += `, ${fmt(pt)}% of tissue`;
  const extras = [];
  if (s.discontinuousFoci === 'Present (foci summed)') extras.push('discontinuous foci summed');
  if (s.tertiary5 === 'Present') extras.push('minor pattern 5 present');
  if (s.cribriform === 'Present') extras.push('cribriform pattern present');
  const idcpPhrase = idcpDiagnosisPhrase(s.idcp);
  if (idcpPhrase) extras.push(idcpPhrase);
  if (s.pni === 'Present') extras.push('perineural invasion present');
  if (s.epe === 'Present') extras.push('extraprostatic extension present');
  if (s.lvi === 'Present') extras.push('lymphovascular invasion present');
  if (s.hgpinAdjacent === 'Present') extras.push('adjacent high grade PIN');
  if (extras.length) line += '; ' + extras.join('; ');
  return line;
}

function formatExtentClause(g) {
  const bits = [];
  if (g.totalTumourMm !== null && g.totalCoreMm !== null) {
    bits.push(`total tumour length ${fmt(g.totalTumourMm)} mm of ${fmt(g.totalCoreMm)} mm (${g.overallPct}%)`);
  } else if (g.totalTumourMm !== null) {
    bits.push(`total tumour length ${fmt(g.totalTumourMm)} mm`);
  }
  if (g.maxTumourMm !== null) bits.push(`maximum single-core extent ${fmt(g.maxTumourMm)} mm`);
  return bits;
}

function formatGradePair(g) {
  const bits = [];
  if (g.highest) bits.push(`highest Gleason score ${g.highest.text}`);
  if (g.global) {
    const gp4 = g.global.score === 7 && g.global.pct4Rounded ? `, overall pattern 4 ${g.global.pct4Rounded}%` : '';
    bits.push(`overall (aggregate) Gleason score ${g.global.text}${gp4}`);
  }
  return bits;
}

/**
 * Case summary:
 * - For classic single/multi-part systematic cases without MRI targets or extended mm metrics,
 *   keeps the concise single-line SUMMARY format.
 * - When MRI-targeted parts, total core/tumour lengths, or calculator rows are present, outputs
 *   separate MRI-targeted and Systematic lines plus Overall totals (highest GG + global/aggregate
 *   GG & overall % pattern 4, total tumour/core length, max single-core extent, adverse features).
 */
export function summary(parts, ctx) {
  if (ctx.options.summary === false || parts.length < 2) return '';
  const roll = summariseProstateCase(parts);
  const { adequate, inadequate } = roll;
  const multi = parts.length > 1;
  const partsWord = (labels) => (labels.length === 1 ? `part ${labels[0]}` : `parts ${labels.join(', ')}`);
  const inParts = (labels) => (multi ? ` (${partsWord(labels)})` : '');
  const ca = adequate.filter(isCa);
  const isoIdcp = adequate.filter((p) => p.values.category === 'Isolated IDC-P').map((p) => p.label);
  const aip = adequate.filter((p) => p.values.category === 'AIP').map((p) => p.label);
  const asap = adequate.filter((p) => p.values.category === 'ASAP').map((p) => p.label);
  const hgpin = adequate.filter((p) => p.values.category === 'HGPIN').map((p) => p.label);

  const adverse = [];
  if (ca.some((p) => p.values.cribriform === 'Present')) adverse.push('cribriform pattern present');
  const idcpParts = ca.filter((p) => isIdcpPresent(p.values.idcp));
  if (idcpParts.length) {
    const vals = new Set(idcpParts.map((p) => p.values.idcp));
    if (vals.size === 1) adverse.push(idcpDiagnosisPhrase([...vals][0]));
    else adverse.push('intraductal carcinoma present');
  }
  if (ca.some((p) => p.values.pni === 'Present')) adverse.push('perineural invasion present');
  if (ca.some((p) => p.values.epe === 'Present')) adverse.push('extraprostatic extension present');
  if (ca.some((p) => p.values.lvi === 'Present')) adverse.push('lymphovascular invasion present');

  const nonCaNotes = [];
  if (isoIdcp.length) nonCaNotes.push(multi ? `isolated IDC-P in ${partsWord(isoIdcp)}` : 'isolated IDC-P present');
  if (aip.length) nonCaNotes.push(multi ? `AIP in ${partsWord(aip)}` : 'AIP present');
  if (asap.length) nonCaNotes.push(multi ? `ASAP in ${partsWord(asap)}` : 'ASAP present');
  if (hgpin.length) nonCaNotes.push(multi ? `high grade PIN in ${partsWord(hgpin)}` : 'high grade PIN present');
  if (inadequate.length) nonCaNotes.push(`${inadequate.map((l) => `(${l})`).join(', ')} inadequate`);

  // Legacy concise single-line summary when no MRI targets and no extended linear/calculator metrics
  if (!roll.hasExtendedMetrics) {
    const totalCores = roll.overall.totalCores;
    const bits = [];
    if (ca.length) {
      bits.push(`Acinar adenocarcinoma in ${roll.overall.positiveCores} of ${totalCores} ${totalCores === 1 ? 'core' : 'cores'}${inParts(ca.map((p) => p.label))}`);
      if (roll.overall.highest) bits.push(`highest Gleason score ${roll.overall.highest.text}`);
      bits.push(...adverse);
    } else if (adequate.length) {
      bits.push(`No evidence of malignancy in ${totalCores} ${totalCores === 1 ? 'core' : 'cores'}`);
    }
    bits.push(...nonCaNotes);
    return `SUMMARY: ${bits.join('; ')}.`;
  }

  // Extended structured summary (separate MRI-targeted vs Systematic + Overall)
  const lines = ['SUMMARY:'];

  if (roll.hasTargeted) {
    const tg = roll.targeted;
    if (tg.positiveLabels.length) {
      const tBits = [
        `Acinar adenocarcinoma in ${tg.positiveCores} of ${tg.totalCores} ${tg.totalCores === 1 ? 'core' : 'cores'} (${partsWord(tg.positiveLabels)})`,
        ...formatGradePair(tg),
        ...formatExtentClause(tg)
      ];
      lines.push(`- MRI-targeted biopsies: ${tBits.join('; ')}.`);
    } else {
      const lenNote = tg.totalCoreMm !== null ? ` (total core length ${fmt(tg.totalCoreMm)} mm)` : '';
      lines.push(`- MRI-targeted biopsies: No evidence of malignancy in ${tg.totalCores} ${tg.totalCores === 1 ? 'core' : 'cores'}${lenNote}.`);
    }
  }

  if (roll.hasSystematic) {
    const sg = roll.systematic;
    if (sg.positiveLabels.length) {
      const sBits = [
        `Acinar adenocarcinoma in ${sg.positiveCores} of ${sg.totalCores} ${sg.totalCores === 1 ? 'core' : 'cores'} (${partsWord(sg.positiveLabels)})`,
        ...formatGradePair(sg),
        ...formatExtentClause(sg)
      ];
      lines.push(`- Systematic biopsies: ${sBits.join('; ')}.`);
    } else {
      const lenNote = sg.totalCoreMm !== null ? ` (total core length ${fmt(sg.totalCoreMm)} mm)` : '';
      lines.push(`- Systematic biopsies: No evidence of malignancy in ${sg.totalCores} ${sg.totalCores === 1 ? 'core' : 'cores'}${lenNote}.`);
    }
  }

  const ov = roll.overall;
  if (ca.length) {
    const oBits = [
      `Acinar adenocarcinoma in ${ov.positiveCores} of ${ov.totalCores} ${ov.totalCores === 1 ? 'core' : 'cores'}`,
      ...formatGradePair(ov),
      ...formatExtentClause(ov),
      ...adverse,
      ...nonCaNotes
    ];
    lines.push(`- Overall: ${oBits.join('; ')}.`);
  } else if (adequate.length) {
    const lenNote = ov.totalCoreMm !== null ? ` (total core length ${fmt(ov.totalCoreMm)} mm)` : '';
    const oBits = [`No evidence of malignancy in ${ov.totalCores} ${ov.totalCores === 1 ? 'core' : 'cores'}${lenNote}`, ...nonCaNotes];
    lines.push(`- Overall: ${oBits.join('; ')}.`);
  } else if (nonCaNotes.length) {
    lines.push(`- Overall: ${nonCaNotes.join('; ')}.`);
  }

  return lines.join('\n');
}

/** Deterministic clinical QA checks for each prostate biopsy container. */
export function validate(part) {
  const s = part.values;
  const issues = [];
  const total = num(s.coresTotal);
  const pos = num(s.coresPositive);
  const coreMm = num(s.totalCoreMm);
  const tumMm = num(s.totalTumourMm);
  const maxMm = num(s.extentMm);
  const t = tallyContainer(s.coreEntries);
  const sc = tallySingleCore(s.singleCoreCalc, coreMm);

  if (isCa(part)) {
    if (total !== null && pos !== null && pos > total) {
      issues.push({ level: 'error', field: 'coresPositive', message: `Cores involved (${pos}) exceeds total cores in this container (${total}).` });
    }
    if (coreMm !== null && tumMm !== null && tumMm > coreMm) {
      issues.push({ level: 'error', field: 'totalTumourMm', message: `Total linear tumour length (${fmt(tumMm)} mm) exceeds total core length (${fmt(coreMm)} mm).` });
    }
    if (sc.active && sc.invalidFields.length) {
      issues.push({ level: 'warn', field: 'singleCoreCalc', message: `Individual core calculator has non-numeric input in ${sc.invalidFields.join(', ')}.` });
    } else if (sc.active && sc.exceedsCore && !(coreMm !== null && tumMm !== null && tumMm > coreMm)) {
      issues.push({ level: 'error', field: 'singleCoreCalc', message: `Individual core calculator: tumour length (${fmt(sc.totalTumourMm)} mm) exceeds core length (${fmt(sc.coreLen)} mm).` });
    }
    if (t.active) {
      const overflowCores = t.rowViews
        .map((rv, i) => (rv.exceedsCore ? i + 1 : null))
        .filter((n) => n !== null);
      if (overflowCores.length) {
        issues.push({ level: 'error', field: 'coreEntries', message: `Core-by-core calculator: tumour length exceeds core length in Core ${overflowCores.join(', ')}.` });
      }
    }
    if (tumMm !== null && maxMm !== null && maxMm > tumMm) {
      issues.push({ level: 'warn', field: 'extentMm', message: `Maximum single-core extent (${fmt(maxMm)} mm) exceeds total linear tumour length (${fmt(tumMm)} mm).` });
    }
    const gg = gradeGroup(s.primary, s.secondary);
    if ((gg === 2 || gg === 3) && !String(s.pct45 || '').trim()) {
      issues.push({ level: 'warn', field: 'pct45', message: `Gleason score ${s.primary}+${s.secondary}=7 (Grade Group ${gg}): record percentage of Gleason pattern 4 (ISUP/WHO/CAP/RCPath).` });
    }
    if (s.tertiary5 === 'Present') {
      issues.push({ level: 'warn', field: 'tertiary5', message: 'On needle biopsy, a minor pattern 5 should be incorporated into the secondary Gleason pattern rather than reported as a tertiary grade (ISUP/GUPS).' });
    }
    if (t.active && t.heterogeneous && t.aggregate && t.highestCore && t.highestCore.gg !== t.aggregate.gg && !s.showCoreBreakdown) {
      issues.push({ level: 'info', field: 'showCoreBreakdown', message: `Container aggregate is ${t.aggregate.text} while Core ${t.highestCore.coreIndex} is ${t.highestCore.text}. Consider ticking "Include per-core breakdown in microscopy" if clinically relevant.` });
    }
  }

  if (s.samplingType === 'MRI-targeted' && (s.pirads === 'PI-RADS 4' || s.pirads === 'PI-RADS 5') && s.category === 'Benign') {
    const hasBenignExp = (s.inflammation && s.inflammation !== 'Absent') || (s.atrophy && s.atrophy !== 'Absent') || String(s.additionalNotes || '').trim() !== '';
    if (!hasBenignExp) {
      issues.push({ level: 'warn', field: 'inflammation', message: `Benign ${s.pirads} MRI-targeted biopsy: consider recording any specific benign histologic explanation (e.g. inflammation, BPH, atrophy) for radiology-pathology correlation (ISUP 2019).` });
    }
  }

  return issues;
}

export const derive = deriveProstate;

export default { specimenName, microscopy, diagnosis, summary, derive, validate };
