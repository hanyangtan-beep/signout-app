// Testicular tumour orchidectomy — synoptic report
// (QMH UG-Testis, WHO 5th edition, AJCC 8th edition Ch. 59).

import { deriveTNM, showNodes, showMets } from '../src/staging/index.js';
import * as S from '../src/staging/testis.js';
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

export function specimenName(part) {
  const v = part.values;
  const typed = stripDot(v.specimenName);
  if (typed) return uc1(typed);
  const lat = v.laterality && !/Not specified/i.test(v.laterality) ? `${v.laterality} ` : '';
  return `${uc1(`${lat}testis`)}, ${lc1(procedureValue(v))}`;
}

export function specimens(parts) {
  return parts.map((p) => `(${p.label}) ${specimenName(p)}`).join('\n');
}

export function staging(part) { return deriveTNM(part.values, 'testis'); }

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
  if (sz !== null) bits.push(`Bivalving the testis reveals a ${fmt(sz)} mm lobulated fleshy cream-tan intraparenchymal mass.`);
  const b = int(v.blocks);
  if (b) bits.push(`Sections are submitted in ${plural(b, 'block', 'blocks')}.`);
  return bits.join(' ');
}

export function blockKey(part, ctx) { return letteredBlockKey(part, ctx, { lettered }); }

const TYPE_MORPH = {
  'Seminoma': 'Lobules, nests and diffuse sheets separated by delicate fibrovascular septa containing a lymphocytic infiltrate and focal non-caseating epithelioid granulomas replace the testicular parenchyma. Tumour cells are uniformly large and polygonal with distinct cell membranes, abundant clear-to-lightly eosinophilic cytoplasm and evenly spaced, squared-off central nuclei with prominent nucleoli.',
  'Seminoma with syncytiotrophoblast cells': 'Sheets and lobules of uniform polygonal clear seminoma cells separated by lymphocytic fibrovascular septa contain scattered large multinucleated syncytiotrophoblastic giant cells with abundant eosinophilic cytoplasm.',
  'Embryonal carcinoma': 'Solid, syncytial, glandular, tubular and papillary architectures are accompanied by geographic coagulative necrosis and haemorrhage. Tumour cells are large and primitive with indistinct cell borders, amphophilic-to-basophilic cytoplasm, marked nuclear pleomorphism, coarse vesicular chromatin, prominent macronucleoli, nuclear overlapping and brisk mitotic activity.',
  'Yolk sac tumour, post-pubertal type': 'Tumour shows a variegated admixture of reticular-microcystic, papillary, solid and myxoid patterns with perivascular Schiller-Duval bodies. Cuboidal-to-columnar tumour cells display clear-to-eosinophilic cytoplasm with intracytoplasmic and extracellular eosinophilic hyaline globules.',
  'Choriocarcinoma': 'Biphasic sheets of mononucleated cytotrophoblast and intermediate trophoblast capped by pleomorphic multinucleated syncytiotrophoblast are set within extensive haemorrhage and coagulative necrosis without chorionic villi.',
  'Non-choriocarcinomatous trophoblastic tumour (PSTT / ETT / cystic)': 'Monomorphic sheets and nests of polygonal intermediate trophoblastic cells with abundant eosinophilic-to-clear cytoplasm and enlarged atypical nuclei infiltrate the testicular parenchyma amidst hyaline fibrinoid material.',
  'Teratoma, post-pubertal type': 'Disorganised mature and/or immature somatic-type tissues derived from ectodermal, mesodermal and endodermal germ layers display variable cytological atypia within a fibromyxoid stroma.',
  'Teratoma with somatic-type malignancy (specify)': 'Teratomatous elements are overgrown by a pure expansile nodule of somatic-type malignant neoplasm.',
  'Embryonic-type neuroectodermal tumour (ENET, formerly PNET)': 'Expansile sheets, tubules and multilayered rosettes of small round blue neuroectodermal cells with scant cytoplasm, hyperchromatic nuclei and brisk mitotic activity replace the testicular parenchyma.',
  'Mixed germ cell tumour (specify percentages)': 'Intimately admixed malignant germ cell tumour components replace the testicular parenchyma.',
  'Regressed germ cell tumour (scar only)': 'A well-demarcated dense stellate fibrous scar contains a lymphoplasmacytic infiltrate, haemosiderin-laden macrophages, ghost seminiferous tubules and coarse intratubular calcifications without viable invasive tumour.',
  'Germ cell neoplasia in situ (GCNIS) only': 'Seminiferous tubules lined by Sertoli cells contain basally aligned large atypical germ cells with abundant clear cytoplasm, enlarged hyperchromatic squared-off nuclei and prominent nucleoli without stromal invasion.',
  'Spermatocytic tumour (non-GCNIS)': 'Circumscribed oedema-rich sheets without fibrous septa or lymphocytic infiltrate display a tripartite population of small lymphocyte-like cells, predominant intermediate-sized round cells and large multinucleated cells with filamentous spireme-like chromatin and brisk mitotic activity.',
  'Teratoma, prepubertal type (non-GCNIS)': 'Organoid mature teratomatous tissues show well-differentiated somatic elements without cytological atypia or immature neuroectodermal components.',
  'Yolk sac tumour, prepubertal type (non-GCNIS)': 'Pure reticular, microcystic and papillary yolk sac tumour elements with perivascular Schiller-Duval bodies and eosinophilic hyaline globules infiltrate the testicular parenchyma without other germ cell components.',
  'Prepubertal-type testicular neuroendocrine tumour (non-GCNIS)': 'Well-circumscribed insular nests and trabeculae of uniform neuroendocrine cells with round nuclei, coarsely stippled chromatin and eosinophilic granular cytoplasm are set within a delicate fibrovascular stroma.',
  'Leydig cell tumour': 'Circumscribed sheets and nests of polygonal cells with abundant eosinophilic cytoplasm, focal lipofuscin pigment, round central nuclei, prominent nucleoli and rod-shaped Reinke crystalloids replace the testicular parenchyma.',
  'Sertoli cell tumour, NOS': 'Well-formed solid and hollow tubules, cords and sheets of uniform columnar-to-cuboidal Sertoli cells with pale-to-eosinophilic vacuolated cytoplasm are set within a fibrous stroma.',
  'Large cell calcifying Sertoli cell tumour': 'Nests, cords and trabeculae of large polygonal eosinophilic Sertoli cells within an abundant myxoid-to-hyalinised stroma contain prominent laminated stromal calcifications.',
  'Granulosa cell tumour (adult / juvenile)': 'Circumscribed follicular, trabecular and solid sheets of uniform sex cord-stromal cells with pale nuclei, nuclear grooves and luteinised or mucin-containing follicular spaces replace the testicular parenchyma.',
  'Signet-ring stromal tumour': 'Solid sheets and cords of bland spindle-to-polygonal gonadal stromal cells contain prominent intracytoplasmic clear vacuoles displacing the nuclei peripherally.',
  'Myoid gonadal stromal tumour': 'Intersecting fascicles of bland elongated spindle cells with eosinophilic cytoplasm and cigar-shaped nuclei are closely associated with thin-walled blood vessels.',
  'Mixed / unclassified sex cord-stromal tumour': 'Mixed or incompletely differentiated sex cord and gonadal stromal elements form a circumscribed testicular mass.',
  'Other histologic type not listed (specify)': 'Testicular neoplasm is present with parenchymal involvement.'
};

export function histTypeName(v) {
  const t = v.histType || 'Seminoma';
  const extra = stripDot(v.histTypeOther);
  if (/specify/i.test(t) && extra) return `${t.replace(/\s*\(specify[^)]*\)/i, '')} (${extra})`;
  return t;
}

export function histologyPara(v) {
  if (stripDot(v.histologyNotes)) return `${stripDot(v.histologyNotes)}.`;
  let s = `Sections of the testis show ${lc1(histTypeName(v))}.`;
  const morph = TYPE_MORPH[v.histType || ''] || '';
  const gcnis = v.gcnis === 'Present' ? 'Germ cell neoplasia in situ (GCNIS) is identified in the adjacent seminiferous tubules.' : (v.gcnis === 'Not identified' ? 'Germ cell neoplasia in situ (GCNIS) is not identified.' : '');
  const ihc = stripDot(v.ihcText);
  for (const x of [morph, gcnis, ihc ? `${uc1(ihc)}.` : '']) if (x) s += ` ${x}`;
  return s;
}

function nodeItems(v) {
  const ex = int(v.nodesExamined);
  const inv = int(v.nodesInvolved) ?? 0;
  if (ex === null || ex <= 0) return [{ label: 'Regional (retroperitoneal) lymph nodes', value: 'None submitted' }];
  const items = [{ label: 'Regional (retroperitoneal) lymph nodes', value: `${inv} of ${ex} involved` }];
  if (inv > 0) {
    const l = num(v.largestNodeMm);
    if (l !== null) items.push({ label: 'Largest involved lymph node', value: `${fmt(l)} mm` });
    if (v.ene) items.push({ label: 'Extranodal extension (ENE)', value: v.ene });
  }
  return items;
}

function metastasisValue(v) {
  const sites = S.m1Sites(v);
  if (sites.length) return listJoin(sites.map((s, i) => (i ? lc1(s) : s)));
  const m = arr(v.distantMets);
  for (const x of [S.METS.na, S.METS.none, S.METS.cannot]) if (m.includes(x)) return x;
  return '';
}

export function synoptic(part, ctx) {
  const v = part.values;
  const item = (label, value) => (value !== '' && value !== null && value !== undefined ? { label, value } : null);
  const st = staging(part, ctx);
  const sz = num(v.sizeMm);

  const sections = [
    { heading: 'Specimen and tumour', items: [
      item('Procedure', procedureValue(v)),
      item('Laterality', v.laterality || 'Not specified'),
      item('Tumour focality', v.focality || 'Unifocal'),
      sz !== null ? item('Tumour size (greatest dimension)', `${fmt(sz)} mm`) : null
    ] },
    { heading: 'Microscopic findings', items: [
      item('Histologic type (WHO 5th)', histTypeName(v)),
      item('Germ cell neoplasia in situ (GCNIS)', v.gcnis || 'Cannot be determined'),
      item('Tumour extent', v.extension || 'Not specified'),
      item('Lymphovascular invasion', v.lvi || 'Not identified'),
      { label: 'Tumour histology', para: histologyPara(v) }
    ] },
    { heading: 'Margins', items: [
      item('Spermatic cord resection margin', v.cordMargin || 'Uninvolved by tumour'),
      stripDot(v.otherMargin) ? item('Other margin(s)', stripDot(v.otherMargin)) : null
    ] },
    showNodes(st, ctx) ? { heading: 'Lymph nodes', items: nodeItems(v) } : null,
    showMets(st, ctx, metastasisValue(v)) ? { heading: 'Distant metastasis', items: [item('Distant metastasis', metastasisValue(v) || 'Not identified')] } : null,
    ctx?.options?.printPTNM ? { heading: `Pathological stage (${st.edition})`, items: [
      { label: 'pTNM', value: st.overridden ? `${st.tnm} [pathologist override; derived ${st.derived.T}/${st.derived.N}${st.derived.M !== 'M-' ? `/${st.derived.M}` : ''}${stripDot(v.tnmOverrideReason) ? ` - ${stripDot(v.tnmOverrideReason)}` : ''}]` : st.tnm },
      item('Serum tumour markers (S)', v.serumMarkers || 'SX: Marker studies not available or not performed')
    ] } : null,
    { heading: 'Additional findings', items: [
      arr(v.additionalFindings).length ? item('Additional pathologic findings', arr(v.additionalFindings).join('; ')) : null,
      stripDot(v.additionalNotes) ? { label: 'Additional notes', para: `${stripDot(v.additionalNotes)}.` } : null
    ] }
  ].map((s) => (s ? { ...s, items: s.items.filter(Boolean) } : null)).filter((s) => s && s.items.length);

  const heading = lettered(part, ctx) ? `(${part.label}) ${uc1(specimenName(part))}` : '';
  return renderSynoptic(sections, heading);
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
  if (sz !== null) first.push(`${fmt(sz)} mm`);
  const clauses = [first.join(', ')];
  if (v.cordMargin && v.cordMargin !== 'Not applicable') clauses.push(`Spermatic cord margin ${lc1(v.cordMargin)}`);
  const st = staging(part, ctx);
  if (ctx?.options?.printPTNM && st.tnm) clauses.push(`${st.tnm} (${st.edition})`);
  return renderDiagnosis(head, clauses.map((c, i) => (i === clauses.length - 1 ? `${c}.` : c)));
}

export function validate(part, ctx) {
  const v = part.values;
  const { out, err, warn, at } = checks();
  const info = (m, f) => at('info', m, f);
  if (!v.procedure) err('Procedure not recorded.', 'procedure');
  if (!v.histType) err('Histologic type not recorded.', 'histType');
  const ex = int(v.nodesExamined);
  const inv = int(v.nodesInvolved);
  if (ex !== null && inv !== null && inv > ex) err(`Regional lymph nodes: ${inv} involved exceeds ${ex} examined.`, 'nodesInvolved');
  const st = staging(part, ctx);
  for (const note of st.notes || []) info(note);
  for (const l of S.referenceLines(v, st)) info(l);
  if (st.overridden && !stripDot(v.tnmOverrideReason)) warn('pTNM override has no reason.', 'tnmOverrideReason');
  return out;
}

export default { specimenName, specimens, macro, blockKey, synoptic, diagnosis, validate, staging };
