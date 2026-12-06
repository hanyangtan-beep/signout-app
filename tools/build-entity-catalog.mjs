// Deterministically extracts diagnostic entities across all templates in schemas/*.json
// into assets/shared/entities.v1.json for the PathExam Entity Bridge & Coverage Matrix.
//
// Usage:
//   node tools/build-entity-catalog.mjs
//   import { buildEntityCatalog, writeEntityCatalog } from './build-entity-catalog.mjs'

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENTITY_CATALOG_SCHEMA = 'signout-entities/v1';

// Explicit primary/secondary diagnostic field overrides for templates with domain-specific field IDs.
const TEMPLATE_FIELD_OVERRIDES = {
  endometrial_biopsy: ['gtd', 'villousAppearance'],
  appendix: ['inflammation'],
  uterus_morcellated: ['leiomyomaType'],
  tonsils: ['lymphoidHyperplasia', 'actinomyces', 'fibrosis'],
  stoma: ['ischaemia', 'ibdActivity'],
  hirschsprung_resection: ['transitionZone', 'enterocolitis'],
  gastric_biopsy: ['polyp', 'dysplasia', 'caType'],
  oesophageal_biopsy: ['squamousNeoplasia', 'glandularDysplasia'],
  prostate_biopsy: ['category', 'atrophy'],
  cervical_excision: ['squamous', 'glandular', 'sccType'],
  gallbladder: ['cholecystitis', 'neoplasia'],
  cns_biopsy: ['finding', 'mgSubtype'],
  cervical_cytology: ['interpretation'],
  colonic_polyp: ['polypType', 'dx', 'histType', 'diagnosis'],
  thyroid_fna: ['bethesda', 'category', 'dx', 'diagnosis'],
  salivary_fna: ['milan', 'category', 'dx', 'diagnosis'],
  urine_cytology: ['paris', 'category', 'dx', 'diagnosis'],
  effusion_cytology: ['tis', 'category', 'dx', 'diagnosis'],
  respiratory_cytology: ['who', 'category', 'dx', 'diagnosis'],
  pancreas_fna: ['psc', 'category', 'dx', 'diagnosis']
};

// Templates whose own title represents a specific diagnostic entity even when options are descriptive.
const TEMPLATE_FALLBACK_ENTITIES = {
  gastric_biopsy: ['Helicobacter pylori gastritis', 'Autoimmune gastritis', 'Intestinal metaplasia'],
  oesophageal_biopsy: ['Reflux oesophagitis', 'Eosinophilic oesophagitis', 'Barrett oesophagus', 'Candida oesophagitis'],
  appendix: ['Acute appendicitis', 'Fibrous obliteration of appendix', 'Normal appendix'],
  tonsils: ['Reactive follicular hyperplasia', 'Chronic tonsillitis', 'Actinomyces'],
  fallopian_tube_ectopic: ['Ectopic pregnancy', 'Tubal pregnancy'],
  hirschsprung_biopsy: ['Hirschsprung disease'],
  hirschsprung_resection: ['Hirschsprung disease'],
  hernia_sac: ['Hernia sac', 'Mesothelial hyperplasia'],
  ear_cholesteatoma: ['Cholesteatoma'],
  aortic_valve_aorta: ['Calcific aortic valve stenosis', 'Aortic dissection', 'Atherosclerosis'],
  endomyocardial_biopsy: ['Acute cellular rejection', 'Antibody-mediated rejection', 'Myocarditis', 'Cardiac amyloidosis'],
  gvhd_biopsy: ['Graft-versus-host disease'],
  stoma: ['Ischaemic enteritis', 'Inflammatory bowel disease']
};

// Pure ancillary assay / free-text templates that do not represent standalone slide entities.
const NON_ENTITY_TEMPLATES = new Set([
  'generic',
  'breast_biomarkers',
  'gyn_biomarkers',
  'colon_her2',
  'stomach_biomarkers',
  'mmr_msi',
  'pdl1_ihc',
  'dna_pcr_tests',
  'rna_rtpcr_tests',
  'fish_tests',
  'ngs_tests'
]);

// High-confidence diagnostic field IDs (ordered by priority for primaryFieldId).
const PRIMARY_FIELD_IDS = [
  'histType', 'histologicType', 'dx', 'diagnosis', 'primaryDx', 'mainDx', 'dxPrimary',
  'whoType', 'whoClass', 'tumourType', 'tumorType', 'lesionType', 'polypType', 'adenomaType',
  'cystType', 'entity', 'lesion', 'bethesda', 'milan', 'paris', 'tis', 'psc', 'category',
  'diagnosticCategory', 'diagnosisCategory', 'cytologyDx', 'histology', 'finding', 'findings',
  'primaryFinding', 'mainFinding', 'pattern', 'disease', 'pathology', 'condition',
  'leiomyomaType', 'inflammation', 'gtd'
];

// Fields that are structural/staging/procedural metadata, NEVER diagnostic entity pickers.
const EXCLUDED_FIELD_ID_RE = /^(site|biopsySite|subsite|specimen|specimenName|specimenType|procedure|laterality|side|grade|histologicGrade|histGrade|gleason|gradeGroup|stage|pT|pN|pM|margin|margins|lvi|pni|vi|lymphovascular|perineural|vascular|nodal|nodes|lymphNode|extranodal|ene|size|dimension|depth|thickness|clark|breslow|ulceration|mitos|necrosis|block|sampling|macro|gross|serosa|mucosaMacro|cutSurface|surface|orientation|ink|fixation|stain|ihc|her2|er|pr|p53|ki67|pdl1|mlh1|pms2|msh2|msh6|msi|mmr|ebv|eber|hpv|p16|braf|kras|nras|egfr|alk|ros1|cldn18|score|severity|activity|chronicity|atrophy|metaplasia|olga|olgim|ishak|metavir|scheuer|banff|rcb|mandard|ryan|cap|dvorak|trG|response|adequacy|satisfactory|quality|preparation|stainType|fluidType|cellularity|background|status|correlation|concordance|deferral|frozenDx|paraffinDx|turnaround|method|platform|macrodissection|internalControl|housekeepingControl|overallResult|reflexTesting|testType|specimenLength|coreCount|cores|involvement|perforation|tip|lumen|wall|mesoappendix|changes|atypia|decidua|hypersecretory|foetalParts|villitis|villi|largerSide|calretinin|appendixStatus|proximalMargin|stomaType|peristomalSkin|stenosis|unusualArea|leiomyoma)$/i;

const EXCLUDED_LABEL_RE = /\b(specimen|procedure|laterality|margin|grade|grading|stage|staging|invasion|mitot|necrosis|ulceration|size|dimension|depth|thickness|sampling|block|macroscopic|gross|adequacy|satisfactory|preparation|stain|immunohistochemistry|ihc|receptor|biomarker|molecular|pcr|fish|ngs|score|severity|activity|response|regression|concordance|turnaround|lymph node|nodal|extranodal|perineural|lymphovascular|vascular|orientation|cut surface|serosa|serosal|lumen|wall|perforation|degeneration|background|cellularity|method|platform)\b/i;

const DIAGNOSTIC_LABEL_RE = /\b(diagnos|histolog(?:ic|ical)?\s*type|tumou?r\s*type|entity|lesion\s*type|polyp\s*type|cyst\s*type|finding|classification|who\s*(?:type|class|entity)|bethesda|milan|paris|sydney|category|impression|pattern|subtyp|pathology|condition|disease|neoplasm)\b/i;

// Non-entity boilerplate option strings to skip.
const BOILERPLATE_OPTION_RE = /^(?:|—|-|none|n\/a|not\s+applicable|not\s+specified|not\s+identified|not\s+assessed|cannot\s+be\s+(?:assessed|determined)|indeterminate|uncertain|unknown|pending|deferred|other(?:\s*\([^)]*\))?|see\s+comment|present|absent|yes|no|positive|negative|equivocal|unremarkable|normal|within\s+normal\s+limits|no\s+significant\s+abnormality|benign|malignant|suspicious|atypical|mild|moderate|severe|focal|diffuse|multifocal|unifocal|low[- ]grade|high[- ]grade|grade\s*[1-4i]+|score\s*\d|type\s*[1-4a-z]|stage\s*[0-4i]+|group\s*\d)$/i;

const SYSTEM_MAP = {
  GI: 'Gastrointestinal',
  HPB: 'Hepatobiliary & Pancreatic',
  BREAST: 'Breast',
  GYN: 'Gynaecological',
  GYNAE: 'Gynaecological',
  GU: 'Genitourinary',
  THORACIC: 'Thoracic',
  LUNG: 'Thoracic',
  HEADNECK: 'Head & Neck',
  'HEAD & NECK': 'Head & Neck',
  HN: 'Head & Neck',
  ENDOCRINE: 'Endocrine',
  SKIN: 'Skin',
  DERM: 'Skin',
  DERMATOPATHOLOGY: 'Skin',
  CNS: 'CNS & Neuropathology',
  NEURO: 'CNS & Neuropathology',
  BONE: 'Bone & Soft Tissue',
  SOFTTISSUE: 'Bone & Soft Tissue',
  'SOFT TISSUE': 'Bone & Soft Tissue',
  'BONE & SOFT TISSUE': 'Bone & Soft Tissue',
  HAEM: 'Haematopathology',
  HAEMATOPATHOLOGY: 'Haematopathology',
  LYMPH: 'Haematopathology',
  RENAL: 'Medical Renal',
  MEDICAL: 'Medical',
  CYTOLOGY: 'Cytology',
  CARDIOVASCULAR: 'Cardiovascular',
  PAEDIATRIC: 'Paediatric',
  PLACENTA: 'Placenta & Obstetric',
  FROZEN: 'Frozen Section',
  MOLECULAR: 'Molecular & Biomarkers',
  BIOMARKERS: 'Molecular & Biomarkers'
};

export function canonicalSystem(templateMeta) {
  const kind = String(templateMeta?.kind || '').toLowerCase();
  const id = String(templateMeta?.id || '').toLowerCase();
  if (kind === 'cytology' || /cytology|_fna$/.test(id)) return 'Cytology';
  if (id === 'renal_biopsy' || id === 'kidney_explant') return 'Medical Renal';
  if (id === 'liver_biopsy' || id === 'liver_explant' || id === 'liver_allograft_explant') return 'Medical Liver';
  if (id === 'skin_inflammatory') return 'Skin';
  const rawSys = String(templateMeta?.system || '').trim().toUpperCase();
  if (rawSys && SYSTEM_MAP[rawSys]) return SYSTEM_MAP[rawSys];
  const rawOrgan = String(templateMeta?.organ || '').trim().toUpperCase();
  if (rawOrgan && SYSTEM_MAP[rawOrgan]) return SYSTEM_MAP[rawOrgan];
  return templateMeta?.system || templateMeta?.organ || 'Other';
}

function isCytologyTemplate(t) {
  return String(t?.kind || '').toLowerCase() === 'cytology' || /cytology|_fna$/i.test(String(t?.id || ''));
}

function cleanOptionText(raw) {
  if (typeof raw === 'string') return raw.trim();
  if (raw && typeof raw === 'object') return String(raw.label || raw.value || '').trim();
  return '';
}

function isMeaningfulEntityOption(text) {
  const s = String(text || '').trim();
  if (s.length < 3 || s.length > 180) return false;
  if (BOILERPLATE_OPTION_RE.test(s)) return false;
  if (/^\d+(?:\.\d+)?\s*(?:mm|cm|%|hpf)?$/i.test(s)) return false;
  if (/^(?:present|absent|not\s+identified|cannot\s+be|no\s+evidence\s+of\s+malignancy|negative\s+for\s+malignancy)/i.test(s)) {
    return false;
  }
  return true;
}

function scoreDiagnosticField(field, templateId) {
  if (!field || !Array.isArray(field.options) || field.options.length === 0) return -1;
  const id = String(field.id || '');
  const label = String(field.label || '');
  const overrideIds = TEMPLATE_FIELD_OVERRIDES[templateId];
  if (overrideIds && overrideIds.includes(id)) {
    return 200 - overrideIds.indexOf(id) * 10;
  }
  if (EXCLUDED_FIELD_ID_RE.test(id)) return -1;
  const primaryIdx = PRIMARY_FIELD_IDS.findIndex((p) => p.toLowerCase() === id.toLowerCase());
  if (primaryIdx >= 0) return 150 - primaryIdx;
  if (EXCLUDED_LABEL_RE.test(label) && !DIAGNOSTIC_LABEL_RE.test(label)) return -1;
  if (DIAGNOSTIC_LABEL_RE.test(label)) return 80 + (field.reference ? 15 : 0);
  if (field.reference && !EXCLUDED_LABEL_RE.test(label)) return 60;
  return -1;
}

export function extractTemplateEntities(templateMeta, schema) {
  const id = String(templateMeta?.id || schema?.id || '');
  const system = canonicalSystem(templateMeta);
  const isCytology = isCytologyTemplate(templateMeta);
  const fields = Array.isArray(schema?.fields) ? schema.fields : [];
  const hasReference = fields.some((f) => !!f.reference);

  if (NON_ENTITY_TEMPLATES.has(id)) {
    return {
      id,
      name: templateMeta?.name || schema?.name || id,
      organ: templateMeta?.organ || '',
      system,
      kind: templateMeta?.kind || '',
      isCytology,
      hasReference,
      primaryFieldId: '',
      entityFields: [],
      entities: []
    };
  }

  const scored = fields
    .map((f) => ({ field: f, score: scoreDiagnosticField(f, id) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  const primaryFieldId = scored[0]?.field?.id || '';
  const seenOpts = new Set();
  const entities = [];
  const entityFields = [];

  // Keep top diagnostic fields (all override fields, all dx* family pickers for cns_tumour, or up to 4 high-confidence fields)
  const overrideIds = TEMPLATE_FIELD_OVERRIDES[id];
  let selected;
  if (id === 'cns_tumour') {
    selected = fields
      .filter((f) => /^dx[A-Z]/.test(String(f.id || '')) && f.id !== 'dxFamily' && Array.isArray(f.options) && f.options.length > 0)
      .map((field) => ({ field, score: 150 }));
  } else if (overrideIds) {
    selected = scored.filter((x) => overrideIds.includes(x.field.id));
  } else {
    selected = scored.filter((x, idx) => idx === 0 || x.score >= 80).slice(0, 4);
  }
  const effectivePrimaryId = id === 'cns_tumour' ? 'dxFamily' : (primaryFieldId || selected[0]?.field?.id || '');

  for (const { field } of selected) {
    let addedForField = 0;
    for (const rawOpt of field.options || []) {
      const opt = cleanOptionText(rawOpt);
      if (!isMeaningfulEntityOption(opt)) continue;
      const dedupKey = opt.toLowerCase();
      if (seenOpts.has(dedupKey)) continue;
      seenOpts.add(dedupKey);
      entities.push({
        fieldId: field.id,
        option: opt
      });
      addedForField += 1;
    }
    if (addedForField > 0) entityFields.push(field.id);
  }

  // Add curated template-level fallback entities when options are purely descriptive
  const fallbacks = TEMPLATE_FALLBACK_ENTITIES[id] || [];
  for (const fb of fallbacks) {
    const key = fb.toLowerCase();
    if (!seenOpts.has(key)) {
      seenOpts.add(key);
      entities.push({
        fieldId: primaryFieldId || fields[0]?.id || '',
        option: fb
      });
    }
  }

  return {
    id,
    name: templateMeta?.name || schema?.name || id,
    organ: templateMeta?.organ || '',
    system,
    kind: templateMeta?.kind || '',
    isCytology,
    hasReference,
    primaryFieldId: effectivePrimaryId || entityFields[0] || '',
    entityFields,
    entities
  };
}

export async function buildEntityCatalog({ root = ROOT } = {}) {
  const manifestPath = path.join(root, 'templates', 'manifest.json');
  const manifestRaw = JSON.parse(await readFile(manifestPath, 'utf8'));
  const list = Array.isArray(manifestRaw) ? manifestRaw : (manifestRaw.templates || []);

  const templates = [];
  let totalEntities = 0;
  let coveredTemplates = 0;

  for (const meta of list) {
    const schemaPath = path.join(root, meta.schemaPath || path.join('schemas', `${meta.id}.json`));
    let schema;
    try {
      schema = JSON.parse(await readFile(schemaPath, 'utf8'));
    } catch {
      continue;
    }
    const entry = extractTemplateEntities(meta, schema);
    templates.push(entry);
    totalEntities += entry.entities.length;
    if (entry.entities.length > 0) coveredTemplates += 1;
  }

  return {
    schema: ENTITY_CATALOG_SCHEMA,
    source: 'signout-app',
    templateCount: templates.length,
    coveredTemplateCount: coveredTemplates,
    totalEntities,
    templates
  };
}

export async function writeEntityCatalog({ root = ROOT } = {}) {
  const outDir = path.join(root, 'assets', 'shared');
  await mkdir(outDir, { recursive: true });
  const catalog = await buildEntityCatalog({ root });
  const outPath = path.join(outDir, 'entities.v1.json');
  await writeFile(outPath, JSON.stringify(catalog, null, 2) + '\n', 'utf8');
  return { outPath, catalog };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { outPath, catalog } = await writeEntityCatalog();
  console.log(
    `${outPath} written (${catalog.templateCount} templates, ${catalog.coveredTemplateCount} diagnostic templates, ${catalog.totalEntities} entities)`
  );
}
