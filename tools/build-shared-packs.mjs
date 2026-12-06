// Builds shared read-only data packs consumed by Han Slide and PathExam
// (docs/specs/han-bridge-v2.md, Section 5):
//   - assets/shared/design-tokens.v1.json  (from styles.css and src/organicons.js)
//   - assets/shared/criteria.v1.json       (from schemas/*.json, generators/, src/staging/)
//
// Usage:
//   node tools/build-shared-packs.mjs      # write both packs
//   import { buildDesignTokens, buildCriteria } from './build-shared-packs.mjs'

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ICON_IDS, ORGAN_ICON } from '../src/organicons.js';
import {
  ER_OPTIONS,
  PR_OPTIONS,
  INTENSITY_OPTIONS,
  NUCLEI_OPTIONS,
  HER2_IHC_OPTIONS,
  HER2_SCORE_OPTIONS,
  HER2_DISH_OPTIONS
} from '../generators/breast_biomarkers.js';
import {
  MIN_NUCLEI,
  IHC_SCORES,
  GROUP_RULES,
  ishGroup,
  needsIhc,
  dishResult
} from '../generators/dish_calculator.js';
import { gradeOf as breastGradeOf } from '../generators/breast_carcinoma.js';
import { suggestedGrade as phyllodesSuggestedGrade } from '../generators/phyllodes.js';
import { metCategory as lnMetCategory, vulvaCategory as lnVulvaCategory } from '../generators/lymphnode.js';
import { edition as BREAST_AJCC_EDITION } from '../src/staging/breast.js';
import { edition as VULVA_AJCC_EDITION } from '../src/staging/vulva.js';
import {
  MITOTIC_UNITS as FNCLCC_MITOTIC_UNITS,
  mitoticScore as fnclccMitoticScore,
  GRADE_TEXT as FNCLCC_GRADE_TEXT,
  NECROSIS as FNCLCC_NECROSIS
} from '../src/staging/softtissue.js';
import {
  gradeFromMitoses as gistGradeFromMitoses,
  mitoticClass as gistMitoticClass
} from '../src/staging/gist.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sortKeys(obj) {
  const out = {};
  for (const k of Object.keys(obj).sort()) out[k] = obj[k];
  return out;
}

function assertEq(actual, expected, context) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`Shared pack consistency check failed (${context}): got ${a}, expected ${b}`);
}

function assertNum(match, context) {
  if (!match) throw new Error(`Shared pack parser failed to extract number (${context})`);
  const n = Number(match[1]);
  if (!Number.isFinite(n)) throw new Error(`Shared pack extracted non-finite number (${context})`);
  return n;
}

/**
 * Parse top-level CSS rule blocks (depth 0 -> 1) after stripping comments.
 * Returns array of { selector, body } with normalised whitespace in selector.
 */
function parseTopLevelCssBlocks(css) {
  const clean = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks = [];
  let depth = 0;
  let start = 0;
  let selector = '';
  let bodyStart = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '{') {
      if (depth === 0) {
        selector = clean.slice(start, i).replace(/\s+/g, ' ').trim();
        bodyStart = i + 1;
      }
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        blocks.push({ selector, body: clean.slice(bodyStart, i) });
        start = i + 1;
      }
    }
  }
  return blocks;
}

function parseCustomProps(blockBody) {
  const props = {};
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+?)(?:;|$)/gi;
  let m;
  while ((m = re.exec(blockBody)) !== null) {
    props[m[1]] = m[2].replace(/\s+/g, ' ').trim();
  }
  return props;
}

function findThemeBlock(blocks, canonicalSelector) {
  const norm = (s) => s.replace(/"/g, "'").replace(/\s*,\s*/g, ', ').replace(/\s+/g, ' ').trim();
  const hit = blocks.find((b) => norm(b.selector) === canonicalSelector);
  if (!hit) throw new Error(`styles.css: missing expected selector block "${canonicalSelector}"`);
  return parseCustomProps(hit.body);
}

/**
 * Deterministically build the han-design-tokens/v1 pack from styles.css and src/organicons.js.
 */
export async function buildDesignTokens({ root = ROOT } = {}) {
  const css = await readFile(path.join(root, 'styles.css'), 'utf8');
  const blocks = parseTopLevelCssBlocks(css);
  const lightProps = findThemeBlock(blocks, ":root, [data-theme='light']");
  const darkProps = findThemeBlock(blocks, "[data-theme='dark']");

  const typography = {};
  const spacing = {};
  const radii = {};
  const light = {};
  const dark = {};
  const shadowsLight = {};
  const shadowsDark = {};

  for (const [k, v] of Object.entries(lightProps)) {
    if (k.startsWith('--font-') || k.startsWith('--text-')) typography[k] = v;
    else if (k.startsWith('--space-')) spacing[k] = v;
    else if (k.startsWith('--radius-')) radii[k] = v;
    else if (k.startsWith('--shadow-')) shadowsLight[k] = v;
    else if (k.startsWith('--color-') || k === '--scrim') light[k] = v;
    else throw new Error(`styles.css: uncategorised light custom property "${k}"`);
  }

  for (const [k, v] of Object.entries(darkProps)) {
    if (k.startsWith('--shadow-')) shadowsDark[k] = v;
    else if (k.startsWith('--color-') || k === '--scrim') dark[k] = v;
    else throw new Error(`styles.css: uncategorised dark custom property "${k}"`);
  }

  for (const required of ['--color-bg', '--color-primary', '--color-alert']) {
    if (!light[required] || !dark[required]) {
      throw new Error(`design-tokens: missing required theme token "${required}"`);
    }
  }
  for (const required of ['--font-body', '--font-mono']) {
    if (!typography[required]) {
      throw new Error(`design-tokens: missing required typography token "${required}"`);
    }
  }

  return {
    schema: 'han-design-tokens/v1',
    source: 'signout-app',
    typography: sortKeys(typography),
    spacing: sortKeys(spacing),
    radii: sortKeys(radii),
    light: sortKeys(light),
    dark: sortKeys(dark),
    shadows: {
      light: sortKeys(shadowsLight),
      dark: sortKeys(shadowsDark)
    },
    organIcons: {
      sprite: 'assets/icons/organ-icons-sprite.svg',
      ids: [...ICON_IDS],
      organMap: sortKeys(ORGAN_ICON)
    }
  };
}

async function loadSchema(root, id) {
  return JSON.parse(await readFile(path.join(root, 'schemas', `${id}.json`), 'utf8'));
}

function fieldOf(schema, id) {
  const f = (schema.fields || []).find((x) => x.id === id);
  if (!f) throw new Error(`schemas/${schema.id}.json: missing field "${id}"`);
  return f;
}

function parseBreastHer2ScoreCode(option) {
  if (/\(0\s*\//.test(option)) return { code: '0', category: 'Negative' };
  if (/\(0\+\s*\//.test(option)) return { code: '0+', category: 'Negative / HER2-ultra-low' };
  if (/\(Score 1\+\)$/.test(option)) return { code: '1+', category: 'Negative / HER2-low' };
  if (/\(Score 2\+\)$/.test(option)) return { code: '2+', category: 'Equivocal' };
  if (/\(Score 3\+\)$/.test(option)) return { code: '3+', category: 'Positive' };
  throw new Error(`Unrecognised breast HER2 score option: "${option}"`);
}

function parseSimpleHer2Scores(options) {
  const out = [];
  for (const option of options) {
    const m = option.match(/^Score\s+(0|1\+|2\+|3\+)(?=\s|\(|$)/);
    if (m) out.push({ code: m[1], option });
  }
  if (out.length !== 4) {
    throw new Error(`Expected 4 HER2 IHC scores (0, 1+, 2+, 3+), got ${out.length}`);
  }
  return out;
}

function parseAllredIntensity(options) {
  return options.filter(Boolean).map((label) => {
    const m = label.match(/\((\d)\)$/);
    if (!m) throw new Error(`Unrecognised Allred intensity option: "${label}"`);
    return { score: Number(m[1]), label };
  });
}

function parseAllredProportion(options) {
  return options.filter(Boolean).map((label) => {
    const m = label.match(/\((\d)\)$/);
    if (!m) throw new Error(`Unrecognised Allred proportion option: "${label}"`);
    const score = Number(m[1]);
    if (/^None\b/i.test(label)) return { score, label, minPct: 0, maxPct: 0 };
    const lt = label.match(/^<\s*(\d+(?:\.\d+)?)%/);
    if (lt) return { score, label, gtPct: 0, ltPct: Number(lt[1]) };
    const range = label.match(/^(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)%/);
    if (range) return { score, label, minPct: Number(range[1]), maxPct: Number(range[2]) };
    throw new Error(`Unrecognised Allred proportion band: "${label}"`);
  });
}

function buildMitosesSection({ breast, phyllodes, sarcoma, gist, pancreasNet }) {
  // 1. Breast Nottingham (22 mm / 0.55 mm eyepiece, 10 HPF)
  const bMitotic = fieldOf(breast, 'mitotic');
  const bGrade = fieldOf(breast, 'grade');
  const bRefPoint = bMitotic.reference.groups[0].points.find((p) => /0\.55\s*mm/i.test(p)) || '';
  const eyepieceMm = assertNum(bMitotic.label.match(/(\d+)\s*mm\s*eyepiece/i), 'breast eyepieceMm');
  const objective = (bMitotic.label.match(/(\d+x)/i) || [])[1] || '40x';
  const fieldDiameterMm = assertNum(bRefPoint.match(/(\d+(?:\.\d+)?)\s*mm\s*field\s*diameter/i), 'breast fieldDiameterMm');
  const hpfCount = assertNum(bRefPoint.match(/(\d+)\s*HPF\s*=/i), 'breast hpfCount');
  const areaMm2 = assertNum(bRefPoint.match(/=\s*(\d+(?:\.\d+)?)\s*mm2/i), 'breast areaMm2');

  const s1Label = bMitotic.optionLabels['Score 1'];
  const s2Label = bMitotic.optionLabels['Score 2'];
  const s3Label = bMitotic.optionLabels['Score 3'];
  const s1Max = assertNum(s1Label.match(/<\s*or\s*=\s*(\d+)/i), 'breast mitotic Score 1 max');
  const s2Match = s2Label.match(/(\d+)\s*[-–]\s*(\d+)/);
  if (!s2Match) throw new Error(`Failed to parse breast mitotic Score 2 range from "${s2Label}"`);
  const s3Min = assertNum(s3Label.match(/>\s*or\s*=\s*(\d+)/i), 'breast mitotic Score 3 min');

  const nottinghamGrades = [];
  for (const opt of bGrade.options) {
    const gm = opt.match(/^Grade\s+([123])\s*\(scores of ([^)]+)\)/);
    if (!gm) continue;
    const nums = gm[2].match(/\d+/g).map(Number);
    const grade = Number(gm[1]);
    const minSum = Math.min(...nums);
    const maxSum = Math.max(...nums);
    // Cross-verify against generators/breast_carcinoma.js gradeOf()
    for (const total of [minSum, maxSum]) {
      const t = Math.min(3, Math.max(1, total - 2));
      const rem = total - t;
      const n = Math.min(3, Math.max(1, rem - 1));
      const m = total - t - n;
      const res = breastGradeOf({ tubule: `Score ${t}`, nuclear: `Score ${n}`, mitotic: `Score ${m}` });
      assertEq(res.derived, grade, `breast Nottingham sum ${total}`);
    }
    nottinghamGrades.push({ grade, minSum, maxSum, label: opt });
  }

  // 2. Phyllodes mitotic thresholds
  const pMode = fieldOf(phyllodes, 'mitoticMode');
  const pCount = fieldOf(phyllodes, 'mitoticCount');
  const pType = fieldOf(phyllodes, 'histType');
  const pHpfMid = assertNum(pCount.help.match(/benign\s*<\s*(\d+)\s*per\s*10\s*hpf/i), 'phyllodes hpf benign');
  const pHpfRange = pCount.help.match(/borderline\s*(\d+)\s*[-–]\s*(\d+)/i);
  if (!pHpfRange) throw new Error(`Failed to parse phyllodes borderline HPF range from "${pCount.help}"`);
  const pHpfHi = assertNum(pCount.help.match(/malignant\s*(\d+)\s*or\s*more/i), 'phyllodes hpf malignant');
  const pMm2Match = pCount.help.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*per\s*mm2/i);
  if (!pMm2Match) throw new Error(`Failed to parse phyllodes mm2 thresholds from "${pCount.help}"`);
  const pMm2Mid = Number(pMm2Match[1]);
  const pMm2Hi = Number(pMm2Match[2]);

  // Verify against generators/phyllodes.js suggestedGrade()
  const baseMild = {
    stromalCellularity: 'Mild (stromal nuclei are non-overlapping)',
    stromalAtypia: 'Mild (minimal variation in nuclear size, even chromatin, and smooth nuclear contours)',
    stromalOvergrowth: 'Absent',
    tumourBorder: 'Circumscribed (well-defined; pushing)',
    heterologous: ['Not identified']
  };
  const baseMarked = {
    stromalCellularity: 'Marked (many overlapping stromal nuclei)',
    stromalAtypia: 'Marked (marked nuclear pleomorphism, hyperchromasia, and irregular nuclear contours)',
    stromalOvergrowth: 'Present',
    tumourBorder: 'Infiltrative (permeative), extensive',
    heterologous: ['Not identified']
  };
  assertEq(phyllodesSuggestedGrade({ ...baseMild, mitoticMode: 'Mitoses per 10 high power fields', mitoticCount: String(pHpfMid - 1) }), 'benign', 'phyllodes hpf benign');
  assertEq(phyllodesSuggestedGrade({ ...baseMild, mitoticMode: 'Mitoses per 10 high power fields', mitoticCount: String(pHpfMid) }), 'borderline', 'phyllodes hpf borderline');
  assertEq(phyllodesSuggestedGrade({ ...baseMarked, mitoticMode: 'Mitoses per 10 high power fields', mitoticCount: String(pHpfHi) }), 'malignant', 'phyllodes hpf malignant');
  assertEq(phyllodesSuggestedGrade({ ...baseMild, mitoticMode: 'Mitoses per square millimeter (mm2)', mitoticCount: String(pMm2Mid - 0.1) }), 'benign', 'phyllodes mm2 benign');
  assertEq(phyllodesSuggestedGrade({ ...baseMild, mitoticMode: 'Mitoses per square millimeter (mm2)', mitoticCount: String(pMm2Mid) }), 'borderline', 'phyllodes mm2 borderline');
  assertEq(phyllodesSuggestedGrade({ ...baseMarked, mitoticMode: 'Mitoses per square millimeter (mm2)', mitoticCount: String(pMm2Hi) }), 'malignant', 'phyllodes mm2 malignant');

  // 3. FNCLCC soft tissue sarcoma mitotic scores
  const sMitCount = fieldOf(sarcoma, 'mitoticCount');
  const sMitUnit = fieldOf(sarcoma, 'mitoticUnit');
  assertEq(sMitUnit.options, FNCLCC_MITOTIC_UNITS, 'FNCLCC mitotic units match staging module');
  const sHpfS1Lt = assertNum(sMitCount.help.match(/score\s*1\s*under\s*(\d+)/i), 'FNCLCC 10 HPF score 1');
  const sHpfS2Match = sMitCount.help.match(/score\s*2\s*(\d+)\s*to\s*(\d+)/i);
  if (!sHpfS2Match) throw new Error(`Failed to parse FNCLCC 10 HPF score 2 from "${sMitCount.help}"`);
  const sHpfS3Gt = assertNum(sMitCount.help.match(/score\s*3\s*over\s*(\d+)/i), 'FNCLCC 10 HPF score 3');
  const sMm2Match = sMitCount.help.match(/Per\s*mm2:\s*(\d+)\s*to\s*(\d+),\s*(\d+)\s*to\s*(\d+),\s*over\s*(\d+)/i);
  if (!sMm2Match) throw new Error(`Failed to parse FNCLCC per mm2 ranges from "${sMitCount.help}"`);

  // Cross-verify against src/staging/softtissue.js mitoticScore()
  assertEq(fnclccMitoticScore(sHpfS1Lt - 1, FNCLCC_MITOTIC_UNITS[0]), 1, 'FNCLCC 10 HPF score 1 upper');
  assertEq(fnclccMitoticScore(Number(sHpfS2Match[1]), FNCLCC_MITOTIC_UNITS[0]), 2, 'FNCLCC 10 HPF score 2 lower');
  assertEq(fnclccMitoticScore(Number(sHpfS2Match[2]), FNCLCC_MITOTIC_UNITS[0]), 2, 'FNCLCC 10 HPF score 2 upper');
  assertEq(fnclccMitoticScore(sHpfS3Gt + 1, FNCLCC_MITOTIC_UNITS[0]), 3, 'FNCLCC 10 HPF score 3 lower');
  assertEq(fnclccMitoticScore(Number(sMm2Match[2]), FNCLCC_MITOTIC_UNITS[1]), 1, 'FNCLCC mm2 score 1 upper');
  assertEq(fnclccMitoticScore(Number(sMm2Match[3]), FNCLCC_MITOTIC_UNITS[1]), 2, 'FNCLCC mm2 score 2 lower');
  assertEq(fnclccMitoticScore(Number(sMm2Match[4]), FNCLCC_MITOTIC_UNITS[1]), 2, 'FNCLCC mm2 score 2 upper');
  assertEq(fnclccMitoticScore(Number(sMm2Match[5]) + 1, FNCLCC_MITOTIC_UNITS[1]), 3, 'FNCLCC mm2 score 3 lower');

  // 4. GIST 5 mm2 cut-off
  const gMitCount = fieldOf(gist, 'mitoticCount');
  const gAreaMm2 = assertNum(gMitCount.label.match(/per\s*(\d+)\s*mm2/i), 'GIST areaMm2');
  const gEyepieceMm = assertNum(gMitCount.label.match(/(\d+)\s*mm\s*eyepiece/i), 'GIST eyepieceMm');
  const gHpf10Mm2 = assertNum(gMitCount.label.match(/count\s*(\d+)\s*fields\s*=\s*10\s*mm2/i), 'GIST hpfFor10Mm2');
  const gLowLabel = gistGradeFromMitoses({ mitoticStatus: 'Counted', mitoticCount: '5' });
  const gHighLabel = gistGradeFromMitoses({ mitoticStatus: 'Counted', mitoticCount: '6' });
  const gCutoff = assertNum(gLowLabel.match(/(\d+)\s*or\s*fewer\s*per\s*5\s*mm2/i), 'GIST cutoff');
  assertEq(gistMitoticClass({ mitoticStatus: 'Counted', mitoticCount: String(gCutoff) }), 'low', 'GIST low boundary');
  assertEq(gistMitoticClass({ mitoticStatus: 'Counted', mitoticCount: String(gCutoff + 1) }), 'high', 'GIST high boundary');

  // 5. NET G1/G2/G3 mitotic & Ki-67 cut-offs
  const netGrade = fieldOf(pancreasNet, 'grade');
  const netMit = fieldOf(pancreasNet, 'mitoticCount');
  const netKi67 = fieldOf(pancreasNet, 'ki67Pct');
  const netIntro = netGrade.reference.intro;
  const netPoints = netGrade.reference.groups[0].points;
  const netAreaMm2 = assertNum(netMit.label.match(/per\s*(\d+)\s*mm2/i), 'NET areaMm2');
  const netScanMm2 = assertNum(netIntro.match(/in\s*(\d+)\s*mm2/i), 'NET scanAreaMm2');
  const netHpf10 = assertNum(netIntro.match(/\((\d+)\s*HPF/i), 'NET hpfFor10Mm2');
  const netKiMinCells = assertNum(netIntro.match(/>=\s*(\d+)\s*tumour\s*cells/i), 'NET ki67MinCells');

  const g1Point = netPoints.find((p) => /^G1:/.test(p)) || '';
  const g2Point = netPoints.find((p) => /^G2:/.test(p)) || '';
  const g3Point = netPoints.find((p) => /^G3:/.test(p)) || '';
  const g1MitLt = assertNum(g1Point.match(/<\s*(\d+)\s*mitoses/i), 'NET G1 mitoses');
  const g1KiLt = assertNum(g1Point.match(/Ki-67\s*<\s*(\d+)%/i), 'NET G1 Ki-67');
  const g2MitMatch = g2Point.match(/(\d+)\s*[-–]\s*(\d+)\s*mitoses/i);
  const g2KiMatch = g2Point.match(/Ki-67\s*(\d+)\s*[-–]\s*(\d+)%/i);
  if (!g2MitMatch || !g2KiMatch) throw new Error(`Failed to parse NET G2 point "${g2Point}"`);
  const g3MitGt = assertNum(g3Point.match(/>\s*(\d+)\s*mitoses/i), 'NET G3 mitoses');
  const g3KiGt = assertNum(g3Point.match(/Ki-67\s*>\s*(\d+)%/i), 'NET G3 Ki-67');

  return {
    breastNottingham: {
      source: ['schemas/breast_carcinoma.json', 'generators/breast_carcinoma.js'],
      label: bMitotic.label,
      eyepieceMm,
      objective,
      fieldDiameterMm,
      hpfCount,
      areaMm2,
      unit: 'per 10 hpf',
      scores: [
        { score: 1, value: 'Score 1', label: s1Label, min: 0, max: s1Max },
        { score: 2, value: 'Score 2', label: s2Label, min: Number(s2Match[1]), max: Number(s2Match[2]) },
        { score: 3, value: 'Score 3', label: s3Label, min: s3Min, max: null }
      ],
      nottinghamGrades,
      referencePoints: bMitotic.reference.groups[0].points
    },
    phyllodes: {
      source: ['schemas/phyllodes.json', 'generators/phyllodes.js'],
      modes: pMode.options,
      help: pCount.help,
      histTypes: pType.options.filter((o) => /^Phyllodes/i.test(o)),
      per10Hpf: {
        benign: { lt: pHpfMid },
        borderline: { min: Number(pHpfRange[1]), max: Number(pHpfRange[2]) },
        malignant: { gte: pHpfHi }
      },
      perMm2: {
        benign: { lt: pMm2Mid },
        borderline: { gte: pMm2Mid, lt: pMm2Hi },
        malignant: { gte: pMm2Hi }
      }
    },
    fnclccSarcoma: {
      source: ['schemas/soft_tissue_sarcoma.json', 'src/staging/softtissue.js'],
      units: [...FNCLCC_MITOTIC_UNITS],
      help: sMitCount.help,
      per10Hpf: {
        unit: FNCLCC_MITOTIC_UNITS[0],
        scores: [
          { score: 1, min: 0, max: sHpfS1Lt - 1, rule: `< ${sHpfS1Lt}` },
          { score: 2, min: Number(sHpfS2Match[1]), max: Number(sHpfS2Match[2]), rule: `${sHpfS2Match[1]}-${sHpfS2Match[2]}` },
          { score: 3, min: sHpfS3Gt + 1, max: null, rule: `> ${sHpfS3Gt}` }
        ]
      },
      perMm2: {
        unit: FNCLCC_MITOTIC_UNITS[1],
        scores: [
          { score: 1, min: Number(sMm2Match[1]), max: Number(sMm2Match[2]), rule: `${sMm2Match[1]}-${sMm2Match[2]}` },
          { score: 2, min: Number(sMm2Match[3]), max: Number(sMm2Match[4]), rule: `${sMm2Match[3]}-${sMm2Match[4]}` },
          { score: 3, min: Number(sMm2Match[5]) + 1, max: null, rule: `> ${sMm2Match[5]}` }
        ]
      },
      grades: [
        { grade: 1, minSum: 2, maxSum: 3, label: FNCLCC_GRADE_TEXT[1] },
        { grade: 2, minSum: 4, maxSum: 5, label: FNCLCC_GRADE_TEXT[2] },
        { grade: 3, minSum: 6, maxSum: 8, label: FNCLCC_GRADE_TEXT[3] }
      ],
      necrosisScores: Object.entries(FNCLCC_NECROSIS).map(([label, score]) => ({ score, label }))
    },
    gist: {
      source: ['schemas/gist_resection.json', 'src/staging/gist.js'],
      label: gMitCount.label,
      areaMm2: gAreaMm2,
      eyepieceMm: gEyepieceMm,
      objective: '40x',
      hpfFor10Mm2: gHpf10Mm2,
      cutoff: gCutoff,
      bands: {
        low: { grade: 'G1', max: gCutoff, rule: `<= ${gCutoff} per ${gAreaMm2} mm2`, label: gLowLabel },
        high: { grade: 'G2', gt: gCutoff, rule: `> ${gCutoff} per ${gAreaMm2} mm2`, label: gHighLabel }
      }
    },
    net: {
      source: ['schemas/pancreas_net.json', 'generators/pancreas_net.js'],
      mitoticLabel: netMit.label,
      ki67Label: netKi67.label,
      countingProtocol: {
        areaMm2: netAreaMm2,
        scanAreaMm2: netScanMm2,
        hpfFor10Mm2: netHpf10,
        eyepieceMm: 22,
        objective: '40x',
        ki67MinCells: netKiMinCells,
        discrepancyRule: 'Assign the higher grade whenever mitotic rate and Ki-67 labelling index fall into different tiers.'
      },
      tiers: [
        {
          grade: 'G1',
          label: netGrade.options.find((o) => o.startsWith('G1:')),
          combinator: 'AND',
          mitosesPer2Mm2: { lt: g1MitLt },
          ki67Pct: { lt: g1KiLt },
          rule: g1Point
        },
        {
          grade: 'G2',
          label: netGrade.options.find((o) => o.startsWith('G2:')),
          combinator: 'OR',
          mitosesPer2Mm2: { min: Number(g2MitMatch[1]), max: Number(g2MitMatch[2]) },
          ki67Pct: { min: Number(g2KiMatch[1]), max: Number(g2KiMatch[2]) },
          rule: g2Point
        },
        {
          grade: 'G3',
          label: netGrade.options.find((o) => o.startsWith('G3:')),
          combinator: 'OR',
          mitosesPer2Mm2: { gt: g3MitGt },
          ki67Pct: { gt: g3KiGt },
          rule: g3Point
        }
      ]
    }
  };
}

function buildAllredSection({ breast }) {
  const erField = fieldOf(breast, 'er');
  const erInt = fieldOf(breast, 'erIntensity');
  const erNuc = fieldOf(breast, 'erNuclei');
  const prField = fieldOf(breast, 'pr');
  const prInt = fieldOf(breast, 'prIntensity');
  const prNuc = fieldOf(breast, 'prNuclei');
  const coldIschemia = fieldOf(breast, 'coldIschemia');
  const fixationTime = fieldOf(breast, 'fixationTime');

  // Verify schema options stay in lockstep with generators/breast_biomarkers.js
  assertEq(erField.options, ER_OPTIONS, 'ER options');
  assertEq(prField.options, PR_OPTIONS, 'PR options');
  assertEq(erInt.options, INTENSITY_OPTIONS, 'ER intensity options');
  assertEq(prInt.options, INTENSITY_OPTIONS, 'PR intensity options');
  assertEq(erNuc.options, NUCLEI_OPTIONS, 'ER proportion options');
  assertEq(prNuc.options, NUCLEI_OPTIONS, 'PR proportion options');

  const positiveOpt = erField.options.find((o) => /Allred score\s*>\s*2/i.test(o));
  if (!positiveOpt) throw new Error('schemas/breast_carcinoma.json: missing Allred score >2 option');
  const lowPosOpt = erField.options.find((o) => /^Low Positive/i.test(o));
  if (!lowPosOpt) throw new Error('schemas/breast_carcinoma.json: missing ER Low Positive option');
  const lowPosRange = lowPosOpt.match(/(\d+)\s*[-–]\s*(\d+)%/);
  const allredGt = assertNum(positiveOpt.match(/Allred score\s*>\s*(\d+)/i), 'Allred positive threshold');

  return {
    source: ['schemas/breast_carcinoma.json', 'generators/breast_biomarkers.js', 'generators/breast_shared.js'],
    intensity: parseAllredIntensity(erInt.options),
    proportion: parseAllredProportion(erNuc.options),
    totalScoreRange: [0, 8],
    positiveThreshold: {
      gt: allredGt,
      minPositiveTotal: allredGt + 1,
      option: positiveOpt
    },
    erLowPositive: {
      minPct: Number(lowPosRange[1]),
      maxPct: Number(lowPosRange[2]),
      option: lowPosOpt
    },
    erOptions: erField.options.filter(Boolean),
    prOptions: prField.options.filter(Boolean),
    preAnalytic: {
      coldIschemiaOptimalMaxMin: assertNum(coldIschemia.help.match(/<=\s*(\d+)\s*min/i), 'coldIschemia'),
      coldIschemiaHelp: coldIschemia.help,
      fixationOptimalMinHours: assertNum(fixationTime.help.match(/optimal\s*(\d+)\s*[-–]\s*\d+\s*h/i), 'fixation min'),
      fixationOptimalMaxHours: assertNum(fixationTime.help.match(/optimal\s*\d+\s*[-–]\s*(\d+)\s*h/i), 'fixation max'),
      fixationHelp: fixationTime.help
    }
  };
}

function buildHer2IhcSection({ breast, stomachBiomarkers, colonHer2 }) {
  const bHer2Ihc = fieldOf(breast, 'her2Ihc');
  const bHer2Score = fieldOf(breast, 'her2Score');
  assertEq(bHer2Ihc.options, HER2_IHC_OPTIONS, 'breast HER2 IHC options');
  assertEq(bHer2Score.options, HER2_SCORE_OPTIONS, 'breast HER2 score options');

  const gHer2Ihc = fieldOf(stomachBiomarkers, 'her2Ihc');
  const gHer2Ish = fieldOf(stomachBiomarkers, 'her2Ish');

  const cHer2Ihc = fieldOf(colonHer2, 'her2Ihc');
  const cHer2Ish = fieldOf(colonHer2, 'her2Ish');

  return {
    breast: {
      source: ['schemas/breast_carcinoma.json', 'generators/breast_biomarkers.js'],
      statusOptions: bHer2Ihc.options.filter(Boolean),
      scoreOptions: bHer2Score.options.filter(Boolean),
      patterns: bHer2Score.options.filter(Boolean).map((option) => ({
        ...parseBreastHer2ScoreCode(option),
        option
      }))
    },
    gastric: {
      source: ['schemas/stomach_biomarkers.json'],
      label: gHer2Ihc.label,
      options: gHer2Ihc.options,
      scores: parseSimpleHer2Scores(gHer2Ihc.options),
      ishOptions: gHer2Ish.options,
      criteria: {
        biopsyMinCohesiveCells: assertNum(gHer2Ihc.options.join(' ').match(/>=\s*(\d+)-cell\s*cluster\s*biopsy/i), 'gastric HER2 biopsy cluster'),
        resectionMinPct: assertNum(gHer2Ihc.options.join(' ').match(/>=\s*(\d+)%\s*resection/i), 'gastric HER2 resection %'),
        acceptsBasolateralLateral: true,
        ishRatioAmplifiedGte: assertNum(gHer2Ish.options.join(' ').match(/HER2\/CEP17\s*>=\s*(\d+(?:\.\d+)?)/i), 'gastric HER2 ISH ratio')
      }
    },
    colorectal: {
      source: ['schemas/colon_her2.json'],
      label: cHer2Ihc.label,
      options: cHer2Ihc.options,
      scores: parseSimpleHer2Scores(cHer2Ihc.options),
      ishOptions: cHer2Ish.options,
      criteria: {
        heraclesMinPctGt: assertNum(cHer2Ihc.options.join(' ').match(/>\s*(\d+)%\s*\[HERACLES\]/i), 'colon HER2 HERACLES %'),
        capMinPctGte: assertNum(cHer2Ihc.options.join(' ').match(/>=\s*(\d+)%\s*\[CAP\]/i), 'colon HER2 CAP %'),
        acceptsBasolateralLateral: true,
        ishRatioAmplifiedGte: assertNum(cHer2Ish.options.join(' ').match(/HER2\/CEP17\s*>=\s*(\d+(?:\.\d+)?)/i), 'colon HER2 ISH ratio')
      }
    }
  };
}

function buildHer2DualIshSection({ breastBiomarkers }) {
  const dishField = fieldOf(breastBiomarkers, 'her2Dish');
  const ihcField = fieldOf(breastBiomarkers, 'dishIhc');
  assertEq(dishField.options, HER2_DISH_OPTIONS, 'HER2 DISH options');
  assertEq(ihcField.options.filter(Boolean), IHC_SCORES, 'HER2 DISH concurrent IHC scores');

  const specs = [
    { group: 1, ratio: { gte: 2.0 }, her2PerCell: { gte: 4.0 }, sample: [2.0, 4.0] },
    { group: 2, ratio: { gte: 2.0 }, her2PerCell: { lt: 4.0 }, sample: [2.0, 3.9] },
    { group: 3, ratio: { lt: 2.0 }, her2PerCell: { gte: 6.0 }, sample: [1.9, 6.0] },
    { group: 4, ratio: { lt: 2.0 }, her2PerCell: { gte: 4.0, lt: 6.0 }, sample: [1.9, 4.0] },
    { group: 5, ratio: { lt: 2.0 }, her2PerCell: { lt: 4.0 }, sample: [1.9, 3.9] }
  ];

  const groups = specs.map(({ group, ratio, her2PerCell, sample }) => {
    assertEq(ishGroup(sample[0], sample[1]), group, `ASCO/CAP ISH Group ${group}`);
    const requiresIhc = needsIhc(group);
    const entry = {
      group,
      rule: GROUP_RULES[group],
      ratio,
      her2PerCell,
      needsConcurrentIhc: requiresIhc
    };
    if (requiresIhc) {
      const byIhc = {};
      for (const score of IHC_SCORES) byIhc[score] = dishResult(group, score);
      entry.byIhc = byIhc;
      entry.positiveIhcScores = IHC_SCORES.filter((s) => /^Positive/.test(byIhc[s]));
      entry.recountRequiredOnIhc = ['2+'];
    } else {
      entry.result = dishResult(group, '');
      entry.status = /^Positive/.test(entry.result) ? 'Positive' : 'Negative';
    }
    return entry;
  });

  return {
    source: ['generators/breast_biomarkers.js', 'generators/dish_calculator.js', 'schemas/breast_biomarkers.json'],
    minNuclei: MIN_NUCLEI,
    concurrentIhcScores: [...IHC_SCORES],
    dishOptions: HER2_DISH_OPTIONS.filter(Boolean),
    thresholds: {
      ratioPositiveGte: 2.0,
      her2SignalsLowLt: 4.0,
      her2SignalsIntermediateGte: 4.0,
      her2SignalsIntermediateLt: 6.0,
      her2SignalsHighGte: 6.0
    },
    groups
  };
}

function buildPdl1Section({ pdl1Ihc, stomachBiomarkers }) {
  const cloneField = fieldOf(pdl1Ihc, 'pdl1Clone');
  const siteField = fieldOf(pdl1Ihc, 'site');
  const adequacyField = fieldOf(pdl1Ihc, 'adequacy');
  const tpsField = fieldOf(pdl1Ihc, 'tpsScore');
  const cpsField = fieldOf(pdl1Ihc, 'cpsScore');
  const icField = fieldOf(pdl1Ihc, 'icScore');
  const interpField = fieldOf(pdl1Ihc, 'interpretation');
  const gastricCloneField = fieldOf(stomachBiomarkers, 'pdl1Clone');

  const minCells = assertNum(adequacyField.options[0].match(/>=\s*(\d+)\s*viable/i), 'PD-L1 min viable cells');
  const negOpt = interpField.options.find((o) => /TPS\s*<\s*1%/i.test(o));
  const lowOpt = interpField.options.find((o) => /TPS\s*1\s*[-–]\s*49%/i.test(o));
  const highOpt = interpField.options.find((o) => /TPS\s*>=\s*50%/i.test(o));
  if (!negOpt || !lowOpt || !highOpt) throw new Error('schemas/pdl1_ihc.json: missing expected TPS interpretation options');

  const standaloneCpsThresholds = interpField.options
    .map((o) => o.match(/CPS\s*>=\s*(\d+)/i))
    .filter(Boolean)
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b);

  const gastricCpsThresholds = [...gastricCloneField.reference.intro.matchAll(/>=\s*(\d+)/g)]
    .map((m) => Number(m[1]))
    .filter((n) => n < 100)
    .sort((a, b) => a - b);

  return {
    source: ['schemas/pdl1_ihc.json', 'schemas/stomach_biomarkers.json'],
    clones: {
      standalone: cloneField.options,
      gastric: gastricCloneField.options.filter((o) => o !== 'Not performed')
    },
    tumourTypes: siteField.options,
    adequacy: {
      minViableTumourCells: minCells,
      options: adequacyField.options
    },
    interpretations: interpField.options,
    tps: {
      label: tpsField.label,
      definition: cloneField.reference.groups[0].points[0],
      bands: [
        { id: 'negative', lt: 1, label: negOpt },
        { id: 'low', min: 1, max: 49, label: lowOpt },
        { id: 'high', gte: 50, label: highOpt }
      ]
    },
    cps: {
      label: cpsField.label,
      range: [0, 100],
      definition: cloneField.reference.groups[1].points[0],
      standaloneThresholds: standaloneCpsThresholds,
      gastricThresholds: gastricCpsThresholds
    },
    ic: {
      label: icField.label,
      definition: cloneField.reference.groups[1].points[2]
    }
  };
}

function buildNodalSection({ lymphNode, breast, vulva }) {
  const lnCriteria = fieldOf(lymphNode, 'criteria');
  const lnMetCat = fieldOf(lymphNode, 'metCategory');
  const lnLocation = fieldOf(lymphNode, 'location');
  const lnExtranodal = fieldOf(lymphNode, 'extranodal');
  const lnEneExtent = fieldOf(lymphNode, 'eneExtent');
  const lnTreatment = fieldOf(lymphNode, 'treatmentEffect');

  const bSampling = fieldOf(breast, 'nodeSampling');
  const bMacro = fieldOf(breast, 'nodesMacro');
  const bMicro = fieldOf(breast, 'nodesMicro');
  const bItc = fieldOf(breast, 'nodesItc');
  const bEne = fieldOf(breast, 'ene');

  const vSampling = fieldOf(vulva, 'nodeSampling');
  const vOver5 = fieldOf(vulva, 'nodesOver5');
  const v2to5 = fieldOf(vulva, 'nodes2to5');
  const vMicro = fieldOf(vulva, 'nodesMicro');
  const vItc = fieldOf(vulva, 'nodesItc');
  const vFindings = fieldOf(vulva, 'nodeFindings');

  const lnGroups = lnCriteria.reference.groups;
  const breastRef = lnGroups.find((g) => /^Breast: the largest deposit/i.test(g.heading));
  const eneRef = lnGroups.find((g) => /^Extranodal extension/i.test(g.heading));
  const melanomaRef = lnGroups.find((g) => /^Melanoma/i.test(g.heading));
  if (!breastRef || !eneRef || !melanomaRef) {
    throw new Error('schemas/lymph_node.json: missing expected reference groups');
  }

  // Verify deposit boundaries against generators/lymphnode.js
  assertEq(lnMetCategory({ criteria: 'Breast', result: 'Metastatic carcinoma', largestDeposit: '0.2' }), '', 'breast 0.2 mm not met');
  assertEq(lnMetCategory({ criteria: 'Breast', result: 'Metastatic carcinoma', largestDeposit: '0.3' }), 'Micrometastasis', 'breast 0.3 mm micro');
  assertEq(lnMetCategory({ criteria: 'Breast', result: 'Metastatic carcinoma', largestDeposit: '2' }), 'Micrometastasis', 'breast 2.0 mm micro');
  assertEq(lnMetCategory({ criteria: 'Breast', result: 'Metastatic carcinoma', largestDeposit: '2.1' }), 'Macrometastasis', 'breast 2.1 mm macro');

  assertEq(lnVulvaCategory({ criteria: 'Vulva', result: 'Isolated tumour cells', largestDeposit: '0.2' }), 'pN0(i+)', 'vulva ITC');
  assertEq(lnVulvaCategory({ criteria: 'Vulva', result: 'Metastatic carcinoma', largestDeposit: '1.5' }), 'pN1mi', 'vulva pN1mi');
  assertEq(lnVulvaCategory({ criteria: 'Vulva', result: 'Metastatic carcinoma', largestDeposit: '3.5' }), 'pN1a', 'vulva pN1a');
  assertEq(lnVulvaCategory({ criteria: 'Vulva', result: 'Metastatic carcinoma', largestDeposit: '6' }), 'pN1b', 'vulva pN1b');
  assertEq(lnVulvaCategory({ criteria: 'Vulva', result: 'Metastatic carcinoma', largestDeposit: '1.5', extranodal: 'Present' }), 'pN1c', 'vulva pN1c');

  const itcMaxMm = assertNum(bItc.label.match(/(\d+(?:\.\d+)?)\s*mm\s*or\s*less/i), 'nodal ITC maxMm');
  const itcMaxCells = assertNum(bItc.label.match(/(\d+)\s*cells\s*or\s*fewer/i), 'nodal ITC maxCells');
  const microMatch = bMicro.label.match(/>\s*(\d+(?:\.\d+)?)\s*to\s*(\d+(?:\.\d+)?)\s*mm/i);
  if (!microMatch) throw new Error(`Failed to parse micrometastasis range from "${bMicro.label}"`);
  const macroGtMm = assertNum(bMacro.label.match(/>\s*(\d+(?:\.\d+)?)\s*mm/i), 'nodal macro gtMm');
  const eneMm = assertNum(lnEneExtent.options.join(' ').match(/(\d+(?:\.\d+)?)\s*mm\s*or\s*less/i), 'nodal ENE mm');
  const breastSnMax = assertNum(bSampling.help.match(/(\d+)\s*or\s*fewer\s*nodes/i), 'breast sentinel max nodes');
  const vulvaMinDissect = assertNum(vSampling.help.match(/fewer\s*than\s*(\d+)\s*nodes/i), 'vulva min dissection nodes');

  return {
    source: [
      'schemas/lymph_node.json',
      'generators/lymphnode.js',
      'schemas/breast_carcinoma.json',
      'schemas/vulval_carcinoma.json'
    ],
    ajcc: {
      itc: {
        name: 'Isolated tumour cells',
        lteMm: itcMaxMm,
        lteCellsPerSection: itcMaxCells,
        pN: 'pN0(i+)',
        countedAsPositive: false,
        breastFieldLabel: bItc.label,
        rule: breastRef.points[2]
      },
      micrometastasis: {
        name: 'Micrometastasis',
        gtMm: Number(microMatch[1]),
        lteMm: Number(microMatch[2]),
        gtCellsPerSection: itcMaxCells,
        pN: 'pN1mi',
        countedAsPositive: true,
        breastFieldLabel: bMicro.label,
        optionLabel: lnMetCat.optionLabels.Micrometastasis,
        rule: breastRef.points[1]
      },
      macrometastasis: {
        name: 'Macrometastasis',
        gtMm: macroGtMm,
        countedAsPositive: true,
        breastFieldLabel: bMacro.label,
        optionLabel: lnMetCat.optionLabels.Macrometastasis,
        rule: breastRef.points[0]
      }
    },
    ene: {
      statusOptions: bEne.options,
      lymphNodeStatusOptions: lnExtranodal.options,
      extentThresholdMm: eneMm,
      extentOptions: lnEneExtent.options.filter(Boolean),
      rules: eneRef.points
    },
    breast: {
      edition: BREAST_AJCC_EDITION,
      sentinelModifierMaxNodes: breastSnMax,
      treatmentEffectOptions: lnTreatment.options
    },
    melanoma: {
      edition: 'AJCC 8th edition',
      hasItcCategory: false,
      depositPrecisionMm: 0.1,
      locationOptions: lnLocation.options.filter(Boolean),
      rules: melanomaRef.points
    },
    vulva: {
      edition: VULVA_AJCC_EDITION,
      regionalNodes: vSampling.reference.intro,
      minNegativeLymphadenectomyNodes: vulvaMinDissect,
      categories: [
        { category: 'pN0(i+)', label: vItc.label, lteMm: itcMaxMm, lteCellsPerSection: itcMaxCells },
        { category: 'pN1mi', label: vMicro.label, gtMm: 0.2, lteMm: 2.0 },
        { category: 'pN1a', label: v2to5.label, gtMm: 2.0, lteMm: 5.0 },
        { category: 'pN1b', label: vOver5.label, gtMm: 5.0 },
        { category: 'pN1c', trigger: 'Extranodal extension' },
        { category: 'pN2', trigger: 'Fixed or ulcerated nodes' }
      ],
      nodeFindingsOptions: vFindings.options
    }
  };
}

/**
 * Deterministically build the han-criteria/v1 pack from schemas/*.json, generators/, and src/staging/.
 */
export async function buildCriteria({ root = ROOT } = {}) {
  const [
    breast,
    phyllodes,
    sarcoma,
    gist,
    pancreasNet,
    breastBiomarkers,
    stomachBiomarkers,
    colonHer2,
    pdl1Ihc,
    lymphNode,
    vulva
  ] = await Promise.all([
    loadSchema(root, 'breast_carcinoma'),
    loadSchema(root, 'phyllodes'),
    loadSchema(root, 'soft_tissue_sarcoma'),
    loadSchema(root, 'gist_resection'),
    loadSchema(root, 'pancreas_net'),
    loadSchema(root, 'breast_biomarkers'),
    loadSchema(root, 'stomach_biomarkers'),
    loadSchema(root, 'colon_her2'),
    loadSchema(root, 'pdl1_ihc'),
    loadSchema(root, 'lymph_node'),
    loadSchema(root, 'vulval_carcinoma')
  ]);

  return {
    schema: 'han-criteria/v1',
    source: 'signout-app',
    mitoses: buildMitosesSection({ breast, phyllodes, sarcoma, gist, pancreasNet }),
    allred: buildAllredSection({ breast }),
    her2Ihc: buildHer2IhcSection({ breast, stomachBiomarkers, colonHer2 }),
    her2DualIsh: buildHer2DualIshSection({ breastBiomarkers }),
    pdl1: buildPdl1Section({ pdl1Ihc, stomachBiomarkers }),
    nodal: buildNodalSection({ lymphNode, breast, vulva })
  };
}

export async function writeSharedPacks({ root = ROOT } = {}) {
  const outDir = path.join(root, 'assets', 'shared');
  await mkdir(outDir, { recursive: true });
  const { buildEntityCatalog } = await import('./build-entity-catalog.mjs');
  const [tokens, criteria, entities] = await Promise.all([
    buildDesignTokens({ root }),
    buildCriteria({ root }),
    buildEntityCatalog({ root })
  ]);
  const tokensPath = path.join(outDir, 'design-tokens.v1.json');
  const criteriaPath = path.join(outDir, 'criteria.v1.json');
  const entitiesPath = path.join(outDir, 'entities.v1.json');
  await Promise.all([
    writeFile(tokensPath, JSON.stringify(tokens, null, 2) + '\n', 'utf8'),
    writeFile(criteriaPath, JSON.stringify(criteria, null, 2) + '\n', 'utf8'),
    writeFile(entitiesPath, JSON.stringify(entities, null, 2) + '\n', 'utf8')
  ]);
  return { tokensPath, criteriaPath, entitiesPath, tokens, criteria, entities };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { tokensPath, criteriaPath, entitiesPath, tokens, criteria, entities } = await writeSharedPacks();
  const lightCount = Object.keys(tokens.light).length;
  const darkCount = Object.keys(tokens.dark).length;
  const criteriaKeys = Object.keys(criteria).filter((k) => k !== 'schema' && k !== 'source');
  console.log(`${tokensPath} written (${lightCount} light, ${darkCount} dark, ${tokens.organIcons.ids.length} organ icons)`);
  console.log(`${criteriaPath} written (${criteriaKeys.join(', ')})`);
  console.log(`${entitiesPath} written (${entities.templateCount} templates, ${entities.coveredTemplateCount} diagnostic, ${entities.totalEntities} entities)`);
}
