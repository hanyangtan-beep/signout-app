// Bone tumour resection — synoptic report (QMH MS-Bone, CAP Bone Tumor Resection 4.2.0.0,
// WHO 5th edition 2020 Soft Tissue and Bone Tumours, AJCC 8th edition Chapter 38).
//
// Sources:
//   QMH Cancer Reporting Template MS-Bone:
//     https://awiloqmh.github.io/CancerReportingTemplate/MS-Bone.html
//     (saved as docs/reference/MS-Bone.html)
//   CAP Protocol for the Examination of Resection Specimens From Patients With Primary Tumors of Bone,
//     v4.2.0.0 (June 2024)
//   WHO Classification of Soft Tissue and Bone Tumours, 5th edition (2020)
//   Staging: src/staging/bone.js (AJCC 8th edition, Chapter 38: Appendicular/trunk/skull, Spine, Pelvis).
//     Stage group (appendicular/trunk/skull only) shows in Checks only, never printed.

import { deriveTNM, showNodes, showMets } from '../src/staging/index.js';
import * as S from '../src/staging/bone.js';
import { renderSynoptic, renderDiagnosis } from '../src/synoptic.js';
import { stripDot, letteredBlockKey, checks } from './_house.js';

const num = (v) => { const n = parseFloat(String(v ?? '').trim()); return Number.isFinite(n) ? n : null; };
const int = (v) => { const n = parseInt(String(v ?? '').trim(), 10); return Number.isFinite(n) ? n : null; };
const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));
const lc1 = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : '');
const uc1 = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const lcw = (s) => (/^[A-Z]{2,}|^[CTLS]\d/.test(s || '') ? s : lc1(s));
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
const listJoin = (items) => {
  const a = items.filter(Boolean);
  if (a.length <= 1) return a.join('');
  return `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};
const article = (w) => (/^[aeiou]/i.test(w || '') ? 'an' : 'a');
const lettered = (part, ctx) => new Set((ctx?.case?.parts || []).map((p) => p.label)).size > 1;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---------- specimen & procedure ----------

function procedureValue(v) {
  const p = v.procedure || '';
  if (!p) return 'Not specified';
  if (p === 'Other (specify)') return uc1(stripDot(v.procedureOther)) || 'Other';
  return p;
}

export function specimenName(part) {
  const v = part.values;
  const typed = stripDot(v.specimenName);
  if (typed) return uc1(typed);
  const site = stripDot(v.site);
  const proc = v.procedure && v.procedure !== 'Not specified' ? lc1(procedureValue(v)) : 'resection';
  return site ? `${uc1(site)}, ${proc}` : `Bone, ${proc}`;
}

export function specimens(parts) {
  return parts.map((p) => `(${p.label}) ${specimenName(p)}`).join('\n');
}

export function staging(part) { return deriveTNM(part.values, 'bone'); }

// ---------- macro ----------

function sizeText(raw, defaultUnit = 'cm') {
  let s = String(raw || '').trim().replace(/\s*[xX×]\s*/g, ' x ');
  if (!s) return '';
  if (!/cm|mm/i.test(s)) s += ` ${defaultUnit}`;
  return s;
}

export function macro(part, ctx) {
  if (ctx?.options && ctx.options.macro === false) return '';
  const v = part.values;
  const tag = lettered(part, ctx) ? `(${part.label}) ` : '';
  const site = lcw(stripDot(v.site));
  const proc = v.procedure && v.procedure !== 'Not specified' ? lc1(procedureValue(v)) : 'resection';
  const dims = sizeText(v.specimenDims, 'cm');
  const orient = stripDot(v.orientation);
  const bits = [
    `${tag}Received in formalin is ${article(proc)} ${proc} specimen${site ? ` of the ${site}` : ''}${dims ? ` measuring ${dims}` : ''}${orient ? ` (${lc1(orient)})` : ''}.`
  ];

  const cs = arr(v.cutSurface).map((x) => lc1(x));
  const td = stripDot(v.tumourDims) ? sizeText(v.tumourDims, 'mm') : (num(v.tumourSizeMm) !== null ? `${fmt(num(v.tumourSizeMm))} mm` : '');
  const desc = cs.length ? `${article(cs[0])} ${listJoin(cs)} tumour` : 'a tumour';
  if (td || cs.length) {
    bits.push(`Sectioning shows ${desc}${td ? ` measuring ${td}` : ''}.`);
  }

  if (v.cortexStatus === 'Intact cortex') bits.push('The overlying cortex is intact.');
  else if (v.cortexStatus === 'Endosteal scalloping / cortical thinning') bits.push('There is endosteal scalloping and cortical thinning.');
  else if (v.cortexStatus === 'Cortical breach without soft tissue mass') bits.push('There is focal cortical breach without a discrete soft tissue mass.');
  else if (v.cortexStatus === 'Cortical destruction with soft tissue extension') bits.push('The tumour destroys the cortex and extends into the adjacent soft tissue.');
  else if (v.cortexStatus === 'Surface lesion without medullary invasion') bits.push('The lesion is centred on the bone surface without medullary cavity invasion.');

  const mm = num(v.macroMarginMm);
  const ms = stripDot(v.macroMarginSite);
  if (mm !== null) bits.push(`Macroscopically, the tumour lies ${fmt(mm)} mm from the closest${ms ? ` (${lc1(ms)})` : ''} margin.`);

  const b = int(v.blocks);
  if (b) {
    const decal = v.decalcification && v.decalcification !== 'None' ? ` after ${lc1(v.decalcification)} decalcification` : '';
    bits.push(`Representative sections are taken in ${plural(b, 'block', 'blocks')}${decal}.`);
  }
  return bits.join(' ');
}

export function blockKey(part, ctx) { return letteredBlockKey(part, ctx, { lettered }); }

// ---------- histologic type & morphology ----------

const SPECIFY_RE = /\s*\(specify\)$/;

export function histTypeName(v) {
  const t = v.histType || '';
  if (!t) return 'Histologic type not specified';
  if (t === 'Conventional osteosarcoma' && v.osteosarcomaSubtype) {
    return `Conventional osteosarcoma (${lc1(v.osteosarcomaSubtype)} subtype)`;
  }
  const extra = stripDot(v.histTypeOther);
  if (SPECIFY_RE.test(t)) {
    const base = t.replace(SPECIFY_RE, '');
    return extra ? `${base} (${extra})` : base;
  }
  if (t === 'Cannot be determined' && extra) return `${t} (${lc1(extra)})`;
  return t;
}

// ---------- QMH immunohistochemistry panel ----------

export const BONE_MARKERS = Object.freeze([
  ['SATB2', 'SATB2'],
  ['H3.3 G34W', 'H33G34W'],
  ['Brachyury', 'Brachyury'],
  ['CD99', 'CD99'],
  ['BCOR', 'BCOR'],
  ['FLI-1', 'FLI1'],
  ['INI1', 'INI1'],
  ['SMARCA4', 'SMARCA4'],
  ['IDH1 R132H', 'IDH1R132H'],
  ['S100', 'S100'],
  ['SOX10', 'SOX10'],
  ['CD1a', 'CD1a'],
  ['ERG', 'ERG'],
  ['CD31', 'CD31'],
  ['CD34', 'CD34'],
  ['AE1/AE3', 'AE1AE3'],
  ['MNF116', 'MNF116'],
  ['MUC4', 'MUC4'],
  ['STAT6', 'STAT6'],
  ['SMA', 'SMA'],
  ['Desmin', 'Desmin'],
  ['MyoD1', 'MyoD1'],
  ['Myogenin', 'Myogenin'],
  ['Pan-TRK', 'PanTRK'],
  ['BRAF V600E', 'BRAFV600E'],
  ['Beta-catenin', 'BetaCatenin'],
  ['p53', 'p53'],
  ['Ki-67', 'Ki67']
]);

export const BONE_LOSS_MARKERS = Object.freeze(['INI1', 'SMARCA4']);

const BONE_MARKER_KEYS = new Map(BONE_MARKERS);
const BONE_PROSE_NAME = {
  Brachyury: 'brachyury',
  Desmin: 'desmin',
  Myogenin: 'myogenin',
  'Pan-TRK': 'pan-TRK',
  'Beta-catenin': 'beta-catenin'
};

export function boneResultField(marker) {
  const hit = BONE_MARKERS.find(([m, k]) => m === marker || k === marker);
  return hit ? `r_bt_${hit[1]}` : '';
}

export function boneIhcSentence(v = {}) {
  const selected = [...new Set(arr(v.bonePanel))].filter((m) => BONE_MARKER_KEYS.has(m));
  if (!selected.length) return '';
  const pos = [];
  const focal = [];
  const weak = [];
  const neg = [];
  const loss = [];
  const mosaic = [];
  const retained = [];

  for (const m of selected) {
    const fid = boneResultField(m);
    const isLossMarker = BONE_LOSS_MARKERS.includes(m);
    const res = v[fid] || (isLossMarker ? 'Loss of nuclear expression' : 'Positive');
    const prose = BONE_PROSE_NAME[m] || m;
    if (isLossMarker) {
      if (res === 'Loss of nuclear expression') loss.push(prose);
      else if (res === 'Mosaic / reduced') mosaic.push(prose);
      else if (res === 'Retained (intact nuclear)') retained.push(prose);
    } else if (res === 'Positive') {
      pos.push(prose);
    } else if (res === 'Focal / patchy positive') {
      focal.push(prose);
    } else if (res === 'Weak positive') {
      weak.push(prose);
    } else if (res === 'Negative') {
      neg.push(prose);
    }
  }

  const mainClauses = [];
  if (pos.length) mainClauses.push(`positive for ${listJoin(pos)}`);
  if (focal.length) mainClauses.push(`focally positive for ${listJoin(focal)}`);
  if (weak.length) mainClauses.push(`weakly positive for ${listJoin(weak)}`);
  if (neg.length) mainClauses.push(`negative for ${listJoin(neg)}`);

  const tailClauses = [];
  if (loss.length) tailClauses.push(`loss of nuclear ${listJoin(loss)} expression`);
  if (mosaic.length) tailClauses.push(`mosaic or reduced nuclear ${listJoin(mosaic)} expression`);
  if (retained.length) tailClauses.push(`retained nuclear ${listJoin(retained)} expression`);

  if (!mainClauses.length && !tailClauses.length) return '';
  if (!mainClauses.length) return `On immunohistochemistry, the tumour cells show ${listJoin(tailClauses)}.`;

  let mainStr = mainClauses[0];
  if (mainClauses.length === 2) {
    const sep = mainClauses.some((c) => c.includes(' and ')) ? ', and ' : ' and ';
    mainStr = `${mainClauses[0]}${sep}${mainClauses[1]}`;
  } else if (mainClauses.length >= 3) {
    mainStr = `${mainClauses.slice(0, -1).join(', ')}, and ${mainClauses[mainClauses.length - 1]}`;
  }

  return tailClauses.length
    ? `On immunohistochemistry, the tumour cells are ${mainStr}, with ${listJoin(tailClauses)}.`
    : `On immunohistochemistry, the tumour cells are ${mainStr}.`;
}

export const TYPE_MORPH = {
  'Conventional osteosarcoma': 'Proliferating pleomorphic, hyperchromatic malignant mesenchymal cells directly produce irregular lace-like and trabecular neoplastic osteoid.',
  'Telangiectatic osteosarcoma': 'Large blood-filled cystic spaces are lined by septa containing markedly atypical malignant cells with fine lace-like osteoid production.',
  'Small cell osteosarcoma': 'Sheets of uniform small round blue cells are accompanied by focal lace-like malignant osteoid deposition.',
  'Parosteal osteosarcoma': 'Well-formed parallel woven and lamellar bone trabeculae are separated by a bland, low-grade fibroblastic spindle cell stroma with minimal cytological atypia.',
  'Low-grade central osteosarcoma': 'Long anastomosing woven bone trabeculae lie within a mildly atypical, hypocellular fibroblastic spindle cell stroma permeating native lamellar bone.',
  'Osteoblastoma': 'Interconnecting trabeculae of woven bone and osteoid are rimmed by a single layer of plump, uniform osteoblasts within a richly vascularised loose fibrovascular stroma without permeation of host lamellar bone.',
  'Periosteal osteosarcoma': 'A juxtacortical lobulated proliferation shows predominant chondroblastic matrix admixed with atypical spindle cells and fine lace-like neoplastic osteoid radiating perpendicular to the cortical surface.',
  'High-grade surface osteosarcoma': 'Sheets and fascicles of markedly pleomorphic malignant mesenchymal cells arise on the outer cortical surface and directly deposit irregular lace-like neoplastic osteoid.',
  'Low-grade central osteosarcoma with high-grade transformation': 'Areas of bland fibroblastic spindle cells with anastomosing woven bone trabeculae permeating host bone transition to a cellular, mitotically active high-grade pleomorphic osteogenic sarcoma.',
  'Parosteal osteosarcoma with high-grade transformation': 'Parallel trabeculae of woven and lamellar bone in a low-grade fibroblastic stroma show juxtaposed zones of high-grade pleomorphic spindle-cell sarcoma with brisk mitotic activity.',
  'Secondary osteosarcoma (specify)': 'Markedly pleomorphic malignant mesenchymal cells directly deposit irregular lace-like neoplastic osteoid within abnormal pre-existing bone.',
  'Synovial chondromatosis': 'Discrete lobules of cellular hyaline cartilage with clustered chondrocytes embedded within synovium and subsynovial connective tissue show mild nuclear variation without permeation of native lamellar bone.',
  'Atypical cartilaginous tumour': 'Lobules of hyaline cartilage show mildly increased cellularity, binucleate chondrocytes and focal permeation of host lamellar bone without high-grade atypia or mitotic activity.',
  'Chondrosarcoma': 'Lobules of malignant hyaline cartilage show increased cellularity, nuclear atypia, binucleation and permeation of host bone trabeculae with entrapment of pre-existing bone.',
  'Chondrosarcoma, secondary (specify)': 'Lobules of malignant hyaline cartilage show increased cellularity, nuclear atypia and permeation of underlying bone arising from a pre-existing benign cartilaginous lesion.',
  'Periosteal chondrosarcoma': 'Well-demarcated lobules of moderately cellular hyaline cartilage sit on the external cortical surface with focal cortical erosion and endosteal reaction.',
  'Dedifferentiated chondrosarcoma': 'A well-differentiated cartilaginous neoplasm shows an abrupt transition to a high-grade non-cartilaginous sarcoma.',
  'Mesenchymal chondrosarcoma': 'A biphasic proliferation consists of sheets of undifferentiated small round cells intimately admixed with islands of well-differentiated hyaline cartilage and staghorn vessels.',
  'Clear cell chondrosarcoma': 'Lobules of neoplastic chondrocytes with abundant clear to pale eosinophilic cytoplasm, distinct cell borders and central round nuclei are admixed with woven bone trabeculae and osteoclast-like giant cells.',
  'Ewing sarcoma': 'Diffuse sheets of uniform small round cells with scant clear to amphophilic cytoplasm and finely stippled chromatin show minimal pleomorphism.',
  'Round cell sarcoma with EWSR1::non-ETS fusions (specify)': 'Nests, cords and sheets of round to epithelioid cells with variably abundant eosinophilic to clear cytoplasm sit within a fibrous to myxohyaline stroma.',
  'CIC-rearranged sarcoma': 'Diffuse sheets and lobules of round to ovoid cells show mild nuclear pleomorphism, vesicular chromatin, prominent nucleoli and geographic areas of necrosis within a variably myxoid stroma.',
  'Sarcoma with BCOR genetic alterations': 'Solid sheets and short fascicles of uniform round to ovoid and plump spindle cells with delicate capillary vasculature lie within a variably myxoid matrix.',
  'Sclerosing epithelioid fibrosarcoma': 'Cords, nests and single-file strands of uniform round to epithelioid cells with clear to pale eosinophilic cytoplasm are embedded within densely hyalinised, sclerotic collagenous stroma.',
  'Primary malignant giant cell tumour of bone': 'Zones of conventional osteoclast-rich giant cell tumour with uniform mononuclear stromal cells coexist directly with an overt high-grade pleomorphic mononuclear sarcoma.',
  'Secondary malignant giant cell tumour of bone': 'Sheets and fascicles of markedly atypical, mitotically active pleomorphic spindle and epithelioid sarcomatous cells infiltrate bone at the site of a previously treated giant cell tumour.',
  'Giant cell tumour of bone': 'Numerous evenly distributed large osteoclast-like multinucleated giant cells lie in a background of uniform oval to plump spindle mononuclear stromal cells.',
  'Langerhans cell histiocytosis': 'Sheets of oval Langerhans cells with pale eosinophilic cytoplasm and folded, longitudinally grooved coffee-bean nuclei are admixed with abundant eosinophils, lymphocytes, macrophages and multinucleated giant cells.',
  'Desmoplastic fibroma': 'Long sweeping fascicles of uniform, bland myofibroblastic spindle cells without hyperchromasia or atypical mitoses lie within an abundant dense collagenous stroma infiltrating bone trabeculae.',
  'Conventional chordoma': 'Lobules of cords and nests of epithelioid cells with prominent intracytoplasmic vacuoles (physaliphorous cells) lie within an abundant basophilic myxoid stroma.',
  'Poorly differentiated chordoma': 'Sheets of epithelioid to rhabdoid tumour cells with brisk mitotic activity and necrosis show characteristic loss of SMARCB1 (INI1).',
  'Dedifferentiated chordoma': 'Lobules of conventional vacuolated physaliphorous chordoma cells in myxoid stroma show an abrupt transition to a high-grade spindle and pleomorphic sarcoma.',
  'Epithelioid haemangioma': 'A lobular proliferation of well-formed capillary-sized vessels is lined by plump epithelioid endothelial cells with amphophilic cytoplasm projecting into vascular lumina, accompanied by stromal eosinophils.',
  'Pseudomyogenic haemangioendothelioma': 'Loose fascicles and sheets of plump spindle and epithelioid cells with abundant bright eosinophilic cytoplasm resembling rhabdomyoblasts are accompanied by scattered stromal neutrophils.',
  'Epithelioid haemangioendothelioma': 'Cords, strands and single epithelioid endothelial cells with eosinophilic cytoplasm and intracytoplasmic lumina lie within a distinctive basophilic myxohyaline to chondroid stroma.',
  'Angiosarcoma': 'Irregular anastomosing vasoformative channels and solid sheets are composed of markedly atypical, pleomorphic epithelioid and spindle endothelial cells with prominent nucleoli and brisk mitotic activity.',
  'Adamantinoma of long bones': 'Nests, cords and basaloid or tubular islands of epithelial cells are embedded in a bland osteofibrous stroma.',
  'Osteofibrous dysplasia-like adamantinoma': 'Predominant storiform fibro-osseous tissue with woven bone trabeculae rimmed by osteoblasts contains small scattered clusters and delicate strands of bland epithelial cells.',
  'Dedifferentiated adamantinoma': 'Islands of classic epithelial adamantinoma within osteofibrous stroma transition to a high-grade pleomorphic and spindle-cell sarcomatous component.',
  'Leiomyosarcoma of bone': 'Intersecting right-angle fascicles of eosinophilic spindle cells with blunt-ended cigar-shaped hyperchromatic nuclei show nuclear pleomorphism and mitotic activity without neoplastic osteoid or chondroid matrix.',
  'Rhabdomyosarcoma of bone (specify)': 'Sheets and fascicles of primitive round to spindle mesenchymal cells are admixed with differentiating rhabdomyoblasts showing eccentric nuclei and brightly eosinophilic cytoplasm.',
  'TK-fusion (NTRK, ALK, BRAF) tumour, primary intraosseous (specify)': 'Intersecting fascicles of monomorphic spindle cells infiltrate medullary bone around thin-walled blood vessels with perivascular and stromal hyalinisation.',
  'Undifferentiated pleomorphic sarcoma': 'Sheets and fascicles of markedly pleomorphic spindle and epithelioid cells show brisk mitotic activity without specific osteoid, cartilaginous or other line of differentiation.'
};

const KEEP_CAP_TYPE_RE = /^(?:Ewing\b|Langerhans\b|CIC\b|TK-fusion\b)/;

export function histologyPara(v) {
  if (stripDot(v.histologyNotes)) return `${stripDot(v.histologyNotes)}.`;
  const rawName = histTypeName(v);
  const what = KEEP_CAP_TYPE_RE.test(rawName) ? rawName : lc1(rawName);
  const site = lcw(stripDot(v.site));
  let s = `Sections of the ${site || 'bone'} show ${what}.`;
  const morph = TYPE_MORPH[v.histType || ''] || '';
  const panelIhc = boneIhcSentence(v);
  const ihc = stripDot(v.ihcText);
  for (const x of [morph, panelIhc, ihc ? `${uc1(ihc)}.` : '']) if (x) s += ` ${x}`;
  return s;
}

// ---------- margins ----------

export function parseMargins(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.indexOf(':');
      if (idx < 0) return { name: line, raw: '', involved: /involved|positive/i.test(line), mm: null, blocks: '' };
      const name = line.slice(0, idx).trim();
      let rest = line.slice(idx + 1).trim();
      let blocks = '';
      const bm = rest.match(/\(([^)]+)\)\s*$/);
      if (bm) {
        blocks = bm[1].trim();
        rest = rest.slice(0, bm.index).trim();
      }
      const involved = /\b(?:involved|positive)\b/i.test(rest) && !/\buninvolved\b/i.test(rest);
      const exactNum = /^(\d+(?:\.\d+)?)\s*(?:mm)?$/i.exec(rest);
      const mm = exactNum ? parseFloat(exactNum[1]) : null;
      return { name, raw: rest, involved, mm, blocks };
    });
}

function marginItems(v) {
  if (v.marginsNotAssessable === true) return [{ label: 'Surgical margins', value: 'Cannot be assessed' }];
  const parsed = parseMargins(v.marginsText);
  if (!parsed.length) return [{ label: 'Surgical margins', value: 'Not specified' }];
  const involved = parsed.filter((m) => m.involved);
  const summary = involved.length
    ? `Involved by tumour (${listJoin(involved.map((m) => lc1(m.name)))})`
    : 'Uninvolved by tumour';
  const sub = parsed.map((m) => {
    let val = m.mm !== null ? `Uninvolved, ${fmt(m.mm)} mm` : (m.raw || 'Uninvolved');
    if (m.blocks) val += ` (${m.blocks})`;
    return { label: m.name, value: val };
  });
  return [{ label: 'Surgical margins', value: summary, sub }];
}

// ---------- site, size, mitotic, treatment, nodes, mets ----------

function siteValue(v) {
  const sg = v.siteGroup || '';
  const site = stripDot(v.site);
  if (sg && sg !== S.SITE.notSpecified && site) return `${sg} (${site})`;
  return site || sg || 'Not specified';
}

function locationExtentValue(v) {
  const xs = arr(v.locationExtent);
  if (!xs.length) return '';
  if (xs.includes('Cannot be determined')) return 'Cannot be determined';
  return xs.join('; ');
}

function sizeItem(v) {
  const n = num(v.tumourSizeMm);
  const dims = stripDot(v.tumourDims);
  const mm = (s) => `${s}${/mm$/.test(s) ? '' : ' mm'}`;
  if (n !== null) {
    return {
      label: 'Tumour size',
      value: `${v.sizeAtLeast === true ? 'At least ' : ''}${fmt(n)} mm (greatest dimension)`,
      sub: dims ? [{ label: 'All dimensions', value: mm(dims) }] : []
    };
  }
  if (stripDot(v.sizeReason)) return { label: 'Tumour size', value: `Cannot be determined (${lc1(stripDot(v.sizeReason))})` };
  if (dims) return { label: 'Tumour size', value: mm(dims) };
  return null;
}

function mitoticValue(v) {
  const raw = stripDot(v.mitoticCount);
  if (!raw) return '';
  const unit = v.mitoticUnit || 'per 10 HPF';
  return /hpf|mm/i.test(raw) ? raw : `${raw} ${unit}`;
}

function necrosisValue(v) {
  const n = v.necrosis || '';
  if (!n) return '';
  const p = num(v.necrosisPct);
  if (n === 'Present' && p !== null) return `Present (${fmt(p)}%)`;
  return n;
}

function treatmentEffectValue(v) {
  const te = v.treatmentEffect || '';
  if (!te) return '';
  if (te !== 'Present') return te;
  const vp = num(v.viablePct);
  const feats = arr(v.treatmentFeatures)
    .map((f) => (f === 'Other (specify)' ? stripDot(v.treatmentFeaturesOther) : lc1(f)))
    .filter(Boolean);
  const parts = [];
  if (vp !== null) parts.push(`${fmt(vp)}% viable tumour (${fmt(Math.max(0, 100 - vp))}% treatment-related necrosis)`);
  if (feats.length) parts.push(listJoin(feats));
  return parts.length ? `Present (${parts.join('; ')})` : 'Present';
}

function nodeItems(v) {
  const ex = int(v.nodesExamined);
  const inv = int(v.nodesInvolved) ?? 0;
  if (ex === null || ex <= 0) return [{ label: 'Regional lymph nodes', value: 'None submitted' }];
  const site = stripDot(v.nodeSites);
  const items = [
    { label: 'Regional lymph nodes', value: `${inv} of ${ex} involved${site ? ` (${site})` : ''}` }
  ];
  if (inv > 0) {
    if (v.ene) items.push({ label: 'Extranodal extension (ENE)', value: v.ene });
    const dep = num(v.largestDepositMm);
    if (dep !== null) items.push({ label: 'Size of largest metastatic deposit', value: `${fmt(dep)} mm` });
    const ln = num(v.largestNodeMm);
    if (ln !== null) items.push({ label: 'Size of largest involved lymph node', value: `${fmt(ln)} mm` });
  }
  return items;
}

function metastasisValue(v) {
  const sites = S.m1Sites(v);
  if (sites.length) {
    const detail = stripDot(v.distantMetsOther);
    const list = listJoin(sites.map((s) => (s === S.METS.other ? detail || 'other site' : s)).map((s, i) => (i ? lcw(s) : s)));
    return detail && !sites.includes(S.METS.other) ? `${list} (${detail})` : list;
  }
  const m = arr(v.distantMets);
  for (const x of [S.METS.na, S.METS.none, S.METS.cannot]) if (m.includes(x)) return x;
  return '';
}

function preresectionValue(v) {
  const xs = arr(v.preresection);
  if (!xs.length) return '';
  return xs.join('; ');
}

// ---------- synoptic ----------

export function synoptic(part, ctx) {
  const v = part.values;
  const item = (label, value) => (value !== '' && value !== null && value !== undefined ? { label, value } : null);
  const st = staging(part, ctx);

  const sections = [
    { heading: 'Specimen and tumour', items: [
      item('Procedure', procedureValue(v)),
      item('Tumour site', siteValue(v)),
      item('Tumour location and extent', locationExtentValue(v)),
      sizeItem(v),
      v.siteGroup === S.SITE.appendicular && v.discontinuous === true ? item('Discontinuous tumours (skip metastases)', 'Present in primary bone site') : null,
      v.siteGroup === S.SITE.spine && v.spineExtent ? item('Vertebral extent', v.spineExtent) : null,
      v.siteGroup === S.SITE.pelvis && v.pelvisExtent ? item('Pelvic extent', v.pelvisExtent) : null
    ] },
    { heading: 'Microscopic findings', items: [
      item('Histologic type', histTypeName(v)),
      item('Histologic grade', v.histGrade || ''),
      item('Mitotic rate', mitoticValue(v)),
      item('Necrosis (in absence of neoadjuvant therapy)', necrosisValue(v)),
      item('Treatment effect', treatmentEffectValue(v)),
      item('Lymphovascular invasion', v.lvi || 'Not identified'),
      item('Perineural invasion', v.pni || 'Not identified'),
      { label: 'Tumour histology', para: histologyPara(v) }
    ] },
    { heading: 'Margins', items: marginItems(v) },
    showNodes(st, ctx) ? { heading: 'Lymph nodes', items: nodeItems(v) } : null,
    showMets(st, ctx, metastasisValue(v)) ? { heading: 'Distant metastasis', items: [item('Distant metastasis', metastasisValue(v) || 'Not identified')] } : null,
    ctx?.options?.printPTNM && !S.isNotStaged(v) ? { heading: `Pathological stage (${st.edition})`, items: [
      { label: 'pTNM', value: st.overridden ? `${st.tnm} [pathologist override; derived ${st.derived.T}/${st.derived.N}${st.derived.M !== 'M-' ? `/${st.derived.M}` : ''}${stripDot(v.tnmOverrideReason) ? ` - ${stripDot(v.tnmOverrideReason)}` : ''}]` : st.tnm }
    ] } : null,
    { heading: 'Additional findings', items: [
      item('Preresection treatment', preresectionValue(v)),
      item('Other pathologic findings', uc1(stripDot(v.otherFindings))),
      stripDot(v.additionalNotes) ? { label: 'Additional notes', para: `${stripDot(v.additionalNotes)}.` } : null
    ] }
  ].map((s) => (s ? { ...s, items: s.items.filter(Boolean) } : null)).filter((s) => s && s.items.length);

  const heading = lettered(part, ctx) ? `(${part.label}) ${uc1(specimenName(part))}` : '';
  return renderSynoptic(sections, heading);
}

// ---------- molecular findings ----------

export function molecular(part) {
  const v = part.values;
  const items = [];
  if (v.ewsr1 && v.ewsr1 !== 'Not performed') items.push({ label: 'EWSR1 rearrangement', value: v.ewsr1 });
  if (v.mdm2 && v.mdm2 !== 'Not performed') items.push({ label: 'MDM2 amplification (FISH)', value: v.mdm2 });
  if (v.idh && v.idh !== 'Not performed') items.push({ label: 'IDH1 / IDH2', value: v.idh });
  if (v.fusionBone && v.fusionBone !== 'Not performed') items.push({ label: 'Gene fusion / mutation study', value: v.fusionBone });
  if (stripDot(v.molecularOther)) items.push({ label: 'Other molecular studies', value: uc1(stripDot(v.molecularOther)) });
  if (!items.length) return '';
  return renderSynoptic([{ heading: 'Molecular studies', items }], '');
}

// ---------- diagnosis ----------

function dxType(v) {
  const name = histTypeName(v) || 'BONE TUMOUR';
  const c = name.indexOf(' (');
  return c > 0 ? `${name.slice(0, c).toUpperCase()}${name.slice(c)}` : name.toUpperCase();
}

function headOf(name) {
  const idx = name.indexOf(',');
  return idx > 0 ? `${name.slice(0, idx).toUpperCase()}${name.slice(idx)}` : name.toUpperCase();
}

export function diagnosis(part, ctx) {
  const v = part.values;
  const head = `${lettered(part, ctx) ? `(${part.label}) ` : ''}${headOf(specimenName(part))}:`;
  const s = num(v.tumourSizeMm);
  const typeBits = [dxType(v)];
  const g = S.gradeCode(v);
  if (g && ['G1', 'G2', 'G3'].includes(g)) typeBits.push(`grade ${g.slice(1)}`);
  if (s !== null) typeBits.push(`${v.sizeAtLeast === true ? 'at least ' : ''}${fmt(s)} mm`);
  const clauses = [typeBits.join(', ')];

  if (v.treatmentEffect === 'Present') {
    const vp = num(v.viablePct);
    if (vp !== null) clauses.push(`treatment effect present (${fmt(Math.max(0, 100 - vp))}% necrosis / ${fmt(vp)}% viable tumour)`);
    else clauses.push('treatment effect present');
  }

  if (v.marginsNotAssessable === true) {
    clauses.push('Surgical margins cannot be assessed');
  } else {
    const parsed = parseMargins(v.marginsText);
    const involved = parsed.filter((m) => m.involved);
    if (involved.length) {
      clauses.push(`Surgical margin involved by tumour (${listJoin(involved.map((m) => lc1(m.name)))})`);
    } else if (parsed.length) {
      const nums = parsed.filter((m) => m.mm !== null).sort((a, b) => a.mm - b.mm);
      clauses.push(nums.length ? `Margins clear (closest ${fmt(nums[0].mm)} mm, ${lc1(nums[0].name)})` : 'Margins clear');
    }
  }

  const ex = int(v.nodesExamined);
  const inv = int(v.nodesInvolved) ?? 0;
  if (ex !== null && ex > 0) {
    let np = `${inv} of ${ex} regional lymph node${ex === 1 ? '' : 's'} involved`;
    if (inv > 0 && v.ene === 'Present') np += '; extranodal extension present';
    clauses.push(np);
  }

  const st = staging(part, ctx);
  if (ctx?.options?.printPTNM && !S.isNotStaged(v) && st.tnm) {
    clauses.push(`${st.tnm} (${st.edition})`);
  }

  return renderDiagnosis(head, clauses.map((c, i) => (i === clauses.length - 1 ? `${c}.` : c)));
}

// ---------- checks ----------

export const HIGH_GRADE_BY_DEF = new Set([
  'Conventional osteosarcoma',
  'Telangiectatic osteosarcoma',
  'Small cell osteosarcoma',
  'High-grade surface osteosarcoma',
  'Low-grade central osteosarcoma with high-grade transformation',
  'Parosteal osteosarcoma with high-grade transformation',
  'Dedifferentiated chondrosarcoma',
  'Mesenchymal chondrosarcoma',
  'Ewing sarcoma',
  'CIC-rearranged sarcoma',
  'Sarcoma with BCOR genetic alterations',
  'Primary malignant giant cell tumour of bone',
  'Secondary malignant giant cell tumour of bone',
  'Poorly differentiated chordoma',
  'Dedifferentiated chordoma',
  'Angiosarcoma',
  'Dedifferentiated adamantinoma',
  'Undifferentiated pleomorphic sarcoma'
]);

export function validate(part, ctx) {
  const v = part.values;
  const { out, err, warn, at } = checks();
  const info = (m, f) => at('info', m, f);

  if (!v.procedure) err('Procedure not recorded.', 'procedure');
  if (!v.histType) err('Histologic type not recorded.', 'histType');

  const size = num(v.tumourSizeMm);
  if (size === null && !stripDot(v.sizeReason) && !v.noPrimary && !S.isNotStaged(v)) {
    warn('Tumour greatest dimension not recorded.', 'tumourSizeMm');
  }

  // Grade consistency checks:
  const g = S.gradeCode(v);
  if (!S.isNotStaged(v) && !v.histGrade) {
    warn('Histologic grade not recorded (required for AJCC 8th edition bone sarcoma stage grouping).', 'histGrade');
  }
  if (HIGH_GRADE_BY_DEF.has(v.histType || '') && g === 'G1') {
    warn(`${v.histType} is high grade by definition (typically G3), but G1 is selected.`, 'histGrade');
  }
  if (['Parosteal osteosarcoma', 'Low-grade central osteosarcoma'].includes(v.histType || '') && (g === 'G2' || g === 'G3')) {
    warn(`${v.histType} is low grade (G1); if high-grade dedifferentiation is present, select the high-grade transformation option.`, 'histType');
  }

  // Surrogate IHC & molecular contradiction checks (fire ONLY when panel / FISH / fusion findings are recorded):
  const t = v.histType || '';
  const panel = arr(v.bonePanel);
  const ihcRes = (m) => {
    if (!panel.includes(m)) return '';
    const fid = boneResultField(m);
    return v[fid] || (BONE_LOSS_MARKERS.includes(m) ? 'Loss of nuclear expression' : 'Positive');
  };
  const isPos = (m) => ['Positive', 'Focal / patchy positive', 'Weak positive'].includes(ihcRes(m));
  const fusion = v.fusionBone || 'Not performed';

  if (['Giant cell tumour of bone', 'Primary malignant giant cell tumour of bone', 'Secondary malignant giant cell tumour of bone'].includes(t)) {
    if (ihcRes('H3.3 G34W') === 'Negative' && fusion !== 'H3-3A (H3F3A) p.G34W / G34 mutation detected') {
      warn(`${t} with negative H3.3 G34W: check for primary aneurysmal bone cyst (USP6 rearrangement), chondroblastoma, brown tumour of hyperparathyroidism, giant-cell-rich osteosarcoma or rare non-G34W H3-3A variant.`, 'r_bt_H33G34W');
    }
    if (fusion === 'USP6 rearrangement detected') {
      warn(`USP6 rearrangement detected with ${t}: USP6 rearrangement favours primary aneurysmal bone cyst rather than giant cell tumour of bone.`, 'fusionBone');
    }
  }

  if (['Conventional chordoma', 'Poorly differentiated chordoma', 'Dedifferentiated chordoma'].includes(t) && ihcRes('Brachyury') === 'Negative') {
    warn(`${t} with negative brachyury: confirm notochordal lineage and exclude chondrosarcoma, metastatic carcinoma or myoepithelial tumour.`, 'r_bt_Brachyury');
  }
  if (t === 'Poorly differentiated chordoma' && ihcRes('INI1') === 'Retained (intact nuclear)') {
    warn('Poorly differentiated chordoma with retained nuclear INI1 (SMARCB1): poorly differentiated chordoma is characterised by SMARCB1 (INI1) loss; reconsider conventional chordoma or non-notochordal mimic.', 'r_bt_INI1');
  }

  if (['Parosteal osteosarcoma', 'Parosteal osteosarcoma with high-grade transformation', 'Low-grade central osteosarcoma', 'Low-grade central osteosarcoma with high-grade transformation'].includes(t)) {
    if (v.mdm2 === 'No amplification detected') {
      warn(`${t} with no MDM2 amplification detected: consider fibrous dysplasia (GNAS mutation), osteoblastoma (FOS/FOSB rearrangement) or benign fibro-osseous mimic.`, 'mdm2');
    }
    if (fusion === 'GNAS activating mutation detected') {
      warn(`${t} with GNAS activating mutation: GNAS mutation supports fibrous dysplasia rather than low-grade osteosarcoma.`, 'fusionBone');
    }
  }

  if (t === 'Ewing sarcoma') {
    if (ihcRes('CD99') === 'Negative') {
      warn('Ewing sarcoma with negative CD99: classic Ewing sarcoma shows diffuse membranous CD99; consider CIC-rearranged sarcoma, BCOR-altered sarcoma, small cell osteosarcoma or lymphoma.', 'r_bt_CD99');
    }
    if (v.ewsr1 === 'No EWSR1 rearrangement detected') {
      warn('Ewing sarcoma with no EWSR1 rearrangement detected: consider CIC-rearranged sarcoma, BCOR-altered sarcoma, FUS::ERG Ewing sarcoma or mesenchymal chondrosarcoma.', 'ewsr1');
    }
    if (['CIC::DUX4 rearrangement detected', 'BCOR::CCNB3 or BCOR alteration detected', 'EWSR1::NFATC2 or FUS::NFATC2 fusion detected', 'HEY1::NCOA2 fusion detected'].includes(fusion)) {
      warn(`Ewing sarcoma selected with ${fusion}: WHO 5th edition classifies CIC, BCOR, EWSR1::non-ETS and HEY1::NCOA2 sarcomas as distinct entities.`, 'fusionBone');
    }
  }

  if (t === 'Sclerosing epithelioid fibrosarcoma' && ihcRes('MUC4') === 'Negative') {
    warn('Sclerosing epithelioid fibrosarcoma with negative MUC4: confirm EWSR1::CREB3L1 / FUS::CREB3L2 rearrangement and exclude osteosarcoma or metastatic carcinoma.', 'r_bt_MUC4');
  }

  if (['Adamantinoma of long bones', 'Osteofibrous dysplasia-like adamantinoma', 'Dedifferentiated adamantinoma'].includes(t)) {
    const anyCkNeg = ihcRes('AE1/AE3') === 'Negative' || ihcRes('MNF116') === 'Negative';
    const anyCkPos = isPos('AE1/AE3') || isPos('MNF116');
    if (anyCkNeg && !anyCkPos) {
      warn(`${t} with negative pan-cytokeratin (AE1/AE3 / MNF116): epithelial cells in adamantinoma are cytokeratin positive; exclude osteofibrous dysplasia or fibrous dysplasia.`, ihcRes('AE1/AE3') === 'Negative' ? 'r_bt_AE1AE3' : 'r_bt_MNF116');
    }
  }

  // Treatment effect vs preresection therapy:
  const pre = arr(v.preresection);
  const hadTherapy = pre.some((x) => ['Chemotherapy performed', 'Radiation therapy performed', 'Therapy performed, type not specified'].includes(x));
  if (hadTherapy && v.treatmentEffect === 'No known presurgical therapy') {
    warn('Preresection therapy is recorded, but Treatment effect is set to "No known presurgical therapy".', 'treatmentEffect');
  }
  if (v.treatmentEffect === 'Present') {
    const vp = num(v.viablePct);
    if (vp === null) {
      info('Treatment effect present: record percentage of viable tumour (or treatment-related necrosis).', 'viablePct');
    } else if (/osteosarcoma/i.test(v.histType || '')) {
      const nec = Math.max(0, 100 - vp);
      info(`Osteosarcoma histological response: ${fmt(nec)}% necrosis (${nec >= 90 ? 'good response, >= 90% necrosis' : 'poor response, < 90% necrosis'}).`, 'viablePct');
    }
  }

  // Nodes:
  const ex = int(v.nodesExamined);
  const inv = int(v.nodesInvolved);
  if (ex !== null && inv !== null && inv > ex) {
    err(`Regional lymph nodes: ${inv} involved exceeds ${ex} examined.`, 'nodesInvolved');
  }
  if (inv !== null && inv > 0 && !v.ene) {
    info('Positive lymph nodes recorded: extranodal extension (ENE) not recorded.', 'ene');
  }

  // Staging notes & reference stage group (Checks only):
  const st = staging(part, ctx);
  for (const note of st.notes || []) info(note);
  for (const l of S.referenceLines(v, st)) info(l);
  if (st.overridden && !stripDot(v.tnmOverrideReason)) warn('pTNM override has no reason.', 'tnmOverrideReason');

  return out;
}

export default { specimenName, specimens, macro, blockKey, synoptic, molecular, diagnosis, validate, staging };
