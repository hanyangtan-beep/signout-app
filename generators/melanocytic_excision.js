import { stripDot, checks } from './_house.js';
// Melanocytic lesion excision generator (WHO 5th edition spectrum: conventional & special-site naevi,
// low-/high-grade dysplastic naevi, intermediate melanocytomas, and melanoma in situ / lentigo maligna).
// Pure functions: (part, ctx) -> string.
// Clinical rules, MPATH-Dx v2.0 classes, margin cut-offs, and syndromic advisories surface strictly
// in Checks (validate()) and never in generated report prose.
// Grounding: docs/reference/melanocytic_excision-morphology.md.

const num = (v) => {
  const n = parseFloat(String(v ?? '').trim());
  return Number.isFinite(n) ? n : null;
};
const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
const lc1 = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : '');
const dash = (s) => String(s || '').replace(/[\u2013\u2014]/g, '-');
const listJoin = (items) => {
  const a = items.filter(Boolean);
  if (a.length <= 1) return a[0] || '';
  return `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};
const arr = (v) => (Array.isArray(v) ? v : []);

// ---------- entity constants ----------

export const DX_JUNCTIONAL = 'Junctional melanocytic naevus';
export const DX_COMPOUND = 'Compound melanocytic naevus';
export const DX_INTRADERMAL = 'Intradermal melanocytic naevus';
export const DX_CONGENITAL = 'Congenital-pattern melanocytic naevus';
export const DX_HALO = 'Halo naevus (Sutton naevus)';
export const DX_RECURRENT = 'Recurrent / traumatised melanocytic naevus';
export const DX_COMBINED = 'Combined melanocytic naevus';
export const DX_SPECIAL_SITE = 'Special-site melanocytic naevus';
export const DX_LENTIGINOUS = 'Lentiginous junctional melanocytic naevus';

export const DX_DYSPLASTIC_COMPOUND_LOW = 'Compound dysplastic naevus, low-grade';
export const DX_DYSPLASTIC_COMPOUND_HIGH = 'Compound dysplastic naevus, high-grade';
export const DX_DYSPLASTIC_JUNCTIONAL_LOW = 'Junctional dysplastic naevus, low-grade';
export const DX_DYSPLASTIC_JUNCTIONAL_HIGH = 'Junctional dysplastic naevus, high-grade';

export const DX_SPITZ = 'Spitz naevus';
export const DX_REED = 'Pigmented spindle cell naevus (Reed naevus)';
export const DX_AST = 'Spitz melanocytoma (atypical Spitz tumour)';
export const DX_DPN = 'WNT-activated deep penetrating melanocytoma (DPN)';
export const DX_BAP1 = 'BAP1-inactivated melanocytoma';
export const DX_BLUE_COMMON = 'Common blue naevus';
export const DX_BLUE_CELLULAR = 'Cellular blue naevus';
export const DX_BLUE_ATYPICAL = 'Atypical cellular blue naevus / melanocytoma';
export const DX_PEM = 'Pigmented epithelioid melanocytoma (PEM)';
export const DX_MELTUMP = 'Melanocytic tumour of uncertain malignant potential (MELTUMP)';

export const DX_MIS_SSM = 'Melanoma in situ, superficial spreading type';
export const DX_MIS_LM = 'Melanoma in situ, lentigo maligna type';
export const DX_MIS_ACRAL = 'Melanoma in situ, acral lentiginous type';
export const DX_ATYPICAL_PROLIF = 'Atypical junctional melanocytic proliferation – see comment';
export const DX_INVASIVE = 'Invasive melanoma – upgrade to Melanoma excision synoptic';

export const DYSPLASTIC_LOW = [DX_DYSPLASTIC_COMPOUND_LOW, DX_DYSPLASTIC_JUNCTIONAL_LOW];
export const DYSPLASTIC_HIGH = [DX_DYSPLASTIC_COMPOUND_HIGH, DX_DYSPLASTIC_JUNCTIONAL_HIGH];
export const DYSPLASTIC_ALL = [...DYSPLASTIC_LOW, ...DYSPLASTIC_HIGH];

export const BENIGN_NAEVI = [
  DX_JUNCTIONAL, DX_COMPOUND, DX_INTRADERMAL, DX_CONGENITAL,
  DX_HALO, DX_RECURRENT, DX_COMBINED, DX_SPECIAL_SITE, DX_LENTIGINOUS,
  DX_SPITZ, DX_REED, DX_BLUE_COMMON, DX_BLUE_CELLULAR
];

export const INTERMEDIATE = [DX_AST, DX_DPN, DX_BAP1, DX_BLUE_ATYPICAL, DX_PEM, DX_MELTUMP];
export const MIS_ALL = [DX_MIS_SSM, DX_MIS_LM, DX_MIS_ACRAL];

export const isInvasive = (v) => dash(v?.diagnosis) === dash(DX_INVASIVE);
export const isMis = (v) => MIS_ALL.includes(v?.diagnosis);
export const isDysplastic = (v) => DYSPLASTIC_ALL.includes(v?.diagnosis);
export const isHighGradeDysplastic = (v) => DYSPLASTIC_HIGH.includes(v?.diagnosis);
export const isIntermediate = (v) => INTERMEDIATE.includes(v?.diagnosis);
export const isBenignNaevus = (v) => BENIGN_NAEVI.includes(v?.diagnosis);
export const isDermalComponent = (v) => ![DX_JUNCTIONAL, DX_LENTIGINOUS, DX_DYSPLASTIC_JUNCTIONAL_LOW, DX_DYSPLASTIC_JUNCTIONAL_HIGH, ...MIS_ALL].includes(v?.diagnosis);

// ---------- procedure & margin schemes ----------

export const SMALL = ['Incision', 'Shave', 'Punch'];
export const procedureOf = (v) => (['Wide local excision', 'Re-excision', 'Incision', 'Shave', 'Punch'].includes(v?.procedure) ? v.procedure : 'Excision');
export const isSmall = (v) => SMALL.includes(procedureOf(v));

const PROC = {
  Excision: { word: 'excision', received: 'is an ellipse of skin', block: 'Lesion, cross-sections.' },
  'Wide local excision': { word: 'wide local excision', received: 'is a wide local excision ellipse of skin', block: 'Lesion, cross-sections.' },
  'Re-excision': { word: 're-excision', received: 'is a re-excision ellipse of skin', block: 'Scar / lesion site, cross-sections.' },
  Incision: { word: 'incision', received: 'is an incisional biopsy of skin', block: 'Incisional biopsy, all embedded.' },
  Shave: { word: 'shave', received: 'is a shave biopsy of skin', block: 'Shave biopsy, all embedded.' },
  Punch: { word: 'punch', received: 'is a punch biopsy of skin', block: 'Punch biopsy, all embedded.' }
};

export const SCHEME_UNORIENTED = 'Unoriented (radial / deep)';
export const SCHEME_CLOCK = 'Clock-face (12 / 3 / 6 / 9 / deep)';
export const SCHEME_ANATOMICAL = 'Anatomical (superior / inferior / lateral / medial / deep)';

const MARGINS_ANAT = [['Superior', 'marginSuperior'], ['Inferior', 'marginInferior'], ['Lateral', 'marginLateral'], ['Medial', 'marginMedial'], ['Deep', 'marginDeep']];
const MARGINS_CLOCK = [["12 o'clock", 'margin12'], ["3 o'clock", 'margin3'], ["6 o'clock", 'margin6'], ["9 o'clock", 'margin9'], ['Deep', 'marginDeep']];
const MARGINS_UNOR = [['Closest radial', 'marginRadial', 'Radial'], ['Deep', 'marginDeep', 'Deep']];

const hasAny = (v, ids) => ids.some((id) => String(v?.[id] ?? '').trim() !== '');

export function marginSchemeOf(v) {
  if ([SCHEME_UNORIENTED, SCHEME_CLOCK, SCHEME_ANATOMICAL].includes(v?.marginScheme)) return v.marginScheme;
  const inv = arr(v?.involvedMargins);
  if (hasAny(v, ['marginSuperior', 'marginInferior', 'marginLateral', 'marginMedial']) || inv.some((m) => ['Superior', 'Inferior', 'Lateral', 'Medial'].includes(m))) return SCHEME_ANATOMICAL;
  if (hasAny(v, ['margin12', 'margin3', 'margin6', 'margin9']) || inv.some((m) => m.includes("o'clock"))) return SCHEME_CLOCK;
  if (hasAny(v, ['marginRadial']) || inv.includes('Radial')) return SCHEME_UNORIENTED;
  if (dash(v?.orientation || '') === "Suture at 12 o'clock") return SCHEME_CLOCK;
  if (!v?.orientation || v.orientation === 'None') return SCHEME_UNORIENTED;
  return SCHEME_ANATOMICAL;
}

export function sizePhrase(raw, unit = 'cm') {
  let s = String(raw || '').trim().replace(/\s*[xX×]\s*/g, ' x ');
  if (!s) return '';
  if (!/cm|mm/i.test(s)) s += ` ${unit}`;
  return s;
}

export function sitePhrase(v) {
  const site = stripDot(v?.specimenName);
  const label = stripDot(v?.clinicalLabel);
  if (site && label) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?:^|\\s)${escaped}$`, 'i').test(site)) return site;
  }
  return [site, label].filter(Boolean).join(' ');
}

export function specimenName(part) {
  const v = part?.values || {};
  const site = sitePhrase(v);
  const proc = PROC[procedureOf(v)].word;
  return site ? `Skin, ${site}, ${proc}` : `Skin, ${proc}`;
}

// ---------- macroscopic description & block key ----------

const ORIENT = {
  'Suture at 12 o\'clock': 'A suture marks 12 o\'clock.',
  'Suture marks superior': 'A suture marks the superior margin.',
  'Short superior, long lateral': 'A short suture marks superior and a long suture marks lateral.'
};

export function macro(part, ctx) {
  if (ctx?.options?.macro === false) return '';
  const v = part?.values || {};
  const p = procedureOf(v);
  const s = [`Received in formalin ${PROC[p].received}`];
  const dims = sizePhrase(v.ellipseSize, 'cm');
  if (dims) s[0] += ` measuring ${dims}`;
  const app = v.lesionAppearance && v.lesionAppearance !== 'None specified' ? lc1(v.lesionAppearance) : '';
  const lsz = sizePhrase(v.lesionSize, 'cm');
  if (app && lsz) s[0] += ` bearing ${/^[aeiou]/i.test(app) ? 'an' : 'a'} ${app} measuring ${lsz}.`;
  else if (app) s[0] += ` bearing ${/^[aeiou]/i.test(app) ? 'an' : 'a'} ${app}.`;
  else if (lsz) s[0] += ` bearing a lesion measuring ${lsz}.`;
  else s[0] += '.';

  if (!isSmall(v)) {
    if (v.orientation === 'Other' && stripDot(v.orientationOther)) s.push(`${stripDot(v.orientationOther)}.`);
    else if (ORIENT[v.orientation]) s.push(ORIENT[v.orientation]);
    if (v.deepInked === 'Inked') s.push('The deep surface is inked.');
  }

  const blocks = Math.max(1, Math.round(num(v.blocks) ?? (isSmall(v) ? 1 : 2)));
  const bWord = blocks === 1 ? 'block' : 'blocks';
  if (isSmall(v)) {
    s.push(`All embedded in ${blocks} ${bWord}.`);
  } else if (v.sampling === 'Representative sections') {
    s.push(`The specimen is serially sliced and representative sections are submitted in ${blocks} ${bWord}.`);
  } else {
    s.push(`The specimen is serially sliced and all embedded in ${blocks} ${bWord}.`);
  }
  return `(${part.label}) ${s.join(' ')}`;
}

export function blockKey(part, ctx) {
  if (ctx?.options?.macro === false) return '';
  const v = part?.values || {};
  const blocks = Math.max(1, Math.round(num(v.blocks) ?? (isSmall(v) ? 1 : 2)));
  if (isSmall(v)) {
    const rng = blocks === 1 ? '(1)' : `(1-${blocks})`;
    return `(${part.label}) ${rng} ${PROC[procedureOf(v)].block}`;
  }
  if (blocks === 1) return `(${part.label}) (1) ${PROC[procedureOf(v)].block}`;
  if (blocks === 2) return `(${part.label}) (1-2) ${PROC[procedureOf(v)].block}`;
  const mid = blocks - 1;
  const midRng = mid === 2 ? '(2)' : `(2-${mid})`;
  return `(${part.label}) (1) Tip A. ${midRng} ${PROC[procedureOf(v)].block} (${blocks}) Tip B.`;
}

// ---------- entity microscopy paragraphs (released-report register) ----------

const ENTITY_MICRO = {
  [DX_JUNCTIONAL]: 'Sections show skin containing a well-circumscribed, symmetrical proliferation of uniform, bland melanocytes arranged in discrete, evenly spaced nests along the dermo-epidermal junction at the tips of the rete ridges. There is no dermal melanocytic component. The findings are those of a junctional melanocytic naevus.',
  [DX_COMPOUND]: 'Sections show skin containing a symmetrical, well-circumscribed compound melanocytic proliferation composed of regular nests of bland melanocytes at the dermo-epidermal junction and nested to corded naevocytes within the dermis. The dermal component shows orderly maturation with descent into the deeper dermis. The findings are those of a compound melanocytic naevus.',
  [DX_INTRADERMAL]: 'Sections show skin containing a symmetrical intradermal proliferation of bland melanocytes arranged in nests, cords and single cells that become progressively smaller and disperse into the deeper dermis with maturation. There is no junctional melanocytic component. The findings are those of an intradermal melanocytic naevus.',
  [DX_CONGENITAL]: 'Sections show skin containing a symmetrical melanocytic proliferation involving the superficial and deeper reticular dermis, arranged in interstitial single-cell and cord-like arrays between collagen bundles with periadnexal and perivascular cuffing around hair follicles and eccrine glands. The dermal melanocytes mature with descent. The findings are those of a congenital-pattern melanocytic naevus.',
  [DX_HALO]: 'Sections show skin containing a symmetrical compound melanocytic proliferation obscured by a dense, band-like lymphocytic infiltrate admixed with melanophages that surrounds and partially effaces the dermal naevocytes. Residual maturing melanocytes are identified within the dermis without cytological pleomorphism. The findings are those of a halo (Sutton) naevus.',
  [DX_RECURRENT]: 'Sections show skin containing dermal scarring with a re-epithelialised epidermis overlying a focal proliferation of mildly variable junctional and superficial dermal melanocytes confined to the zone above the dermal cicatrix, without extension beyond the lateral scar boundaries. Residual bland maturing dermal naevocytes are seen adjacent to the fibrosis. The findings are those of a recurrent / traumatised melanocytic naevus.',
  [DX_COMBINED]: 'Sections show skin containing a biphasic melanocytic proliferation composed of two distinct, well-demarcated benign melanocytic cell populations admixed within the same lesion, each retaining bland cytology and orderly architectural organisation. The findings are those of a combined melanocytic naevus.',
  [DX_SPECIAL_SITE]: 'Sections show skin containing a symmetrical melanocytic proliferation with site-associated nested and variably sized junctional architecture, focal bridging and mild junctional discohesion, overlying a bland, maturing dermal component. The findings are those of a special-site melanocytic naevus.',
  [DX_LENTIGINOUS]: 'Sections show skin with elongated, lightly hyperpigmented rete ridges containing a predominantly lentiginous proliferation of single and small nested bland melanocytes along the basal layer of the dermo-epidermal junction without confluent sheet-like growth or pagetoid ascent. The findings are those of a lentiginous junctional melanocytic naevus.',
  [DX_DYSPLASTIC_COMPOUND_LOW]: 'Sections show skin containing a compound melanocytic proliferation with junctional shouldering extending beyond the dermal component. Irregularly spaced junctional nests bridge elongated rete ridges over concentric eosinophilic and lamellar papillary dermal fibroplasia, accompanied by a patchy superficial perivascular lymphocytic infiltrate with melanophages. The junctional melanocytes show mild to moderate cytological atypia, while the dermal component matures cleanly with descent. The findings are those of a compound dysplastic naevus, low-grade.',
  [DX_DYSPLASTIC_COMPOUND_HIGH]: 'Sections show skin containing a compound melanocytic proliferation with broad junctional shouldering, frequent bridging and confluent nests along elongated rete ridges, concentric lamellar fibroplasia and a patchy lymphocytic infiltrate. The junctional melanocytes exhibit marked cytological atypia with enlarged, pleomorphic hyperchromatic nuclei and prominent nucleoli, while the dermal component shows retained maturation. The findings are those of a compound dysplastic naevus, high-grade.',
  [DX_DYSPLASTIC_JUNCTIONAL_LOW]: 'Sections show skin containing a junctional melanocytic proliferation with irregular nests bridging elongated rete ridges over concentric lamellar papillary dermal fibroplasia and a patchy superficial lymphocytic infiltrate with melanophages. The junctional melanocytes show mild to moderate cytological atypia without a dermal melanocytic component. The findings are those of a junctional dysplastic naevus, low-grade.',
  [DX_DYSPLASTIC_JUNCTIONAL_HIGH]: 'Sections show skin containing a junctional melanocytic proliferation with confluent bridging nests along elongated rete ridges, concentric lamellar fibroplasia and a superficial lymphocytic infiltrate. The junctional melanocytes show severe cytological atypia with nuclear enlargement, hyperchromasia and prominent nucleoli, with no dermal melanocytic component identified. The findings are those of a junctional dysplastic naevus, high-grade.',
  [DX_SPITZ]: 'Sections show skin containing a symmetrical, wedge-shaped compound proliferation of large spindle and epithelioid melanocytes arranged in vertically oriented nests separated from the adjacent epidermis by crescentic retraction clefts. The epidermis shows irregular hyperplasia with eosinophilic Kamino bodies at the dermo-epidermal junction. The dermal melanocytes demonstrate orderly maturation with depth and tapered borders. The findings are those of a Spitz naevus.',
  [DX_REED]: 'Sections show skin containing a well-circumscribed, symmetrical, heavily pigmented junctional to superficial compound proliferation of uniform slender spindle-shaped melanocytes arranged in vertically oriented fascicles and nests beneath an acanthotic epidermis, accompanied by prominent melanophages. The findings are those of a pigmented spindle cell naevus (Reed naevus).',
  [DX_AST]: 'Sections show skin containing a compound spindle and epithelioid melanocytic tumour with Spitzoid cytomorphology, increased architectural complexity, focal asymmetry or cellular sheet-like dermal nodules, and partial impairment of maturation with descent into the deeper dermis. The findings are those of a Spitz melanocytoma (atypical Spitz tumour).',
  [DX_DPN]: 'Sections show skin containing a wedge-shaped, deeply penetrating plexiform dermal proliferation of pigmented spindle and epithelioid melanocytes arranged in fascicles tracking along neurovascular bundles and adnexal structures into the deep reticular dermis and superficial subcutis, admixed with abundant melanophages. The findings are those of a WNT-activated deep penetrating melanocytoma.',
  [DX_BAP1]: 'Sections show skin containing a predominantly intradermal dome-shaped expansion of large epithelioid melanocytes with abundant amphophilic cytoplasm, distinct cell borders and eccentric vesicular nuclei, set beside a small peripheral rim of conventional maturing naevocytes and scattered lymphocytes. The findings are those of a BAP1-inactivated melanocytoma.',
  [DX_BLUE_COMMON]: 'Sections show skin containing a dermal proliferation of elongated, heavily pigmented dendritic and slender spindle melanocytes admixed with melanophages, coursing between thickened, sclerotic collagen bundles in the mid to superficial dermis without epidermal involvement or cytological atypia. The findings are those of a common blue naevus.',
  [DX_BLUE_CELLULAR]: 'Sections show skin containing a biphasic dermal to subcutaneous melanocytic proliferation featuring a classic dendritic blue naevus component together with circumscribed, rounded cellular lobules of plump oval to spindle melanocytes with pale cytoplasm and uniform bland nuclei arranged in a dumbbell-like deep configuration. The findings are those of a cellular blue naevus.',
  [DX_BLUE_ATYPICAL]: 'Sections show skin containing a cellular blue melanocytic tumour with increased cellularity, architectural complexity, focal cytological atypia or an expansile deep dermal to subcutaneous growth pattern beyond that of a conventional cellular blue naevus. The findings are those of an atypical cellular blue naevus / melanocytoma.',
  [DX_PEM]: 'Sections show skin containing a heavily pigmented dermal melanocytic proliferation composed of sheets, nests and short fascicles of epithelioid and dendritic melanocytes laden with coarse melanin granules, accompanied by abundant tumoral melanophages and periadnexal extension into the deep dermis. The findings are those of a pigmented epithelioid melanocytoma.',
  [DX_MELTUMP]: 'Sections show skin containing a melanocytic proliferation with overlapping architectural and cytological features precluding definitive benign classification and insufficient to establish an unequivocal diagnosis of invasive melanoma. The findings are those of a melanocytic tumour of uncertain malignant potential (MELTUMP).',
  [DX_MIS_SSM]: 'Sections show skin containing an asymmetrical, poorly circumscribed intraepidermal proliferation of atypical epithelioid melanocytes arranged in irregular confluent nests and single cells with prominent upward pagetoid scatter through all levels of the epidermis. No dermal invasive melanoma component is identified on the examined sections. The findings are those of melanoma in situ, superficial spreading type.',
  [DX_MIS_LM]: 'Sections show severely sun-damaged skin with epidermal atrophy and marked dermal solar elastosis. A contiguous lentiginous proliferation of hyperchromatic, atypical melanocytes lines the basal layer of the dermo-epidermal junction with focal nest formation and extension along the epithelium of hair follicles. No dermal invasive melanoma component is identified on the examined sections. The findings are those of melanoma in situ, lentigo maligna type.',
  [DX_MIS_ACRAL]: 'Sections show acral glabrous skin beneath a thickened compact stratum corneum containing an asymmetrical lentiginous proliferation of atypical melanocytes with prominent dendritic processes distributed singly and in irregular confluent nests along elongated rete ridges. No dermal invasive melanoma component is identified on the examined sections. The findings are those of melanoma in situ, acral lentiginous type.',
  [DX_ATYPICAL_PROLIF]: 'Sections show skin containing an atypical junctional melanocytic proliferation with focal architectural and cytological atypia that falls short of definitive melanoma in situ on the examined sections; see comment.',
  [DX_INVASIVE]: 'Sections show an invasive cutaneous melanoma; complete synoptic staging and reporting should be performed using the Melanoma excision template.'
};

function ihcSummary(v) {
  if (!v?.ihcDone) return '';
  const bits = [];
  if (v.ihcSox10 && v.ihcSox10 !== 'Not performed') bits.push(`SOX10/Melan-A: ${lc1(v.ihcSox10)}`);
  if (v.ihcPrame && v.ihcPrame !== 'Not performed') bits.push(`PRAME: ${lc1(v.ihcPrame)}`);
  if (v.ihcHmb45 && v.ihcHmb45 !== 'Not performed') bits.push(`HMB-45: ${lc1(v.ihcHmb45)}`);
  if (v.ihcP16 && v.ihcP16 !== 'Not performed') bits.push(`p16: ${lc1(v.ihcP16)}`);
  if (v.ihcKi67 && v.ihcKi67 !== 'Not performed') bits.push(`Ki-67: ${lc1(v.ihcKi67)}`);
  for (const item of arr(v.ihcSpecial)) bits.push(item);
  const notes = stripDot(v.ihcNotes);
  if (!bits.length && !notes) return '';
  const head = bits.length ? `Immunohistochemistry shows ${bits.join('; ')}.` : '';
  return [head, notes ? `${notes}.` : ''].filter(Boolean).join(' ');
}

function marginEntries(v) {
  const scheme = marginSchemeOf(v);
  const table = scheme === SCHEME_ANATOMICAL ? MARGINS_ANAT : scheme === SCHEME_CLOCK ? MARGINS_CLOCK : MARGINS_UNOR;
  const inv = new Set(arr(v.involvedMargins));
  const rows = [];
  for (const [label, id, invKey] of table) {
    const raw = String(v?.[id] ?? '').trim();
    const isInv = inv.has(invKey || label);
    if (isInv) rows.push({ label, mm: 0, text: 'involved' });
    else if (raw !== '') {
      const n = num(raw);
      rows.push({ label, mm: n, text: n !== null ? `${fmt(n)} mm` : raw });
    }
  }
  return rows;
}

function closestMargin(v) {
  const rows = marginEntries(v).filter((r) => r.mm !== null && r.mm > 0);
  if (!rows.length) return null;
  return rows.reduce((a, b) => (b.mm < a.mm ? b : a));
}

function marginMicroSentence(v) {
  const status = v?.marginStatus || 'Clear';
  if (isSmall(v)) {
    if (status === 'Involved / extends to edge') return 'The melanocytic lesion extends to the edge of the biopsy specimen.';
    if (status === 'Close') return 'The melanocytic lesion approaches close to the biopsy edge.';
    if (status === 'Cannot be assessed') return 'Margins cannot be reliably assessed in this partial biopsy.';
    return 'The melanocytic lesion appears clear of the biopsy edges on the examined sections.';
  }
  const rows = marginEntries(v);
  if (status === 'Involved / extends to edge') {
    const inv = arr(v?.involvedMargins);
    const where = inv.length ? ` at the ${listJoin(inv.map(lc1))} margin${inv.length === 1 ? '' : 's'}` : '';
    const extra = rows.length ? `\n${rows.map((r) => `- ${r.label}: ${r.text}`).join('\n')}` : '';
    return `The lesion extends to the surgical resection margin${where}.${extra}`;
  }
  if (status === 'Cannot be assessed') return 'Surgical resection margins cannot be assessed on the examined sections.';
  if (rows.length) {
    const verb = status === 'Close' ? 'Excision is complete, closely approaching the margins:' : 'Excision is complete and the margins are as follows:';
    return `${verb}\n${rows.map((r) => `- ${r.label}: ${r.text}`).join('\n')}`;
  }
  return status === 'Close' ? 'Excision is complete, closely approaching a surgical margin.' : 'Excision is complete.';
}

export function microscopy(part) {
  const v = part?.values || {};
  const dx = v.diagnosis || DX_COMPOUND;
  const body = ENTITY_MICRO[dx] || ENTITY_MICRO[DX_COMPOUND];
  if (isInvasive(v)) {
    const notes = stripDot(v.additionalNotes);
    return `(${part.label}) ${[body, notes ? `${notes}.` : ''].filter(Boolean).join(' ')}`;
  }

  const s = [body];

  if (dx === DX_COMBINED && stripDot(v.combinedSecond)) {
    s.push(`The secondary component comprises ${lc1(stripDot(v.combinedSecond))}.`);
  }
  if (dx === DX_SPECIAL_SITE && v.specialSite && v.specialSite !== 'Not specified') {
    s.push(`Site-related architectural changes correspond to the ${lc1(v.specialSite)} location.`);
  }

  const arch = [];
  if (v.symmetry && v.symmetry !== 'Not specified') arch.push(`overall silhouette is ${lc1(v.symmetry)}`);
  if (isDermalComponent(v) && v.maturation && v.maturation !== 'Not applicable') arch.push(`dermal maturation is ${lc1(v.maturation)}`);
  if (v.cytologicalAtypia && v.cytologicalAtypia !== 'Not specified') arch.push(`cytological atypia is ${lc1(v.cytologicalAtypia)}`);
  if (arch.length) s.push(`On architectural and cytological review, the ${listJoin(arch)}.`);

  if (v.pagetoidScatter && v.pagetoidScatter !== 'Absent') {
    s.push(`Pagetoid upward scatter is ${lc1(v.pagetoidScatter)}.`);
  }

  const mitRaw = String(v.dermalMitoses ?? '').trim();
  const mitN = num(mitRaw);
  if (isDermalComponent(v) && (mitRaw !== '' || v.deepMitoses === 'Present')) {
    const bits = [];
    if (mitRaw !== '') bits.push(mitN === 0 ? 'no dermal mitotic figures are identified' : `dermal mitotic count is ${mitN !== null ? fmt(mitN) : mitRaw} per mm2`);
    if (v.deepMitoses === 'Present') bits.push('deep or atypical mitotic figures are noted');
    s.push(`${bits[0] ? bits[0].charAt(0).toUpperCase() + bits[0].slice(1) : ''}${bits.length > 1 ? `, and ${bits[1]}` : ''}.`.replace(/^, and /, ''));
  }

  const extra = [];
  if (v.ulceration === 'Present') extra.push('epidermal ulceration is present');
  if (v.solarElastosis && v.solarElastosis !== 'Absent' && v.solarElastosis !== 'Not specified') extra.push(`${lc1(v.solarElastosis)} solar elastosis is present`);
  if (v.adnexalExtension === 'Present') extra.push('follicular/adnexal epithelial extension is present');
  if (v.regression === 'Present') extra.push('focal regression changes with fibrosis and melanophages are noted');
  if (v.associatedNaevus === 'Present') extra.push('an associated conventional melanocytic naevus component is present');
  if (extra.length) s.push(`${listJoin(extra).replace(/^[a-z]/, (c) => c.toUpperCase())}.`);

  const feats = arr(v.histologicFeatures);
  if (feats.length) s.push(`Additional histological features include ${listJoin(feats.map(lc1))}.`);

  const ihc = ihcSummary(v);
  if (ihc) s.push(ihc);

  if (isBenignNaevus(v) || DYSPLASTIC_LOW.includes(dx)) {
    s.push('There is no evidence of melanoma.');
  }

  s.push(marginMicroSentence(v));
  const notes = stripDot(v.additionalNotes);
  if (notes) s.push(`${notes}.`);
  return `(${part.label}) ${s.join(' ')}`;
}

// ---------- diagnosis ----------

function dxTitle(v) {
  const dx = dash(v?.diagnosis || DX_COMPOUND);
  if (isInvasive(v)) return 'INVASIVE MELANOMA - see comment';
  if (dx === dash(DX_ATYPICAL_PROLIF)) return 'ATYPICAL JUNCTIONAL MELANOCYTIC PROLIFERATION - see comment';
  if (dx === DX_COMBINED && stripDot(v.combinedSecond)) {
    return `COMBINED MELANOCYTIC NAEVUS (with ${lc1(stripDot(v.combinedSecond))})`;
  }
  if (dx === DX_SPECIAL_SITE && v.specialSite && v.specialSite !== 'Not specified') {
    return `SPECIAL-SITE MELANOCYTIC NAEVUS (${lc1(v.specialSite)})`;
  }
  return dx.toUpperCase()
    .replace(/\bDPN\b/g, 'DPN')
    .replace(/\bPEM\b/g, 'PEM')
    .replace(/\bMELTUMP\b/g, 'MELTUMP')
    .replace(/\bBAP1\b/g, 'BAP1')
    .replace(/\bWNT\b/g, 'WNT')
    .replace(/\bWITH\b/g, 'with');
}

function marginDxSuffix(v) {
  const status = v?.marginStatus || 'Clear';
  if (isInvasive(v)) return '';
  if (isSmall(v)) {
    if (status === 'Involved / extends to edge') return '; lesion extends to the edge of the biopsy';
    if (status === 'Close') return '; lesion close to the biopsy edge';
    if (status === 'Cannot be assessed') return '; margins cannot be assessed';
    return '; clear of biopsy edges';
  }
  if (status === 'Involved / extends to edge') {
    const inv = arr(v?.involvedMargins);
    return inv.length ? `; ${listJoin(inv.map(lc1))} margin${inv.length === 1 ? '' : 's'} involved` : '; margin involved';
  }
  if (status === 'Cannot be assessed') return '; margins cannot be assessed';
  const cm = closestMargin(v);
  if (cm) return `; completely excised (closest margin ${fmt(cm.mm)} mm, ${lc1(cm.label)})`;
  return status === 'Close' ? '; completely excised (close margin)' : '; completely excised';
}

export function diagnosis(part) {
  const v = part?.values || {};
  const site = sitePhrase(v);
  const proc = PROC[procedureOf(v)].word;
  const head = site ? `SKIN, ${site}, ${proc}` : `SKIN, ${proc}`;
  const tail = marginDxSuffix(v);
  return `(${part.label}) ${head} - ${dxTitle(v)}${tail}`;
}

// ---------- Checks panel (clinical rules, MPATH-Dx v2.0, cut-offs — never printed in report prose) ----------

function mpathDxInfo(dx) {
  if (BENIGN_NAEVI.includes(dx) || DYSPLASTIC_LOW.includes(dx)) {
    return 'MPATH-Dx v2.0 context: Class I (low risk) — complete excision/margin clearance generally not required unless atypia or clinical discordance warrants follow-up.';
  }
  if (DYSPLASTIC_HIGH.includes(dx) || [DX_MIS_SSM, DX_MIS_LM, DX_MIS_ACRAL].includes(dx)) {
    return 'MPATH-Dx v2.0 context: Class II (moderately atypical / melanoma in situ) — consider re-excision to achieve clear margins (typical guideline clearance: 5 mm for MIS / LM where feasible).';
  }
  if (INTERMEDIATE.includes(dx)) {
    return 'MPATH-Dx v2.0 context: Intermediate melanocytoma / uncertain potential — complete excision with clear margins and multidisciplinary correlation advised.';
  }
  return '';
}

export function validate(part) {
  const { out, at, err, warn } = checks();
  const info = (m, f) => at('info', m, f);
  const v = part?.values || {};
  const dx = v.diagnosis || DX_COMPOUND;

  if (!stripDot(v.specimenName)) {
    info('Site is blank — enter the anatomical site and laterality (e.g., "left cheek", "right back").', 'specimenName');
  }

  if (isInvasive(v)) {
    err('Invasive melanoma selected — use "Upgrade to Melanoma excision synoptic" for AJCC 8th edition pTNM staging.', 'diagnosis');
    return out;
  }

  const mpath = mpathDxInfo(dx);
  if (mpath) info(mpath, 'diagnosis');

  const mitN = num(v.dermalMitoses);
  if (isBenignNaevus(v) || DYSPLASTIC_LOW.includes(dx)) {
    if (mitN !== null && mitN >= 2) {
      warn(`Dermal mitotic rate is ${fmt(mitN)}/mm2 on a lesion classified as ${dx} — verify maturation/cytology and exclude melanoma.`, 'dermalMitoses');
    }
    if (v.deepMitoses === 'Present') {
      warn('Deep or atypical dermal mitoses present on a benign/low-grade diagnosis — exclude melanoma or intermediate melanocytoma.', 'deepMitoses');
    }
    if (v.ulceration === 'Present') {
      warn('Epidermal ulceration present — confirm trauma history and exclude melanoma.', 'ulceration');
    }
    if (v.ihcDone && /diffuse.*4\+|strong diffuse/i.test(v.ihcPrame || '')) {
      warn('Diffuse PRAME (4+) positivity on a lesion classified as benign/low-grade — reassess histology and consider molecular testing.', 'ihcPrame');
    }
    if (v.ihcDone && /loss|absent/i.test(v.ihcP16 || '')) {
      warn('Clonal/complete loss of p16 expression — review for atypical melanocytoma or melanoma.', 'ihcP16');
    }
  }

  if (isMis(v) && v.marginStatus === 'Involved / extends to edge') {
    warn('Melanoma in situ extends to a surgical margin — recommend re-excision with clinical/dermoscopic correlation.', 'marginStatus');
  } else if (isMis(v)) {
    const cm = closestMargin(v);
    if (cm && cm.mm < 5) {
      info(`Closest MIS margin is ${fmt(cm.mm)} mm (${lc1(cm.label)}); RCPath/NCCN typically recommend 5 mm clearance for MIS/LM where anatomically feasible.`, 'marginStatus');
    }
  }

  if (isSmall(v) && (isHighGradeDysplastic(v) || isIntermediate(v) || isMis(v))) {
    warn(`Partial sampling (${procedureOf(v)}) of ${dx} — occult dermal invasion cannot be excluded without complete excision.`, 'procedure');
  }

  if (dx === DX_BAP1) {
    info('BAP1-inactivated melanocytoma: consider genetic/syndromic correlation for germline BAP1 tumour predisposition syndrome if multiple, early-onset, or family history of uveal melanoma / mesothelioma / RCC.', 'diagnosis');
  } else if (dx === DX_PEM) {
    info('Pigmented epithelioid melanocytoma (PEM): rare association with Carney complex (PRKAR1A loss); discuss complete excision and sentinel node / MDT follow-up as clinically indicated.', 'diagnosis');
  } else if (dx === DX_DPN) {
    info('WNT-activated deep penetrating melanocytoma (DPN): typically driven by CTNNB1/APC alteration; confirm complete excision and absent high-grade transformation.', 'diagnosis');
  }

  if (v.marginStatus === 'Involved / extends to edge' && !isMis(v) && (isHighGradeDysplastic(v) || isIntermediate(v))) {
    warn(`${dx} involves a surgical margin — complete re-excision is recommended.`, 'marginStatus');
  }

  return out;
}

// ---------- UPGRADE_TO hand-off -> melanoma ----------

const MELANOMA_HIST_MAP = {
  [DX_MIS_SSM]: 'Melanoma in situ',
  [DX_MIS_LM]: 'Melanoma in situ',
  [DX_MIS_ACRAL]: 'Melanoma in situ'
};

export const UPGRADE_TO = {
  to: 'melanoma',
  label: 'Upgrade to Melanoma excision synoptic',
  when: (v) => isInvasive(v) || isMis(v),
  map: (v) => {
    const out = {};
    const site = stripDot(v?.specimenName);
    if (site) out.site = site.charAt(0).toUpperCase() + site.slice(1);
    const p = procedureOf(v);
    if (p === 'Wide local excision') out.procedure = 'Wide local excision';
    else if (p === 'Re-excision') out.procedure = 'Re-excision';
    else if (p === 'Excision') out.procedure = 'Excision (complete excisional biopsy)';
    if (v?.ellipseSize) out.specimenDims = v.ellipseSize;
    const lsz = num(v?.lesionSize);
    if (lsz !== null) out.lesionSizeMm = String(/mm/i.test(String(v.lesionSize)) ? lsz : Math.round(lsz * 100) / 10);
    if (v?.blocks) out.blocks = v.blocks;
    if (v?.ulceration === 'Present') out.ulceration = 'Present';
    if (MELANOMA_HIST_MAP[v?.diagnosis]) out.histType = MELANOMA_HIST_MAP[v.diagnosis];
    const ihc = ihcSummary(v);
    if (ihc) out.ihcText = ihc;
    return out;
  }
};

export default { specimenName, macro, blockKey, microscopy, diagnosis, validate, UPGRADE_TO };
