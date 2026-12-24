// IBD biopsy series generator. Pure functions: (part, ctx) -> string.
// Per-site chronicity / activity classification, optional Nancy index, microscopic colitis
// and mimic patterns, CMV/TB/dysplasia work-up, auto-suggested snippets, Checks panel, and a
// case summary describing distribution and the favoured IBD pattern.
// Grounding: docs/reference/ibd_biopsy-morphology.md (ECCO/ESP 2020, Nancy index 2017,
// SCENIC 2015, BSG 2025, Choi non-conventional dysplasia, European Microscopic Colitis 2021).
// Wording is protected by tests/phase3.test.js and tests/ibd_biopsy.test.js.

import { stripDot, checks } from './_house.js';

const low = (v) => String(v || '').trim().toLowerCase();
const num = (v) => {
  const n = Number(String(v ?? '').trim());
  return Number.isInteger(n) && n > 0 ? n : null;
};

export const COLON_ORDER = ['Caecum', 'Ascending colon', 'Hepatic flexure', 'Transverse colon', 'Splenic flexure', 'Descending colon', 'Sigmoid colon', 'Rectosigmoid', 'Rectum'];
const ILEAL_SITES = ['Terminal ileum', 'Ileocaecal valve', 'Ileal pouch'];
const PROXIMAL_PANETH_NORMAL = ['Terminal ileum', 'Ileocaecal valve', 'Caecum', 'Ascending colon'];
const MICROSCOPIC_PATTERNS = ['Collagenous colitis', 'Lymphocytic colitis', 'Incomplete microscopic colitis'];
const INCIDENTAL_PATTERNS = ['Melanosis coli', 'Intestinal spirochaetosis'];
const NON_CONVENTIONAL_SUBTYPES = ['Hypermucinous', 'Goblet cell deficient', 'Crypt cell', 'Serrated (SSL-like / TSA-like / NOS)'];

const DYSPLASIA_RANK = {
  'No dysplasia': 0,
  'Indefinite for dysplasia': 1,
  'Low grade dysplasia': 2,
  'High grade dysplasia': 3,
  'Invasive adenocarcinoma': 4
};

const TREATED_HISTORY_RE = /\b(?:enema|suppositor\w*|topical|treated\s+(?:UC|ulcerative\s+colitis|IBD)|infliximab|vedolizumab|adalimumab|ustekinumab|tofacitinib|upadacitinib|mesalazine|mesalamine|5-?ASA|pentasa|asacol|salofalk|budesonide|azathioprine|6-?MP|biologic)\b/i;

export const isIleal = (site) => ILEAL_SITES.includes(site);
export const isPouch = (site) => site === 'Ileal pouch';
export const isCmvPositive = (v) => String(v?.cmv || '').startsWith('CMV positive');
export const isMicroscopicColitis = (v) => MICROSCOPIC_PATTERNS.includes(v?.specialPattern);
export const dysplasiaRank = (v) => DYSPLASIA_RANK[v?.dysplasia] ?? 0;

/** True when medical/topical therapy is recorded in the case field (strict) or history (for Checks). */
function treatmentExplicit(caseState) {
  return ['Treated (systemic / biologic)', 'Topical rectal therapy (enema / suppository)'].includes(caseState?.treatment);
}
function treatmentAny(caseState) {
  if (treatmentExplicit(caseState)) return true;
  if (caseState?.treatment === 'Treatment-naive') return false;
  return TREATED_HISTORY_RE.test(String(caseState?.meta?.clinical || ''));
}

/** Organ + site fragment for the diagnosis line, e.g. "COLON, sigmoid colon" or "TERMINAL ILEUM". */
export function organPhrase(site, detail = '') {
  let base;
  if (site === 'Terminal ileum') base = 'TERMINAL ILEUM';
  else if (site === 'Ileocaecal valve') base = 'ILEOCAECAL VALVE';
  else if (site === 'Ileal pouch') base = 'ILEAL POUCH';
  else if (site === 'Rectal cuff') base = 'RECTAL CUFF';
  else if (site === 'Anastomosis') base = 'ANASTOMOSIS';
  else if (site === 'Rectum') base = 'RECTUM';
  else if (site === 'Random colon') base = 'COLON, random';
  else base = `COLON, ${low(site)}`;
  const d = stripDot(detail);
  if (!site) return d ? `COLON, ${d}` : 'COLON';
  return d ? `${base} (${d})` : base;
}

/** The "-itis" noun for a site. */
export function itisNoun(site) {
  if (site === 'Terminal ileum') return 'ILEITIS';
  if (site === 'Ileal pouch') return 'POUCHITIS';
  if (site === 'Rectal cuff') return 'CUFFITIS';
  if (site === 'Rectum') return 'PROCTITIS';
  return 'COLITIS';
}

/** Chronicity markers: crypt distortion, basal plasmacytosis, Paneth / pyloric metaplasia. */
export function isChronic(v) {
  return (v.distortion && v.distortion !== 'Absent') || (v.basalPlasma && v.basalPlasma !== 'Absent') || (v.metaplasia && v.metaplasia !== 'Absent');
}
export const isActive = (v) => !!v.activity && v.activity !== 'Absent';
const chronicRaised = (v) => ['Mild', 'Moderate', 'Marked'].includes(v.chronic);
const hasSpecial = (v) => !!v.specialPattern && v.specialPattern !== 'None';
const isPrimarySpecial = (v) => hasSpecial(v) && !INCIDENTAL_PATTERNS.includes(v.specialPattern);

/** Nancy histological index (0-4) derived from the activity and chronic inflammation grades. */
export function nancyIndex(v) {
  if (v.activity === 'Severe') return 4;
  if (v.activity === 'Moderate') return 3;
  if (v.activity === 'Mild') return 2;
  if (['Moderate', 'Marked'].includes(v.chronic)) return 1;
  return 0;
}

export function specimenName(part) {
  const site = part.values.site || '';
  const detail = stripDot(part.values.specimenDetail);
  if (site) return detail ? `${site}, ${detail}` : site;
  return detail ? `Colon, ${detail}` : `Part ${part.label}`;
}

function joinList(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function activityMicroText(v) {
  if (v.activity === 'Severe' && v.ulcerType === 'Erosion only') return 'Severe (erosion only)';
  if (v.activity === 'Severe' && v.ulcerType === 'Frank ulceration (granulation tissue)') return 'Severe (ulceration with granulation tissue)';
  return v.activity;
}

function dysplasiaQualifiers(v) {
  const out = [];
  if (v.dysplasia && !['No dysplasia', 'Invasive adenocarcinoma'].includes(v.dysplasia)) {
    if (v.dysplasiaSubtype && v.dysplasiaSubtype !== 'Conventional (intestinal)') out.push(low(v.dysplasiaSubtype));
  }
  if (v.dysplasiaContext && v.dysplasiaContext !== 'Not stated') out.push(low(v.dysplasiaContext));
  return out;
}

export function microscopy(part, ctx) {
  const v = part.values;
  const lines = [`(${part.label}) ${specimenName(part)}`];
  const nPieces = num(v.pieces);
  if (nPieces) lines.push(`- Pieces examined: ${nPieces}`);
  if (isIleal(v.site)) lines.push(`- Villous architecture: ${v.villi || 'Preserved'}`);
  lines.push(`- Crypt architectural distortion: ${v.distortion}`);
  lines.push(`- Basal plasmacytosis: ${v.basalPlasma}`);
  lines.push(`- Lamina propria chronic inflammation: ${v.chronic}`);
  lines.push(`- Activity: ${activityMicroText(v)}`);
  if (v.distribution && v.distribution !== 'Not stated') lines.push(`- Within-biopsy distribution: ${v.distribution}`);
  if (v.mucinDepletion && v.mucinDepletion !== 'Not stated') lines.push(`- Goblet cell mucin depletion: ${v.mucinDepletion}`);
  lines.push(`- Granulomas: ${v.granulomas}`);
  if (['Present, not crypt-associated', 'Necrotising / caseating'].includes(v.granulomas) && v.znStain && v.znStain !== 'Not performed') {
    lines.push(`- Ziehl-Neelsen (AFB) stain: ${v.znStain}`);
  }
  lines.push(`- Metaplasia: ${v.metaplasia}`);
  if (v.eosinophils && v.eosinophils !== 'Not increased') lines.push(`- Lamina propria eosinophils: ${v.eosinophils}`);
  if (hasSpecial(v)) {
    lines.push(`- Additional / special pattern: ${v.specialPattern}`);
    if (isMicroscopicColitis(v)) {
      if (v.collagenBand && v.collagenBand !== 'Not stated') lines.push(`- Subepithelial collagen band: ${v.collagenBand}`);
      if (v.ielCount && v.ielCount !== 'Not stated') lines.push(`- Surface intraepithelial lymphocytes: ${v.ielCount}`);
    }
  }
  if (v.cmv && v.cmv !== 'Not seen / not performed') lines.push(`- Cytomegalovirus (CMV): ${v.cmv}`);
  const stains = stripDot(v.otherStains);
  if (stains) lines.push(`- Special / ancillary stains: ${stains}`);

  const dQual = dysplasiaQualifiers(v);
  const dText = v.dysplasia && v.dysplasia !== 'No dysplasia' && dQual.length ? `${v.dysplasia} (${dQual.join('; ')})` : v.dysplasia;
  lines.push(`- Dysplasia: ${dText}`);
  if (v.dysplasia && v.dysplasia !== 'No dysplasia') {
    if (v.p53Ihc && v.p53Ihc !== 'Not performed') lines.push(`- p53 immunohistochemistry: ${v.p53Ihc}`);
    if (['Indefinite for dysplasia', 'Low grade dysplasia', 'High grade dysplasia'].includes(v.dysplasia) && v.secondOpinion && v.secondOpinion !== 'Not stated') {
      lines.push(`- Second GI pathologist review: ${v.secondOpinion}`);
    }
  }
  if (ctx?.options?.nancy) lines.push(`- Nancy histological index: ${nancyIndex(v)}`);
  const note = (v.additionalNotes || '').trim();
  if (note !== '') lines.push(`- Additional notes: ${note}`);
  return lines.join('\n');
}

function specialPrimaryHead(v, noun) {
  const map = {
    'Collagenous colitis': 'COLLAGENOUS COLITIS',
    'Lymphocytic colitis': 'LYMPHOCYTIC COLITIS',
    'Incomplete microscopic colitis': 'INCOMPLETE MICROSCOPIC COLITIS',
    'Ischaemic-type injury': 'ISCHAEMIC-TYPE MUCOSAL INJURY',
    'Pseudomembranous colitis': 'PSEUDOMEMBRANOUS COLITIS',
    'Diversion colitis': `DIVERSION ${noun}`,
    'Mucosal prolapse / solitary rectal ulcer': 'MUCOSAL PROLAPSE-TYPE CHANGES',
    'Apoptotic / drug-related colopathy': 'APOPTOTIC / DRUG-RELATED COLOPATHY'
  };
  return map[v.specialPattern] || '';
}

function specialCoClause(v) {
  const map = {
    'Collagenous colitis': 'with collagenous colitis pattern',
    'Lymphocytic colitis': 'with lymphocytic colitis pattern',
    'Incomplete microscopic colitis': 'with incomplete microscopic colitis features',
    'Ischaemic-type injury': 'with ischaemic-type mucosal injury',
    'Pseudomembranous colitis': 'with pseudomembranous exudate',
    'Diversion colitis': 'diversion-type changes',
    'Mucosal prolapse / solitary rectal ulcer': 'mucosal prolapse-type changes',
    'Apoptotic / drug-related colopathy': 'apoptotic / drug-related injury pattern',
    'Melanosis coli': 'melanosis coli',
    'Intestinal spirochaetosis': 'intestinal spirochaetosis'
  };
  return map[v.specialPattern] || '';
}

export function diagnosis(part, ctx) {
  const v = part.values;
  const noun = itisNoun(v.site);
  const chronic = isChronic(v);
  const active = isActive(v);
  let line = `(${part.label}) ${organPhrase(v.site, v.specimenDetail)}, ${ctx.schema.specimenNoun} - `;

  const primarySp = !chronic && !active && isPrimarySpecial(v);
  if (primarySp) line += specialPrimaryHead(v, noun);
  else if (chronic && active) line += `CHRONIC ACTIVE ${noun}, ${low(v.activity)} activity`;
  else if (chronic) line += `CHRONIC INACTIVE ${noun}`;
  else if (active) line += `ACTIVE ${noun}, ${low(v.activity)}, without features of chronicity`;
  else if (chronicRaised(v)) line += 'NON-SPECIFIC INCREASE IN LAMINA PROPRIA CHRONIC INFLAMMATION, no crypt architectural distortion or activity';
  else line += `NO SIGNIFICANT HISTOLOGICAL ABNORMALITY, no evidence of active or chronic ${low(noun)}`;

  const withs = [];
  if (v.activity === 'Severe') {
    if (v.ulcerType === 'Erosion only') withs.push('erosion');
    else if (v.ulcerType === 'Frank ulceration (granulation tissue)') withs.push('ulceration');
    else withs.push('erosion / ulceration');
  }
  if (v.granulomas === 'Crypt-rupture associated') withs.push('crypt-rupture associated granuloma(s)');
  if (v.granulomas === 'Present, not crypt-associated') withs.push('non-crypt-associated epithelioid granuloma(s)');
  if (v.granulomas === 'Necrotising / caseating') withs.push('necrotising epithelioid granuloma(s)');
  if (isIleal(v.site) && v.villi === 'Blunted') withs.push('villous blunting');
  if (isIleal(v.site) && v.villi === 'Markedly blunted / flat') withs.push('marked villous blunting');
  if (v.eosinophils === 'Markedly increased') withs.push('prominent lamina propria eosinophils');
  if (withs.length) line += `, with ${joinList(withs)}`;

  if (isCmvPositive(v)) line += `; CYTOMEGALOVIRUS ${noun}`;
  if (['Present, not crypt-associated', 'Necrotising / caseating'].includes(v.granulomas) && v.znStain === 'Positive (acid-fast bacilli seen)') {
    line += '; acid-fast bacilli identified on Ziehl-Neelsen stain';
  }
  if (hasSpecial(v) && !primarySp) {
    const co = specialCoClause(v);
    if (co) line += `; ${co}`;
  }

  if (v.dysplasia && v.dysplasia !== 'No dysplasia') {
    const dQual = dysplasiaQualifiers(v);
    line += `; ${v.dysplasia.toUpperCase()}${dQual.length ? ` (${dQual.join('; ')})` : ''}`;
  }
  return line;
}

function siteNames(list) {
  return joinList(list.map((v) => low(v.site)));
}

/** Summarise dysplasia across all parts grouped from highest to lowest severity. */
function dysplasiaSummary(vals) {
  const dysplastic = vals.filter((v) => dysplasiaRank(v) > 0);
  if (!dysplastic.length) return 'no dysplasia';
  const order = ['Invasive adenocarcinoma', 'High grade dysplasia', 'Low grade dysplasia', 'Indefinite for dysplasia'];
  const chunks = [];
  for (const grade of order) {
    const hits = dysplastic.filter((v) => v.dysplasia === grade);
    if (hits.length) chunks.push(`${low(grade)} in the ${siteNames(hits)}`);
  }
  return joinList(chunks);
}

/** Distribution summary and favoured IBD pattern. */
export function summary(parts, ctx) {
  if (ctx.options.summary === false || parts.length < 2) return '';
  const vals = parts.map((p) => p.values);
  const pouch = vals.filter((v) => isPouch(v.site));
  const cuff = vals.filter((v) => v.site === 'Rectal cuff');
  const ileal = vals.filter((v) => v.site === 'Terminal ileum' || v.site === 'Ileocaecal valve');
  const colon = vals.filter((v) => !isIleal(v.site) && v.site !== 'Rectal cuff');

  const chronicColon = colon.filter(isChronic);
  const activeOnly = colon.filter((v) => !isChronic(v) && isActive(v));
  const chronicIleum = ileal.filter(isChronic);
  const granNonCrypt = vals.some((v) => v.granulomas === 'Present, not crypt-associated');
  const granNecrotising = vals.some((v) => v.granulomas === 'Necrotising / caseating');
  const cmvPos = vals.filter(isCmvPositive);
  const treated = treatmentExplicit(ctx?.case);
  const bits = [];

  if (chronicColon.length) {
    const anyActive = chronicColon.some(isActive);
    // Continuity among the sampled colonic sites, in anatomical order.
    const ordered = colon.filter((v) => COLON_ORDER.includes(v.site)).sort((a, b) => COLON_ORDER.indexOf(a.site) - COLON_ORDER.indexOf(b.site));
    const idx = ordered.map((v, i) => (isChronic(v) ? i : -1)).filter((i) => i >= 0);
    const contiguous = idx.length > 0 && idx[idx.length - 1] - idx[0] + 1 === idx.length;
    const rectumSampled = colon.some((v) => v.site === 'Rectum');
    const rectumInvolved = colon.some((v) => v.site === 'Rectum' && isChronic(v));
    const rectalSparing = rectumSampled && !rectumInvolved;
    const allSampledInvolved = chronicColon.length === colon.length;

    let where;
    if (allSampledInvolved && colon.length > 1) where = `all sampled colonic sites (${siteNames(ordered.length ? ordered : colon)})`;
    else if (contiguous && idx.length > 1) where = `the ${low(ordered[idx[0]].site)} to the ${low(ordered[idx[idx.length - 1]].site)}`;
    else where = `the ${siteNames(chronicColon)}`;
    let pattern = '';
    if (colon.length > 1) {
      pattern = contiguous || allSampledInvolved ? ', in a continuous distribution' : ', in a discontinuous (patchy) distribution';
      if (rectumSampled) pattern += rectumInvolved ? ' with rectal involvement' : ' with rectal sparing';
    }
    bits.push(`Chronic ${anyActive ? 'active ' : 'inactive '}colitis involving ${where}${pattern}`);

    const spared = colon.filter((v) => !isChronic(v) && !isActive(v));
    if (spared.length) bits.push(`${siteNames(spared)} without chronicity or activity`);
    if (ileal.length) bits.push(chronicIleum.length ? `chronic ${chronicIleum.some(isActive) ? 'active ' : ''}ileitis` : 'terminal ileum without significant abnormality');
    if (granNecrotising) bits.push('necrotising granulomas present');
    else bits.push(granNonCrypt ? 'non-crypt-associated granulomas present' : 'no non-crypt-associated granulomas');
    if (cmvPos.length) bits.push(`cytomegalovirus superinfection in the ${siteNames(cmvPos)}`);
    bits.push(dysplasiaSummary(vals));

    if (granNecrotising) {
      return `SUMMARY: ${bits.join('; ')}. Necrotising granulomatous inflammation is present; an infectious aetiology including intestinal tuberculosis should be excluded.`;
    }

    let crohn = 0;
    if (granNonCrypt) crohn += 2;
    const patchy = !contiguous && idx.length > 1;
    if (patchy) crohn += 1;
    if (rectalSparing) crohn += 1;
    if (chronicIleum.length) crohn += 1;
    let verdict;
    if (treated && !granNonCrypt && !chronicIleum.length && (patchy || rectalSparing)) {
      verdict = 'rectal sparing / patchy distribution may reflect medical or topical therapy and does not exclude ulcerative colitis';
    } else if (crohn >= 2) verdict = 'the features favour Crohn\'s disease';
    else if (crohn === 1) verdict = 'the distribution is not specific for ulcerative colitis or Crohn\'s disease';
    else if (colon.length > 1) verdict = 'the distribution favours ulcerative colitis';
    else verdict = 'the pattern cannot be assigned on a single site';
    return `SUMMARY: ${bits.join('; ')}. The features are those of chronic idiopathic inflammatory bowel disease; ${verdict}.`;
  }

  // Ileal pouch series summary
  if (pouch.length) {
    const pChron = pouch.some(isChronic);
    const pAct = pouch.some(isActive);
    if (pChron && pAct) bits.push('Chronic active pouchitis');
    else if (pChron) bits.push('Chronic inactive pouchitis');
    else if (pAct) bits.push('Active pouchitis without chronicity');
    else bits.push('Ileal pouch without active or chronic pouchitis');
    if (ileal.length) {
      if (chronicIleum.length) bits.push(`chronic ${chronicIleum.some(isActive) ? 'active ' : ''}pre-pouch ileitis`);
      else if (ileal.some(isActive)) bits.push('active pre-pouch ileitis');
      else bits.push('pre-pouch ileum without significant abnormality');
    }
    if (cuff.length) {
      const cChron = cuff.some(isChronic);
      const cAct = cuff.some(isActive);
      if (cChron && cAct) bits.push('chronic active cuffitis');
      else if (cChron) bits.push('chronic inactive cuffitis');
      else if (cAct) bits.push('active cuffitis');
      else bits.push('rectal cuff without significant abnormality');
    }
    if (granNecrotising) bits.push('necrotising granulomas present');
    else if (granNonCrypt) bits.push('non-crypt-associated granulomas present');
    if (cmvPos.length) bits.push(`cytomegalovirus superinfection in the ${siteNames(cmvPos)}`);
    bits.push(dysplasiaSummary(vals));
    return `SUMMARY: ${bits.join('; ')}.`;
  }

  if (activeOnly.length) {
    bits.push(`Active colitis without features of chronicity involving the ${siteNames(activeOnly)}`);
    if (chronicIleum.length) bits.push('chronic ileitis');
    if (granNecrotising) bits.push('necrotising granulomas present');
    if (cmvPos.length) bits.push(`cytomegalovirus superinfection in the ${siteNames(cmvPos)}`);
    bits.push(dysplasiaSummary(vals));
    if (granNecrotising) return `SUMMARY: ${bits.join('; ')}. Necrotising granulomatous inflammation is present; an infectious aetiology including intestinal tuberculosis should be excluded.`;
    return `SUMMARY: ${bits.join('; ')}. The pattern may represent an infective or early-phase colitis; established inflammatory bowel disease is not demonstrated.`;
  }

  if (chronicIleum.length) {
    bits.push(`Chronic ${chronicIleum.some(isActive) ? 'active ' : ''}ileitis with no chronic colitis in the ${colon.length} colonic ${colon.length === 1 ? 'site' : 'sites'} sampled`);
    if (granNecrotising) bits.push('necrotising granulomas present');
    else if (granNonCrypt) bits.push('non-crypt-associated granulomas present');
    if (cmvPos.length) bits.push(`cytomegalovirus superinfection in the ${siteNames(cmvPos)}`);
    bits.push(dysplasiaSummary(vals));
    return `SUMMARY: ${bits.join('; ')}.`;
  }

  // Microscopic colitis across a series when no IBD colitis is present
  const mcParts = vals.filter(isMicroscopicColitis);
  if (mcParts.length) {
    const types = [...new Set(mcParts.map((v) => v.specialPattern))];
    const head = types.length === 1 ? types[0] : 'Microscopic colitis';
    bits.push(`${head} involving the ${siteNames(mcParts)}`);
    const uninvolved = vals.filter((v) => !isMicroscopicColitis(v));
    if (uninvolved.length) bits.push(`${siteNames(uninvolved)} without microscopic colitis`);
    bits.push(dysplasiaSummary(vals));
    return `SUMMARY: ${bits.join('; ')}.`;
  }

  const n = vals.length;
  bits.push(`No histological evidence of chronic or active colitis in the ${n} ${n === 1 ? 'site' : 'sites'} sampled`);
  if (cmvPos.length) bits.push(`cytomegalovirus superinfection in the ${siteNames(cmvPos)}`);
  bits.push(dysplasiaSummary(vals));
  return `SUMMARY: ${bits.join('; ')}.`;
}

/** Case-level flags driving auto-suggested COMMENT snippets. */
export function flags(parts, ctx) {
  const vals = parts.map((p) => p.values);
  const out = [];
  const hasLgdOrHgd = vals.some((v) => ['Low grade dysplasia', 'High grade dysplasia'].includes(v.dysplasia));
  const hasIndef = vals.some((v) => v.dysplasia === 'Indefinite for dysplasia');
  if (hasLgdOrHgd) out.push('hasDysplasia');
  if (hasIndef && !hasLgdOrHgd) out.push('indefiniteOnly');
  if (vals.some(isCmvPositive)) out.push('cmvPositive');
  if (vals.some((v) => v.granulomas === 'Necrotising / caseating')) out.push('necrotisingGranuloma');
  if (vals.some(isMicroscopicColitis)) out.push('microscopicColitis');

  // Treated-UC distribution caveat: only auto-suggest when therapy is explicitly set AND rectal sparing or patchiness occurs in chronic colitis.
  const colon = vals.filter((v) => !isIleal(v.site) && v.site !== 'Rectal cuff');
  const ordered = colon.filter((v) => COLON_ORDER.includes(v.site)).sort((a, b) => COLON_ORDER.indexOf(a.site) - COLON_ORDER.indexOf(b.site));
  const idx = ordered.map((v, i) => (isChronic(v) ? i : -1)).filter((i) => i >= 0);
  const patchy = idx.length > 1 && idx[idx.length - 1] - idx[0] + 1 !== idx.length;
  const rectalSparing = colon.some((v) => v.site === 'Rectum') && !colon.some((v) => v.site === 'Rectum' && isChronic(v));
  if (treatmentExplicit(ctx?.case) && colon.some(isChronic) && (patchy || rectalSparing)) {
    out.push('treatedDistributionCaveat');
  }
  return out;
}

/** Clinical & morphological checks (surfaced in the Checks panel only — never printed in report prose). */
export function validate(part, ctx) {
  const v = part.values;
  const { out, warn, at } = checks();
  const info = (m, f) => at('info', m, f);

  // 1. Paneth cell metaplasia in proximal bowel where Paneth cells are physiological
  if (['Paneth cell metaplasia', 'Both'].includes(v.metaplasia) && PROXIMAL_PANETH_NORMAL.includes(v.site)) {
    warn(`Paneth cells are a normal constituent of the ${low(v.site)}; Paneth cell metaplasia is a marker of chronicity only distal to the hepatic/splenic flexure (ECCO).`, 'metaplasia');
  }

  // 2. Right-colon physiological lamina propria cellularity
  if (['Caecum', 'Ascending colon'].includes(v.site) && v.chronic === 'Mild' && !isChronic(v) && !isActive(v) && !hasSpecial(v)) {
    info(`The ${low(v.site)} physiologically has higher lamina propria cellularity than the distal colon; avoid overcalling mild chronic inflammation alone without basal plasmacytosis or architectural distortion.`, 'chronic');
  }

  // 3. Severe activity / ulceration without CMV evaluation
  if (v.activity === 'Severe' && (!v.cmv || v.cmv === 'Not seen / not performed')) {
    info('Severe activity / ulceration recorded: consider excluding CMV superinfection (especially in steroid-refractory disease) with CMV immunohistochemistry (ECCO).', 'cmv');
  }

  // 4. Nancy Grade 4 erosion vs ulceration nuance
  if (ctx?.options?.nancy && v.activity === 'Severe' && v.ulcerType === 'Erosion only') {
    info('Nancy Grade 4 strictly requires frank ulceration (crypt loss replaced by granulation tissue / fibrinopurulent exudate); superficial erosion alone is scored as Grade 3 in some trials.', 'ulcerType');
  }

  // 5. Granuloma differential & TB work-up
  if (v.granulomas === 'Necrotising / caseating') {
    warn('Necrotising / caseating granulomas strongly favour infectious colitis (especially intestinal tuberculosis) over Crohn\'s disease; perform Ziehl–Neelsen (AFB) stain and correlate with mycobacterial culture/PCR.', 'granulomas');
  } else if (v.granulomas === 'Present, not crypt-associated' && (!v.znStain || v.znStain === 'Not performed')) {
    info('Non-crypt-associated granulomas recorded: consider Ziehl–Neelsen (AFB) stain to exclude mycobacterial infection in endemic regions.', 'znStain');
  } else if (v.granulomas === 'Crypt-rupture associated') {
    info('Crypt-rupture (mucin) granulomas are non-specific (seen in ulcerative colitis, infection and diverticular colitis) and do not favour Crohn\'s disease.', 'granulomas');
  }

  // 6. Dysplasia safeguards (ECCO / BSG / SCENIC / Choi)
  if (['Indefinite for dysplasia', 'Low grade dysplasia', 'High grade dysplasia'].includes(v.dysplasia)) {
    if (!v.secondOpinion || v.secondOpinion === 'Not stated') {
      warn('ECCO / BSG guidelines recommend confirmation of IBD-associated dysplasia (and indefinite for dysplasia) by a second gastrointestinal pathologist.', 'secondOpinion');
    }
  }
  if (v.dysplasia && v.dysplasia !== 'No dysplasia' && (!v.dysplasiaContext || v.dysplasiaContext === 'Not stated')) {
    info('State whether dysplasia arises in a visible/targeted lesion or invisible/random biopsy (SCENIC), as endoscopic resectability guides management.', 'dysplasiaContext');
  }
  if (['Low grade dysplasia', 'High grade dysplasia'].includes(v.dysplasia) && v.activity === 'Severe') {
    warn('Severe active inflammation / ulceration can produce marked regenerative atypia mimicking dysplasia; confirm absence of surface maturation and consider p53 IHC or "Indefinite for dysplasia" if uncertain.', 'dysplasia');
  }
  if (['Low grade dysplasia', 'High grade dysplasia'].includes(v.dysplasia) && NON_CONVENTIONAL_SUBTYPES.includes(v.dysplasiaSubtype)) {
    info('Non-conventional IBD dysplasia carries a higher risk of advanced neoplasia / synchronous carcinoma and frequently shows aberrant p53 staining (Choi et al., JPTM 2021).', 'dysplasiaSubtype');
  }

  // 7. Microscopic colitis threshold concordance
  if (v.specialPattern === 'Collagenous colitis' && ['Normal (<5 microns)', 'Borderline (5-10 microns)'].includes(v.collagenBand)) {
    warn('Collagenous colitis requires a thickened subepithelial collagen band >10 µm (5–10 µm represents incomplete microscopic colitis; confirm with Masson trichrome).', 'collagenBand');
  }
  if (v.specialPattern === 'Lymphocytic colitis' && ['Normal (<10 per 100)', 'Borderline (10-20 per 100)'].includes(v.ielCount)) {
    warn('Lymphocytic colitis requires >20 intraepithelial lymphocytes per 100 surface enterocytes (10–20/100 represents incomplete microscopic colitis).', 'ielCount');
  }

  // 8. Sampling adequacy (ECCO: >=2 biopsies per segment)
  if (num(v.pieces) === 1) {
    info('Only 1 piece recorded for this site: ECCO recommends at least 2 biopsies per segment for IBD diagnosis and mapping.', 'pieces');
  }

  // 9. Duplicate unnamed site check across multi-part series
  const allParts = ctx?.parts || [];
  if (allParts.length > 1 && v.site && v.site !== 'Random colon' && !stripDot(v.specimenDetail)) {
    const firstMatch = allParts.find((p) => p.values.site === v.site && !stripDot(p.values.specimenDetail));
    if (firstMatch && firstMatch.label !== part.label) {
      warn(`Duplicate site (${v.site}) also assigned to part ${firstMatch.label}; confirm the site or enter a targeted lesion detail.`, 'site');
    }
  }

  // 10. Case-level distribution pitfalls (emitted once, on the first part)
  if (allParts.length > 1 && allParts[0]?.label === part.label) {
    const vals = allParts.map((p) => p.values);
    const colon = vals.filter((x) => !isIleal(x.site) && x.site !== 'Rectal cuff');
    const ordered = colon.filter((x) => COLON_ORDER.includes(x.site)).sort((a, b) => COLON_ORDER.indexOf(a.site) - COLON_ORDER.indexOf(b.site));
    const idx = ordered.map((x, i) => (isChronic(x) ? i : -1)).filter((i) => i >= 0);
    const patchy = idx.length > 1 && idx[idx.length - 1] - idx[0] + 1 !== idx.length;
    const rectalSparing = colon.some((x) => x.site === 'Rectum') && !colon.some((x) => x.site === 'Rectum' && isChronic(x));

    if (treatmentAny(ctx?.case) && colon.some(isChronic) && (patchy || rectalSparing)) {
      info('Medical or topical rectal therapy in ulcerative colitis can induce rectal sparing and patchy histological healing; avoid reclassifying treated UC as Crohn\'s disease on distribution alone.', 'site');
    }

    const pancolitisCaecum = colon.some((x) => x.site === 'Caecum' && isChronic(x)) && colon.some((x) => x.site === 'Rectum' && isChronic(x)) && !patchy;
    const tiNonGran = vals.some((x) => x.site === 'Terminal ileum' && (isChronic(x) || isActive(x)) && x.granulomas === 'Absent');
    if (pancolitisCaecum && tiNonGran && !vals.some((x) => x.granulomas === 'Present, not crypt-associated')) {
      info('Continuous pancolitis involving the caecum with non-granulomatous terminal ileitis may represent backwash ileitis in ulcerative colitis rather than Crohn\'s disease.', 'site');
    }
  }

  return out;
}

export default { specimenName, microscopy, diagnosis, summary, flags, validate };
