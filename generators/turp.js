import { stripDot } from './_house.js';
// Prostate chips (TURP / HoLEP / enucleation) generator. Pure functions: (part, ctx) -> string.
// Blocks produced:
//   specimens  "Prostate, chips, TURP"
//   macro      "(A) Received in formalin are multiple chips of prostatic tissue weighing 25 g in aggregate and
//               measuring 6 x 5 x 2 cm. All embedded in 8 blocks."
//   blockKey   "(A) (1-8) Prostatic chips, all embedded."
//   microscopy "(A) Sections show chips of prostatic tissue with glandular and stromal nodular hyperplasia. The
//               glands are lined by a layer of epithelial cells and basal cells. Chronic inflammatory cells are
//               present within the stroma. There is no evidence of high grade prostatic intraepithelial
//               neoplasia or malignancy."
//   diagnosis  "(A) PROSTATE, chips, TURP - NODULAR HYPERPLASIA WITH CHRONIC PROSTATITIS"
// A benign line names the hyperplasia and stops: no trailing "no evidence of malignancy" (user preference
// 2026-10-07, Phase 56). The HGPIN caveat "no evidence of invasive malignancy" stays.
// Incidental carcinoma is reported in full (Gleason score / Grade Group, % of tissue, chips involved,
// pT1a <= 5% vs pT1b > 5%) because the TURP is the staging specimen for pT1a/b disease.
// Gleason / Grade Group handling mirrors generators/prostate.js.
// Wording is protected by tests/turp.test.js — change it only deliberately.

const num = (v) => {
  const n = parseFloat(String(v ?? '').trim());
  return Number.isFinite(n) ? n : null;
};
const fmt = (n) => (Number.isInteger(n) ? String(n) : String(n).replace(/\.0+$/, ''));
const listJoin = (items) => {
  const a = items.filter(Boolean);
  if (a.length <= 1) return a[0] || '';
  return `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};
const lc1 = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : '');
const dash = (s) => String(s || '').replace(/\u2013|\u2014/g, '-');

export const CA_PRESENT = 'Present – incidental adenocarcinoma';
export const hasCarcinoma = (v) => dash(v.carcinoma) === dash(CA_PRESENT);
export const hasHgpin = (v) => /^Present/.test(v.hgpin || '');

// ---------- Gleason / Grade Group (same rules as generators/prostate.js) ----------

/** ISUP 2014 / WHO 2022 Grade Group for a primary + secondary pattern. */
export function gradeGroup(primary, secondary) {
  const p = parseInt(primary, 10);
  const s = parseInt(secondary, 10);
  if (![3, 4, 5].includes(p) || ![3, 4, 5].includes(s)) return null;
  const score = p + s;
  if (score === 6) return 1;
  if (score === 7) return p === 3 ? 2 : 3;
  if (score === 8) return 4;
  return 5;
}

/** "3+4=7 (Grade Group 2)" */
export function gleasonText(primary, secondary) {
  const gg = gradeGroup(primary, secondary);
  if (gg === null) return '';
  return `${primary}+${secondary}=${parseInt(primary, 10) + parseInt(secondary, 10)} (Grade Group ${gg})`;
}

/** pT1a when 5% or less of the resected tissue is involved, pT1b when more; null when unknown. */
export function stage(pct) {
  const n = num(pct);
  if (n === null) return null;
  return n <= 5 ? 'pT1a' : 'pT1b';
}

/** House sampling rule: up to 12 g all embedded; then one extra block per 5 g. */
export function suggestedBlocks(weightG, blocksFor12g = 8) {
  const w = num(weightG);
  if (w === null || w <= 0) return blocksFor12g;
  if (w <= 12) return blocksFor12g;
  return blocksFor12g + Math.ceil((w - 12) / 5);
}

// ---------- procedure / specimen ----------

const PROCEDURE = {
  TURP: { site: 'chips', noun: 'TURP', specimen: 'Prostate, chips, TURP' },
  HoLEP: { site: 'chips', noun: 'HoLEP', specimen: 'Prostate, chips, HoLEP' },
  'Simple prostatectomy (enucleation)': { site: 'enucleation', noun: 'simple prostatectomy', specimen: 'Prostate, enucleation, simple prostatectomy' }
};
const proc = (v) => PROCEDURE[v.procedure] || PROCEDURE.TURP;

export function specimenName(part) {
  return (part.values.specimenName || '').trim() || proc(part.values).specimen;
}

// ---------- macroscopic description ----------

/** "6x5x2" -> "6 x 5 x 2 cm"; '' when blank. */
export function sizePhrase(raw) {
  let s = String(raw || '').trim().replace(/\s*[xX×]\s*/g, ' x ');
  if (!s) return '';
  if (!/cm|mm/i.test(s)) s += ' cm';
  return s;
}

/** "25" -> "25 g"; '' when blank. */
export function weightPhrase(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/g\b/i.test(s)) return s.replace(/\s*g$/i, ' g');
  const n = num(s);
  return n === null ? '' : `${fmt(n)} g`;
}

const isRepresentative = (v) => v.sampling === 'Representative';
const blockCount = (v) => Math.max(1, Math.round(num(v.blocks) ?? 8));

export function macro(part, ctx) {
  if (ctx?.options?.macro === false) return '';
  const v = part.values;
  const desc = lc1(stripDot(v.chipsDescription)) || 'multiple chips of prostatic tissue';
  const singular = /^enucleated/i.test(desc);
  const weight = weightPhrase(v.weight);
  const size = sizePhrase(v.dimensions);
  const measures = [];
  if (weight) measures.push(`weighing ${weight}${singular ? '' : ' in aggregate'}`);
  if (size) measures.push(`measuring ${size}`);
  const s = [];
  s.push(`Received in formalin ${singular ? 'is' : 'are'} ${desc}${measures.length ? ` ${measures.join(' and ')}` : ''}.`);
  const n = blockCount(v);
  if (isRepresentative(v)) s.push(`Representative sections in ${n} block${n === 1 ? '' : 's'}.`);
  else s.push(`All embedded in ${n} block${n === 1 ? '' : 's'}.`);
  return `(${part.label}) ${s.join(' ')}`;
}

export function blockKey(part, ctx) {
  if (ctx?.options?.macro === false) return '';
  const v = part.values;
  const n = blockCount(v);
  const range = n === 1 ? '(1)' : `(1-${n})`;
  const tissue = /^enucleated/i.test(String(v.chipsDescription || '')) ? 'Prostatic tissue' : 'Prostatic chips';
  return `(${part.label}) ${range} ${tissue}, ${isRepresentative(v) ? 'representative sections' : 'all embedded'}.`;
}

// ---------- microscopy ----------

const HYPERPLASIA = {
  'Glandular and stromal': 'glandular and stromal nodular hyperplasia',
  'Predominantly stromal': 'nodular hyperplasia which is predominantly stromal',
  'Predominantly glandular': 'nodular hyperplasia which is predominantly glandular'
};

const INFLAMMATION_MICRO = {
  'Chronic prostatitis': 'Chronic inflammatory cells are present within the stroma.',
  'Acute and chronic prostatitis': 'Acute and chronic inflammatory cells are present within the stroma and glandular lumina.',
  'Granulomatous prostatitis - see comment': 'There is a granulomatous inflammatory infiltrate of epithelioid histiocytes, multinucleated giant cells and lymphocytes centred on ruptured ducts and acini; see comment.',
  'Post-BCG granulomatous prostatitis': 'Necrotising granulomatous inflammation with epithelioid histiocytes and multinucleated giant cells is present, in keeping with post-BCG granulomatous prostatitis.'
};

const TREATMENT_MICRO = {
  'Hormonal / 5-alpha reductase inhibitor effect': 'The glands show atrophic change with prominent basal cells and focal squamous metaplasia, in keeping with hormonal therapy effect.',
  'Radiotherapy effect': 'The glands show atrophy with cytological atypia and the stroma shows fibrosis and vascular hyalinisation, in keeping with radiotherapy effect.'
};

function tissueNoun(v) {
  return /^enucleated/i.test(String(v.chipsDescription || '')) ? 'enucleated prostatic tissue' : 'chips of prostatic tissue';
}

/** Format a stored pct45 value ("<5" -> "<5%", "20" -> "20%"). */
export function formatPct(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  const ineq = s.match(/^([<>])\s*(\d+(?:\.\d+)?)\s*%?$/);
  if (ineq) return `${ineq[1]}${fmt(parseFloat(ineq[2]))}%`;
  const n = num(s.replace(/%$/, ''));
  return n !== null ? `${fmt(n)}%` : '';
}

const hasPattern45 = (v) => ['4', '5'].includes(String(v.primary || '')) || ['4', '5'].includes(String(v.secondary || ''));

function idcpDiagnosisPhrase(val) {
  if (val === 'Present, IDC incorporated in grade') return 'intraductal carcinoma present (incorporated in grade)';
  if (val === 'Present, IDC not incorporated in grade') return 'intraductal carcinoma present (not incorporated in grade)';
  return '';
}

const ARCH_FEATURE = {
  'Crowded infiltrative small acini': 'crowded infiltrative small acini',
  'Fused / poorly formed glands (pattern 4)': 'fused/poorly formed glands',
  'Cribriform glands (pattern 4)': 'cribriform glands',
  'Single cells / cords / comedonecrosis (pattern 5)': 'areas of single cells, cords and comedonecrosis'
};

function carcinomaFeatureSentence(features) {
  const sel = Array.isArray(features) ? features : [];
  if (!sel.length) return '';
  const arch = sel.map((f) => ARCH_FEATURE[f]).filter(Boolean);
  const hasNucleoli = sel.includes('Prominent nucleoli and amphophilic cytoplasm');
  const hasLuminal = sel.includes('Intraluminal crystalloids / mucin');
  if (arch.length) {
    let tail = '';
    if (hasNucleoli && hasLuminal) tail = ' showing prominent nucleoli, amphophilic cytoplasm and intraluminal crystalloids/mucin';
    else if (hasNucleoli) tail = ' showing prominent nucleoli and amphophilic cytoplasm';
    else if (hasLuminal) tail = ' containing intraluminal crystalloids and mucin';
    return `The tumour comprises ${listJoin(arch)}${tail}.`;
  }
  if (hasNucleoli && hasLuminal) return 'The tumour cells show prominent nucleoli and amphophilic cytoplasm, with intraluminal crystalloids and mucin.';
  if (hasNucleoli) return 'The tumour cells show prominent nucleoli and amphophilic cytoplasm.';
  if (hasLuminal) return 'Intraluminal crystalloids and mucin are present within the malignant glands.';
  return '';
}

function ihcSentences(v) {
  const s = [];
  const sel = Array.isArray(v.ihcProstate) ? v.ihcProstate : [];
  const negBasal = [];
  if (sel.includes('p63 negative (absent basal cells)')) negBasal.push('p63');
  if (sel.includes('34betaE12 negative (absent basal cells)')) negBasal.push('34betaE12');
  const retained = sel.includes('Basal cells retained (p63 / 34betaE12 positive)');
  const amacr = sel.includes('AMACR positive');
  const clauses = [];
  if (negBasal.length) clauses.push(`absence of basal cells (${listJoin(negBasal)} negative)`);
  if (retained) clauses.push('retained basal cells (p63 and 34betaE12 positive)');
  if (amacr) clauses.push('AMACR positivity');
  if (clauses.length) s.push(`Immunohistochemistry shows ${listJoin(clauses)}.`);
  const other = stripDot(v.ihcOther);
  if (other) s.push(`${other}.`);
  return s;
}

function carcinomaSentences(v) {
  const s = [];
  const gl = gleasonText(v.primary, v.secondary);
  let line = `Infiltrating acinar adenocarcinoma is seen${gl ? `, Gleason score ${gl}` : ''}`;
  const pct = num(v.pctInvolved);
  const inv = num(v.chipsInvolved);
  const tot = num(v.chipsTotal);
  const chips = inv !== null && tot !== null ? `${fmt(inv)} of ${fmt(tot)} chips` : inv !== null ? `${fmt(inv)} chip${inv === 1 ? '' : 's'}` : '';
  if (pct !== null) line += `, involving approximately ${fmt(pct)}% of the tissue${chips ? ` (${chips})` : ''}`;
  else if (chips) line += `, involving ${chips}`;
  s.push(`${line}.`);
  const feat = carcinomaFeatureSentence(v.carcinomaFeatures);
  if (feat) s.push(feat);
  const pct45Text = hasPattern45(v) ? formatPct(v.pct45) : '';
  if (pct45Text) {
    const approx = /^[<>]/.test(pct45Text) ? '' : 'approximately ';
    s.push(`Gleason pattern 4/5 comprises ${approx}${pct45Text} of the tumour.`);
  }
  if (v.cribriform === 'Present') s.push('Cribriform pattern 4 architecture is present.');
  else if (v.cribriform === 'Absent') s.push('No cribriform pattern 4 architecture is identified.');
  if (v.idcp === 'Present, IDC incorporated in grade') {
    s.push('Intraductal carcinoma of the prostate (IDC-P) is present and is incorporated in the Gleason grade.');
  } else if (v.idcp === 'Present, IDC not incorporated in grade') {
    s.push('Intraductal carcinoma of the prostate (IDC-P) is present and is not incorporated in the Gleason grade.');
  } else if (v.idcp === 'Absent') {
    s.push('Intraductal carcinoma of the prostate (IDC-P) is not identified.');
  }
  const ext = stripDot(v.extent);
  if (ext) s.push(`The tumour is ${lc1(ext)}.`);
  s.push(v.pni === 'Present' ? 'Perineural invasion is present.' : 'Perineural invasion is not identified.');
  if (v.lvi === 'Present') s.push('Lymphovascular invasion is present.');
  else if (v.lvi === 'Not identified') s.push('Lymphovascular invasion is not identified.');
  const st = stage(v.pctInvolved);
  if (st === 'pT1a') s.push('The tumour involves 5% or less of the resected tissue (pT1a).');
  else if (st === 'pT1b') s.push('The tumour involves more than 5% of the resected tissue (pT1b).');
  return s;
}

export function microscopy(part) {
  const v = part.values;
  const s = [];
  s.push(`Sections show ${tissueNoun(v)} with ${HYPERPLASIA[v.hyperplasia] || HYPERPLASIA['Glandular and stromal']}.`);
  s.push('The glands are lined by a layer of epithelial cells and basal cells.');
  const infl = INFLAMMATION_MICRO[dash(v.inflammation)];
  if (infl) s.push(infl);
  if (v.infarction && v.infarction !== 'Absent') s.push('Areas of infarction with surrounding squamous metaplasia are present.');
  const benign = [];
  if (v.basalCellHyperplasia === 'Present') benign.push('basal cell hyperplasia');
  if (v.urothelialMetaplasia === 'Present') benign.push('transitional (urothelial) metaplasia');
  if (benign.length) s.push(`Foci of ${listJoin(benign)} are seen.`);
  if (TREATMENT_MICRO[v.treatmentEffect]) s.push(TREATMENT_MICRO[v.treatmentEffect]);
  if (hasHgpin(v)) s.push('A focus of high grade prostatic intraepithelial neoplasia is present.');
  if (hasCarcinoma(v)) {
    s.push(...carcinomaSentences(v));
    s.push(...ihcSentences(v));
  } else if (hasHgpin(v)) {
    s.push(...ihcSentences(v));
    s.push('There is no evidence of invasive malignancy.');
  } else {
    s.push('There is no evidence of high grade prostatic intraepithelial neoplasia or malignancy.');
  }
  const notes = (v.additionalNotes || '').trim();
  if (notes) s.push(notes);
  return `(${part.label}) ${s.join(' ')}`;
}

// ---------- diagnosis ----------

const INFLAMMATION_DX = {
  'Chronic prostatitis': 'CHRONIC PROSTATITIS',
  'Acute and chronic prostatitis': 'ACUTE AND CHRONIC PROSTATITIS',
  'Granulomatous prostatitis - see comment': 'GRANULOMATOUS PROSTATITIS',
  'Post-BCG granulomatous prostatitis': 'POST-BCG GRANULOMATOUS PROSTATITIS'
};

export function diagnosis(part) {
  const v = part.values;
  const p = proc(v);
  const clauses = [];
  const infl = INFLAMMATION_DX[dash(v.inflammation)];
  clauses.push(`NODULAR HYPERPLASIA${infl ? ` WITH ${infl}` : ''}`);
  if (hasCarcinoma(v)) {
    const gl = gleasonText(v.primary, v.secondary);
    let ca = `INCIDENTAL ACINAR ADENOCARCINOMA${gl ? `, Gleason score ${gl}` : ''}`;
    const pct45Text = hasPattern45(v) ? formatPct(v.pct45) : '';
    if (pct45Text) ca += `, pattern 4/5 ${pct45Text}`;
    const pct = num(v.pctInvolved);
    const st = stage(v.pctInvolved);
    if (pct !== null) ca += `, involving ${fmt(pct)}% of chips${st ? ` (${st})` : ''}`;
    else {
      const inv = num(v.chipsInvolved);
      const tot = num(v.chipsTotal);
      if (inv !== null && tot !== null) ca += `, involving ${fmt(inv)} of ${fmt(tot)} chips`;
    }
    clauses.push(ca);
    if (v.cribriform === 'Present') clauses.push('cribriform pattern 4 present');
    const idcpDx = idcpDiagnosisPhrase(v.idcp);
    if (idcpDx) clauses.push(idcpDx);
    if (v.pni === 'Present') clauses.push('perineural invasion present');
    if (v.lvi === 'Present') clauses.push('lymphovascular invasion present');
  }
  if (v.infarction && v.infarction !== 'Absent') clauses.push('infarction');
  if (hasHgpin(v)) clauses.push('focal high grade prostatic intraepithelial neoplasia');
  if (TREATMENT_MICRO[v.treatmentEffect]) clauses.push(v.treatmentEffect === 'Radiotherapy effect' ? 'radiotherapy effect' : 'hormonal therapy effect');
  if (/granulomatous/i.test(v.inflammation || '') && /see comment/i.test(v.inflammation || '')) clauses.push('see comment');
  if (!hasCarcinoma(v) && hasHgpin(v)) clauses.push('no evidence of invasive malignancy');
  return `(${part.label}) PROSTATE, ${p.site}, ${p.noun} - ${clauses.join('; ')}`;
}

// ---------- clinical QA checks (Checks panel only) ----------

/** Deterministic clinical QA checks for TURP / HoLEP (Checks panel only — never printed). */
export function validate(part) {
  const v = part.values || {};
  const issues = [];
  if (hasCarcinoma(v)) {
    const gg = gradeGroup(v.primary, v.secondary);
    if (gg === null) {
      issues.push({
        level: 'warn',
        field: !String(v.primary || '').trim() ? 'primary' : 'secondary',
        message: 'Incidental adenocarcinoma: record both primary and secondary Gleason patterns to establish Gleason score and Grade Group.'
      });
    }
    const pct = num(v.pctInvolved);
    if (pct === null) {
      issues.push({
        level: 'warn',
        field: 'pctInvolved',
        message: 'Incidental adenocarcinoma: record the estimated percentage of resected tissue involved for pT1a (≤5%) versus pT1b (>5%) staging.'
      });
    }
    if (gg === 2 || gg === 3) {
      const missingPct45 = !formatPct(v.pct45);
      const missingCrib = !v.cribriform || v.cribriform === 'Not stated';
      if (missingPct45 && missingCrib) {
        issues.push({
          level: 'info',
          field: 'pct45',
          message: `Gleason score ${v.primary}+${v.secondary}=7 (Grade Group ${gg}): consider recording percentage of Gleason pattern 4 and cribriform pattern 4 status (ISUP/WHO/CAP).`
        });
      } else if (missingPct45) {
        issues.push({
          level: 'info',
          field: 'pct45',
          message: `Gleason score ${v.primary}+${v.secondary}=7 (Grade Group ${gg}): consider recording percentage of Gleason pattern 4 (ISUP/WHO/CAP).`
        });
      } else if (missingCrib) {
        issues.push({
          level: 'info',
          field: 'cribriform',
          message: `Gleason score ${v.primary}+${v.secondary}=7 (Grade Group ${gg}): consider recording cribriform pattern 4 status (ISUP/WHO/CAP).`
        });
      }
    }
    if (isRepresentative(v) && pct !== null && pct <= 5) {
      issues.push({
        level: 'info',
        field: 'sampling',
        message: 'Representative sampling with ≤5% tumour involvement (pT1a): consider submitting the remaining prostatic chips to confirm pT1a extent and exclude higher-grade foci (CAP/RCPath).'
      });
    }
  }
  if (/granulomatous/i.test(v.inflammation || '')) {
    issues.push({
      level: 'info',
      field: 'inflammation',
      message: 'Granulomatous prostatitis: consider Ziehl-Neelsen (ZN) and GMS special stains if mycobacterial or fungal infection needs exclusion.'
    });
  }
  return issues;
}

export default { specimenName, macro, blockKey, microscopy, diagnosis, validate };
