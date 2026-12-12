// Salivary gland carcinoma resection — synoptic report
// (QMH HN-Salivary gland, CAP Salivary Gland 1.0.0.0, WHO 5th edition, AJCC 9th edition).

import { deriveTNM, showNodes, showMets } from '../src/staging/index.js';
import * as S from '../src/staging/salivary.js';
import { renderSynoptic, renderDiagnosis } from '../src/synoptic.js';
import { stripDot, letteredBlockKey, checks } from './_house.js';

const num = (v) => { const n = parseFloat(String(v ?? '').trim()); return Number.isFinite(n) ? n : null; };
const int = (v) => { const n = parseInt(String(v ?? '').trim(), 10); return Number.isFinite(n) ? n : null; };
const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));
const lc1 = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : '');
const uc1 = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
const listJoin = (items) => {
  const a = items.filter(Boolean);
  if (a.length <= 1) return a.join('');
  return `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};
const lettered = (part, ctx) => new Set((ctx?.case?.parts || []).map((p) => p.label)).size > 1;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function procedureValue(v) {
  const p = v.procedure || '';
  if (!p) return 'Not specified';
  if (p === 'Other (specify)') return uc1(stripDot(v.procedureOther)) || 'Other';
  return p;
}

function siteValue(v) {
  const s = v.site || '';
  if (s === 'Other (specify)') return uc1(stripDot(v.siteOther)) || 'Other';
  return s || 'Salivary gland';
}

export function specimenName(part) {
  const v = part.values;
  const typed = stripDot(v.specimenName);
  if (typed) return uc1(typed);
  const lat = v.laterality && !/Not specified/i.test(v.laterality) ? `${v.laterality} ` : '';
  const organ = /parotid/i.test(v.site || '') ? 'parotid gland'
    : (/submandibular/i.test(v.site || '') ? 'submandibular gland'
      : (/sublingual/i.test(v.site || '') ? 'sublingual gland' : 'salivary gland'));
  return `${uc1(`${lat}${organ}`)}, ${lc1(procedureValue(v))}`;
}

export function specimens(parts) {
  return parts.map((p) => `(${p.label}) ${specimenName(p)}`).join('\n');
}

export function staging(part) { return deriveTNM(part.values, 'salivary'); }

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
  const proc = lc1(procedureValue(v));
  const dims = sizeText(v.specimenDims, 'cm');
  const bits = [`${tag}Received in formalin is a ${proc} specimen${dims ? ` measuring ${dims}` : ''}.`];
  const sz = num(v.sizeMm);
  if (sz !== null) bits.push(`Serial sectioning reveals a ${fmt(sz)} mm firm tan-white tumour within the ${lc1(siteValue(v))}.`);
  const b = int(v.blocks);
  if (b) bits.push(`Sections are submitted in ${plural(b, 'block', 'blocks')}.`);
  return bits.join(' ');
}

export function blockKey(part, ctx) { return letteredBlockKey(part, ctx, { lettered }); }

const TYPE_MORPH = {
  'Mucoepidermoid carcinoma': 'Infiltrating cystic and solid lobules composed of varying proportions of mucin-producing mucous cells, intermediate cells and polygonal epidermoid cells without overt keratin pearl formation invade the salivary parenchyma within a fibrous stroma.',
  'Adenoid cystic carcinoma, tubular / cribriform pattern': 'Infiltrating cribriform and tubular proliferations of dual outer basaloid myoepithelial cells with angulated hyperchromatic nuclei and inner cuboidal ductal cells contain basophilic mucoid pseudocysts and hyalinised eosinophilic basement membrane-like cylinders within a fibrous stroma.',
  'Adenoid cystic carcinoma, solid pattern': 'Predominantly solid sheets and lobules of hyperchromatic basaloid cells with nuclear pleomorphism, brisk mitotic activity and focal comedo-type necrosis infiltrate the salivary parenchyma alongside minor cribriform or tubular foci.',
  'Acinic cell carcinoma': 'Infiltrating solid, microcystic, papillary-cystic and follicular proliferations of serous acinar cells with uniform round eccentric nuclei and abundant amphophilic-to-basophilic cytoplasm containing coarse zymogen granules infiltrate the salivary parenchyma within a delicate fibrovascular stroma.',
  'Secretory carcinoma': 'Lobulated microcystic, tubular, papillary-cystic and solid proliferations of uniform polygonal cells with abundant eosinophilic vacuolated cytoplasm, bland oval nuclei and small nucleoli contain abundant intraluminal eosinophilic colloid-like secretions.',
  'Polymorphous adenocarcinoma, conventional': 'An infiltrative proliferation displaying diverse lobular, trabecular, tubular, fascicular and concentric whorled architectures is composed of cytologically uniform cells with pale oval, optically clear chromatin, inconspicuous nucleoli and rare mitotic figures within a variably hyalinised-to-myxoid stroma.',
  'Polymorphous adenocarcinoma, cribriform subtype': 'Multinodular cribriform and solid lobules separated by fibrous septa with peripheral clefting are composed of uniform cells with optically clear overlapping nuclei, glomeruloid papillae and low mitotic activity.',
  'Salivary duct carcinoma': 'Infiltrating ductal nests, cribriform formations and solid sheets of large pleomorphic apocrine cells with abundant eosinophilic cytoplasm, vesicular nuclei, prominent macronucleoli, brisk mitotic activity and central comedo-type necrosis invade a desmoplastic stroma.',
  'Carcinoma ex pleomorphic adenoma, intracapsular (non-invasive)': 'A malignant epithelial proliferation with marked cytological atypia and mitotic activity is confined entirely within the intact fibrous capsule of a pre-existing hyalinised and chondromyxoid pleomorphic adenoma without capsular breach.',
  'Carcinoma ex pleomorphic adenoma, minimally invasive': 'A malignant epithelial proliferation arising within a pre-existing hyalinised and chondromyxoid pleomorphic adenoma breaches the fibrous capsule with limited invasive extension into adjacent salivary parenchyma.',
  'Carcinoma ex pleomorphic adenoma, invasive': 'A widely infiltrative malignant epithelial proliferation extends well beyond the capsule of a pre-existing hyalinised and chondromyxoid pleomorphic adenoma into surrounding salivary parenchyma within a desmoplastic stroma.',
  'Epithelial-myoepithelial carcinoma': 'Infiltrating multinodular biphasic tubules are lined by an inner layer of cuboidal eosinophilic ductal cells surrounded by a prominent outer mantle of polygonal clear myoepithelial cells, accompanied by hyalinised basement membrane-like material.',
  'Hyalinising clear cell carcinoma': 'Infiltrating cords, trabeculae and small nests of polygonal clear-to-eosinophilic epithelial cells with uniform round-to-oval nuclei invade within a dual-zone densely hyalinised eosinophilic and fibrocellular stroma.',
  'Microsecretory adenocarcinoma': 'Uniformly sized microcysts lined by flattened-to-cuboidal intercalated duct-like cells with bland oval nuclei and containing basophilic intraluminal secretions infiltrate within a fibromyxoid stroma.',
  'Intraductal carcinoma': 'Cystically dilated ducts contain papillary, cribriform and solid intraductal proliferations of intercalated duct-like or apocrine epithelial cells surrounded by a peripheral myoepithelial cell layer without destructive stromal invasion.',
  'Basal cell adenocarcinoma': 'Solid, trabecular, tubular and membranous nests of dual dark peripheral palisading basaloid cells and paler central cells exhibit destructive infiltrative growth into the adjacent salivary parenchyma.',
  'Myoepithelial carcinoma': 'Multinodular infiltrative sheets and cords of epithelioid, spindled, plasmacytoid or clear malignant myoepithelial cells are set in a myxoid-to-hyalinised stroma with nuclear atypia, mitotic activity, central necrosis and destructive parenchymal invasion.',
  'Mucinous adenocarcinoma, NOS': 'Infiltrating glands, clusters and individual mucin-producing carcinoma cells are suspended within abundant pools of extracellular mucin invading the salivary parenchyma.',
  'Mucinous adenocarcinoma, intraductal papillary mucinous neoplasia subtype': 'Complex papillary and cystic proliferations lined by tall columnar mucinous epithelium with abundant extracellular mucin exhibit destructive stromal invasion.',
  'Mucinous adenocarcinoma, colloid / signet-ring subtype': 'Expansive pools of extracellular mucin contain floating clusters and individual signet-ring carcinoma cells infiltrating the salivary parenchyma.',
  'Sclerosing microcystic adenocarcinoma': 'Infiltrating bland-appearing microcysts and attenuated tubules lined by dual cuboidal ductal and flattened myoepithelial cells are embedded in a dense paucicellular sclerotic stroma.',
  'Lymphoepithelial carcinoma': 'Syncytial sheets and irregular islands of poorly differentiated epithelial cells with indistinct cell borders, vesicular nuclei and prominent nucleoli infiltrate amidst a dense reactive lymphoplasmacytic stroma.',
  'Sebaceous adenocarcinoma': 'Infiltrating nests and sheets of malignant cells with finely vacuolated lipid-rich sebaceous cytoplasm, nuclear pleomorphism and necrosis invade the salivary gland.',
  'Carcinosarcoma': 'A biphasic malignant neoplasm combines an infiltrating high-grade carcinomatous component intimately admixed with a malignant sarcomatous mesenchymal component.',
  'Sialoblastoma': 'Lobulated solid nests of primitive basaloid cells with focal ductal differentiation, peripheral palisading, mitotic activity and foci of necrosis are separated by fibrous septa.',
  'Neuroendocrine carcinoma (small cell / large cell)': 'Diffuse sheets and organoid nests of high-grade neuroendocrine cells with finely granular-to-coarse chromatin, nuclear moulding or prominent nucleoli, brisk mitotic activity and extensive geographic necrosis infiltrate the salivary parenchyma.',
  'Carcinoma, type cannot be determined': 'Infiltrating malignant epithelial neoplasm is present without definitive lineage-specific architectural features.',
  'Other histologic type not listed (specify)': 'Infiltrating malignant salivary gland neoplasm is present with parenchymal invasion.'
};

export const SAL_MARKERS = Object.freeze([
  ['DOG1', 'DOG1'],
  ['SOX10', 'SOX10'],
  ['S100', 'S100'],
  ['Pan-TRK', 'PanTRK'],
  ['GCDFP-15', 'GCDFP15'],
  ['p63', 'p63'],
  ['p40', 'p40'],
  ['Calponin', 'Calponin'],
  ['SMA', 'SMA'],
  ['CD117', 'CD117'],
  ['AR', 'AR'],
  ['HER2', 'HER2'],
  ['GATA3', 'GATA3'],
  ['CK7', 'CK7'],
  ['CK5/6', 'CK56'],
  ['AE1/AE3', 'AE1AE3'],
  ['Beta-catenin', 'BetaCatenin'],
  ['EBER ISH', 'EBERISH'],
  ['Synaptophysin', 'Synaptophysin'],
  ['Chromogranin A', 'ChromograninA'],
  ['p53', 'p53'],
  ['Ki-67', 'Ki67']
]);

const SAL_MARKER_KEYS = new Map(SAL_MARKERS);
const SAL_PROSE_NAME = {
  'Pan-TRK': 'pan-TRK',
  Calponin: 'calponin',
  'Beta-catenin': 'beta-catenin',
  Synaptophysin: 'synaptophysin',
  'Chromogranin A': 'chromogranin A'
};

export function salResultField(marker) {
  const hit = SAL_MARKERS.find(([m, k]) => m === marker || k === marker);
  return hit ? `r_sal_${hit[1]}` : '';
}

export function salivaryIhcSentence(v = {}) {
  const selected = [...new Set(arr(v.salPanel))].filter((m) => SAL_MARKER_KEYS.has(m));
  if (!selected.length) return '';

  const pos = [];
  const focal = [];
  const weak = [];
  const neg = [];
  let eberRes = '';

  for (const m of selected) {
    const fid = salResultField(m);
    const res = v[fid] || 'Positive';
    if (m === 'EBER ISH') {
      eberRes = res;
      continue;
    }
    const prose = SAL_PROSE_NAME[m] || m;
    if (res === 'Positive') pos.push(prose);
    else if (res === 'Focal / patchy positive') focal.push(prose);
    else if (res === 'Weak positive') weak.push(prose);
    else if (res === 'Negative') neg.push(prose);
  }

  const clauses = [];
  if (pos.length) clauses.push(`positive for ${listJoin(pos)}`);
  if (focal.length) clauses.push(`focally positive for ${listJoin(focal)}`);
  if (weak.length) clauses.push(`weakly positive for ${listJoin(weak)}`);
  if (neg.length) clauses.push(`negative for ${listJoin(neg)}`);

  const sentences = [];
  if (clauses.length === 1) {
    sentences.push(`On immunohistochemistry, the tumour cells are ${clauses[0]}.`);
  } else if (clauses.length === 2) {
    const sep = clauses.some((c) => c.includes(' and ')) ? ', and ' : ' and ';
    sentences.push(`On immunohistochemistry, the tumour cells are ${clauses[0]}${sep}${clauses[1]}.`);
  } else if (clauses.length >= 3) {
    sentences.push(`On immunohistochemistry, the tumour cells are ${clauses.slice(0, -1).join(', ')}, and ${clauses[clauses.length - 1]}.`);
  }

  if (eberRes) {
    const eberWord = eberRes === 'Focal / patchy positive' ? 'focally positive'
      : (eberRes === 'Weak positive' ? 'weakly positive'
        : (eberRes === 'Negative' ? 'negative' : 'positive'));
    sentences.push(`EBER in situ hybridisation is ${eberWord}.`);
  }

  return sentences.join(' ');
}

function mucinStainSentence(v = {}) {
  const m = v.mucinStain || 'Not performed';
  if (m === 'Positive (intracytoplasmic mucocytes)') {
    return 'Mucin special staining (AB-PAS / mucicarmine) demonstrates intracytoplasmic mucin within mucocytes.';
  }
  if (m === 'Positive (luminal / extracellular only)') {
    return 'Mucin special staining (AB-PAS / mucicarmine) highlights luminal and extracellular mucin only.';
  }
  if (m === 'Negative') {
    return 'Mucin special staining (AB-PAS / mucicarmine) is negative.';
  }
  return '';
}

export function histTypeName(v) {
  const t = v.histType || 'Mucoepidermoid carcinoma';
  const extra = stripDot(v.histTypeOther);
  if (/specify/i.test(t) && extra) return `${t.replace(/\s*\(specify[^)]*\)/i, '')} (${extra})`;
  return t;
}

export function histologyPara(v) {
  if (stripDot(v.histologyNotes)) return `${stripDot(v.histologyNotes)}.`;
  const gr = v.grade && !/^Not applicable|GX/.test(v.grade) ? `, ${lc1(v.grade)}` : '';
  let s = `Sections of the salivary gland show ${lc1(histTypeName(v))}${gr}.`;
  const morph = TYPE_MORPH[v.histType || ''] || '';
  const invMm = num(v.caExPaInvasionMm);
  const cap = invMm !== null ? `Invasion extends ${fmt(invMm)} mm beyond the pleomorphic adenoma capsule.` : '';
  const salIhc = salivaryIhcSentence(v);
  const mucin = mucinStainSentence(v);
  const ihc = stripDot(v.ihcText);
  for (const x of [morph, cap, salIhc, mucin, ihc ? `${uc1(ihc)}.` : '']) if (x) s += ` ${x}`;
  return s;
}

function marginItems(v) {
  const st = v.marginStatus || 'Uninvolved by invasive carcinoma';
  const items = [{ label: 'Surgical margins', value: st }];
  const d = num(v.closestMarginMm);
  const site = stripDot(v.closestMarginSite);
  if (d !== null && /uninvolved/i.test(st)) {
    items.push({ label: 'Distance to closest margin', value: `${fmt(d)} mm${site ? ` (${lc1(site)})` : ''}` });
  } else if (/involved/i.test(st) && site) {
    items.push({ label: 'Involved margin(s)', value: uc1(site) });
  }
  return items;
}

function nodeItems(v) {
  const ex = int(v.nodesExamined);
  const inv = int(v.nodesInvolved) ?? 0;
  if (ex === null || ex <= 0) return [{ label: 'Regional lymph nodes', value: 'None submitted' }];
  const items = [{ label: 'Regional lymph nodes', value: `${inv} of ${ex} involved` }];
  if (inv > 0) {
    const l = num(v.largestNodeMm);
    if (l !== null) items.push({ label: 'Largest involved lymph node', value: `${fmt(l)} mm` });
    if (v.ene) items.push({ label: 'Extranodal extension (ENE)', value: v.ene });
  }
  return items;
}

function metastasisValue(v) {
  const sites = S.m1Sites(v);
  if (sites.length) {
    const detail = stripDot(v.distantMetsOther);
    return listJoin(sites.map((s) => (s === S.METS.other ? detail || 'other site' : s)).map((s, i) => (i ? lc1(s) : s)));
  }
  const m = arr(v.distantMets);
  for (const x of [S.METS.na, S.METS.none, S.METS.cannot]) if (m.includes(x)) return x;
  return '';
}

export function synoptic(part, ctx) {
  const v = part.values;
  const item = (label, value) => (value !== '' && value !== null && value !== undefined ? { label, value } : null);
  const st = staging(part, ctx);
  const sz = num(v.sizeMm);
  const invMm = num(v.caExPaInvasionMm);

  const sections = [
    { heading: 'Specimen and tumour', items: [
      item('Procedure', procedureValue(v)),
      item('Tumour site', siteValue(v)),
      item('Laterality', v.laterality || 'Not specified'),
      item('Tumour focality', v.focality || 'Unifocal'),
      sz !== null ? item('Tumour size (greatest dimension)', `${fmt(sz)} mm`) : null
    ] },
    { heading: 'Microscopic findings', items: [
      item('Histologic type (WHO 5th)', histTypeName(v)),
      v.grade && v.grade !== 'Not applicable' ? item('Histologic grade', v.grade) : null,
      invMm !== null ? item('Extent of invasion beyond PA capsule', `${fmt(invMm)} mm`) : null,
      item('Extraparenchymal extension', v.extension || 'No evidence of extraparenchymal extension'),
      item('Lymphovascular invasion', v.lvi || 'Not identified'),
      item('Perineural invasion', v.pni || 'Not identified'),
      { label: 'Tumour histology', para: histologyPara(v) }
    ] },
    { heading: 'Margins', items: marginItems(v) },
    showNodes(st, ctx) ? { heading: 'Lymph nodes', items: nodeItems(v) } : null,
    showMets(st, ctx, metastasisValue(v)) ? { heading: 'Distant metastasis', items: [item('Distant metastasis', metastasisValue(v) || 'Not identified')] } : null,
    ctx?.options?.printPTNM ? { heading: `Pathological stage (${st.edition})`, items: [
      { label: 'pTNM', value: st.overridden ? `${st.tnm} [pathologist override; derived ${st.derived.T}/${st.derived.N}${st.derived.M !== 'M-' ? `/${st.derived.M}` : ''}${stripDot(v.tnmOverrideReason) ? ` - ${stripDot(v.tnmOverrideReason)}` : ''}]` : st.tnm }
    ] } : null,
    { heading: 'Additional findings', items: [
      arr(v.additionalFindings).length ? item('Additional pathologic findings', arr(v.additionalFindings).join('; ')) : null,
      stripDot(v.additionalNotes) ? { label: 'Additional notes', para: `${stripDot(v.additionalNotes)}.` } : null
    ] }
  ].map((s) => (s ? { ...s, items: s.items.filter(Boolean) } : null)).filter((s) => s && s.items.length);

  const heading = lettered(part, ctx) ? `(${part.label}) ${uc1(specimenName(part))}` : '';
  return renderSynoptic(sections, heading);
}

export function molecular(part, ctx) {
  const v = part?.values || {};
  const fs = v.fusionSalivary || 'Not performed';
  if (!fs || fs === 'Not performed') return '';
  const items = [{ label: 'Gene fusion / molecular study', value: fs }];
  const heading = lettered(part, ctx) ? `(${part.label})` : '';
  return renderSynoptic([{ heading: 'Molecular studies', items }], heading);
}

function headOf(name) {
  const idx = name.indexOf(',');
  return idx > 0 ? `${name.slice(0, idx).toUpperCase()}${name.slice(idx)}` : name.toUpperCase();
}

export function diagnosis(part, ctx) {
  const v = part.values;
  const head = `${lettered(part, ctx) ? `(${part.label}) ` : ''}${headOf(specimenName(part))}:`;
  const sz = num(v.sizeMm);
  const first = [histTypeName(v).toUpperCase()];
  if (v.grade && !/^Not applicable|GX/.test(v.grade)) first.push(lc1(v.grade));
  if (sz !== null) first.push(`${fmt(sz)} mm`);
  const clauses = [first.join(', ')];
  clauses.push(v.marginStatus || 'Uninvolved by invasive carcinoma');
  const ex = int(v.nodesExamined);
  const inv = int(v.nodesInvolved) ?? 0;
  if (ex !== null && ex > 0) clauses.push(`${inv} of ${ex} regional lymph node${ex === 1 ? '' : 's'} involved`);
  const st = staging(part, ctx);
  if (ctx?.options?.printPTNM && st.tnm) clauses.push(`${st.tnm} (${st.edition})`);
  return renderDiagnosis(head, clauses.map((c, i) => (i === clauses.length - 1 ? `${c}.` : c)));
}

const INTRINSIC_HIGH_GRADE = new Set([
  'Salivary duct carcinoma',
  'Adenoid cystic carcinoma, solid pattern',
  'Carcinosarcoma',
  'Neuroendocrine carcinoma (small cell / large cell)'
]);

const SAL_FUSION_EXPECTED = Object.freeze({
  'CRTC1::MAML2 or CRTC3::MAML2 fusion detected': {
    types: ['Mucoepidermoid carcinoma'],
    label: 'mucoepidermoid carcinoma'
  },
  'MYB::NFIB or MYBL1::NFIB fusion detected': {
    types: ['Adenoid cystic carcinoma, tubular / cribriform pattern', 'Adenoid cystic carcinoma, solid pattern'],
    label: 'adenoid cystic carcinoma'
  },
  'ETV6::NTRK3 or ETV6::RET fusion detected': {
    types: ['Secretory carcinoma', 'Intraductal carcinoma'],
    label: 'secretory carcinoma (or intercalated-duct intraductal carcinoma)'
  },
  'NR4A3 rearrangement / overexpression detected': {
    types: ['Acinic cell carcinoma'],
    label: 'acinic cell carcinoma'
  },
  'EWSR1::ATF1 fusion detected': {
    types: ['Hyalinising clear cell carcinoma', 'Myoepithelial carcinoma'],
    label: 'hyalinising clear cell carcinoma or clear-cell myoepithelial carcinoma'
  },
  'PRKD1 / PRKD2 / PRKD3 alteration detected': {
    types: ['Polymorphous adenocarcinoma, conventional', 'Polymorphous adenocarcinoma, cribriform subtype'],
    label: 'polymorphous adenocarcinoma'
  },
  'MEF2C::SS18 fusion detected': {
    types: ['Microsecretory adenocarcinoma'],
    label: 'microsecretory adenocarcinoma'
  },
  'PLAG1 or HMGA2 rearrangement detected': {
    types: [
      'Carcinoma ex pleomorphic adenoma, intracapsular (non-invasive)',
      'Carcinoma ex pleomorphic adenoma, minimally invasive',
      'Carcinoma ex pleomorphic adenoma, invasive',
      'Myoepithelial carcinoma',
      'Epithelial-myoepithelial carcinoma',
      'Salivary duct carcinoma',
      'Carcinosarcoma'
    ],
    label: 'carcinoma ex pleomorphic adenoma (or myoepithelial / epithelial-myoepithelial carcinoma)'
  },
  'HRAS activating mutation detected': {
    types: ['Epithelial-myoepithelial carcinoma', 'Salivary duct carcinoma', 'Intraductal carcinoma'],
    label: 'epithelial-myoepithelial carcinoma, salivary duct carcinoma or intraductal carcinoma'
  },
  'RET or NTRK fusion (intraductal carcinoma) detected': {
    types: ['Intraductal carcinoma', 'Secretory carcinoma'],
    label: 'intraductal carcinoma or secretory carcinoma'
  },
  'CTNNB1 activating mutation detected': {
    types: ['Basal cell adenocarcinoma'],
    label: 'basal cell adenocarcinoma'
  },
  'AKT1 p.E17K mutation detected': {
    types: [
      'Mucinous adenocarcinoma, NOS',
      'Mucinous adenocarcinoma, intraductal papillary mucinous neoplasia subtype',
      'Mucinous adenocarcinoma, colloid / signet-ring subtype',
      'Salivary duct carcinoma'
    ],
    label: 'salivary mucinous adenocarcinoma'
  }
});

export function validate(part, ctx) {
  const v = part.values;
  const { out, err, warn, at } = checks();
  const info = (m, f) => at('info', m, f);
  if (!v.procedure) err('Procedure not recorded.', 'procedure');
  if (!v.histType) err('Histologic type not recorded.', 'histType');
  const ex = int(v.nodesExamined);
  const inv = int(v.nodesInvolved);
  if (ex !== null && inv !== null && inv > ex) err(`Regional lymph nodes: ${inv} involved exceeds ${ex} examined.`, 'nodesInvolved');

  const panel = arr(v.salPanel);
  const markerRes = (m) => (panel.includes(m) ? (v[salResultField(m)] || 'Positive') : '');
  const isPos = (m) => ['Positive', 'Focal / patchy positive', 'Weak positive'].includes(markerRes(m));
  const isNeg = (m) => markerRes(m) === 'Negative';
  const ht = v.histType || '';

  // 1. Acinic cell carcinoma vs Secretory carcinoma discriminator check
  if (ht === 'Acinic cell carcinoma' && isNeg('DOG1') && (isPos('S100') || isPos('Pan-TRK') || isPos('GCDFP-15'))) {
    warn('Acinic cell carcinoma selected with negative DOG1 and S100 / Pan-TRK / GCDFP-15 positivity: consider WHO 5th edition Secretory carcinoma (ETV6::NTRK3 or ETV6::RET fusion).', 'histType');
  }

  // 2. Polymorphous adenocarcinoma p63 / p40 coordinate check
  if (/^Polymorphous adenocarcinoma/i.test(ht) && isPos('p40')) {
    warn('Polymorphous adenocarcinoma is characteristically p63-positive and p40-negative; p40 positivity (p63+/p40+ coordinate profile) favours adenoid cystic carcinoma, mucoepidermoid carcinoma, basal cell adenocarcinoma or myoepithelial neoplasm.', 'r_sal_p40');
  }

  // 3. Salivary duct carcinoma AR-negative check
  if (ht === 'Salivary duct carcinoma' && isNeg('AR')) {
    warn('Salivary duct carcinoma is positive for androgen receptor (AR) in > 90% of cases; AR-negative high-grade carcinoma warrants excluding high-grade mucoepidermoid carcinoma, squamous cell carcinoma or metastasis.', 'r_sal_AR');
  }

  // 4. Carcinoma ex pleomorphic adenoma capsular invasion extent checks
  const invMm = num(v.caExPaInvasionMm);
  if (ht === 'Carcinoma ex pleomorphic adenoma, intracapsular (non-invasive)' && invMm !== null && invMm > 0) {
    warn(`Intracapsular (non-invasive) carcinoma ex pleomorphic adenoma conflicts with ${fmt(invMm)} mm capsular invasion recorded; reclassify as minimally invasive or invasive if capsular breach is present.`, 'caExPaInvasionMm');
  } else if (ht === 'Carcinoma ex pleomorphic adenoma, minimally invasive' && invMm !== null && invMm > 6) {
    warn(`Invasion of ${fmt(invMm)} mm beyond the pleomorphic adenoma capsule exceeds the WHO 5th edition minimally invasive threshold (<= 4–6 mm); consider reclassifying as invasive carcinoma ex pleomorphic adenoma.`, 'caExPaInvasionMm');
  }

  // 5. Intrinsic high-grade tumour with Low grade selected
  if (INTRINSIC_HIGH_GRADE.has(ht) && v.grade === 'Low grade') {
    warn(`${ht} is intrinsically high-grade; review selected histologic grade ("Low grade").`, 'grade');
  }

  // 6. Mismatched gene fusion / molecular study vs histologic type
  const fs = v.fusionSalivary || 'Not performed';
  const expected = SAL_FUSION_EXPECTED[fs];
  if (
    expected
    && ht
    && ht !== 'Carcinoma, type cannot be determined'
    && ht !== 'Other histologic type not listed (specify)'
    && !expected.types.includes(ht)
  ) {
    warn(`${fs} does not match ${ht} (expected in ${expected.label}); review WHO 5th edition classification.`, 'fusionSalivary');
  }

  const st = staging(part, ctx);
  for (const note of st.notes || []) info(note);
  for (const l of S.referenceLines(v, st)) info(l);
  if (st.overridden && !stripDot(v.tnmOverrideReason)) warn('pTNM override has no reason.', 'tnmOverrideReason');
  return out;
}

export default { specimenName, specimens, macro, blockKey, synoptic, molecular, diagnosis, validate, staging };
