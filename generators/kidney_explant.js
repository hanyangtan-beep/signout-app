// Kidney explant — native diseased kidneys (ADPKD/ARPKD, acquired cystic disease, XGP, end-stage
// medical kidney) and failed renal allograft nephrectomies (Banff 2022 rejection, BKV, CNI, thrombosis).

import { stripDot, letteredBlockKey, checks } from './_house.js';
import { renderDiagnosis } from '../src/synoptic.js';

const lettered = (part, ctx) => (ctx?.parts?.length || 1) > 1;
const cap1 = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const int = (x) => { const n = parseInt(String(x ?? '').trim(), 10); return Number.isFinite(n) && n > 0 ? n : null; };
const withCm = (s) => (/\b(cm|mm)\b/i.test(s) ? s : `${s} cm`);

const isAllograft = (v) => v.context === 'Failed renal allograft';

export function specimenName(part) {
  const v = part.values;
  const side = v.side && v.side !== 'Not specified' ? `${v.side.toLowerCase()}, ` : '';
  return isAllograft(v) ? `Renal allograft, ${side}transplant nephrectomy` : `Native kidney, ${side}nephrectomy`;
}

export function macro(part, ctx) {
  if (ctx?.options && ctx.options.macro === false) return '';
  const v = part.values;
  const out = [];
  const noun = isAllograft(v) ? 'a failed renal allograft nephrectomy specimen' : 'a native nephrectomy specimen';
  const w = int(v.weight);
  const dim = stripDot(v.dimensions);
  const measures = [w ? `weighing ${w} g` : '', dim ? `measuring ${withCm(dim)}` : ''].filter(Boolean).join(' and ');
  out.push(`Received in formalin is ${noun}${measures ? ` ${measures}` : ''}.`);
  if (v.cutSurface) out.push(`On sectioning, the parenchyma shows ${v.cutSurface.toLowerCase()}.`);
  const cyst = stripDot(v.maxCystCm);
  if (cyst) out.push(`The largest cyst measures ${withCm(cyst)} in diameter.`);
  if (v.vessels && v.vessels !== 'Not identified / fragmented') out.push(`Hilar vessels show: ${v.vessels.toLowerCase()}.`);
  const b = int(v.blocks);
  if (b) out.push(`Representative sections are submitted in ${b} block${b === 1 ? '' : 's'}.`);
  const notes = stripDot(v.macroNotes);
  if (notes) out.push(`${cap1(notes)}.`);
  return `(${part.label}) ${out.join(' ')}`;
}

export const blockKey = (part, ctx) => letteredBlockKey(part, ctx, { lettered, strip: stripDot });

const NATIVE_PROSE = {
  'Autosomal dominant polycystic kidney disease (ADPKD)': 'Sections show renal parenchyma extensively replaced by numerous cysts of variable size lined by flattened to cuboidal epithelium, separated by compressed, fibrotic renal parenchyma with marked nephron loss.',
  'Autosomal recessive polycystic kidney disease (ARPKD)': 'Sections show radially oriented fusiform dilatation of collecting ducts extending from medulla to cortex, lined by uniform cuboidal epithelium.',
  'Acquired cystic kidney disease': 'Sections show end-stage contracted renal parenchyma containing multiple cortical and medullary cysts lined by flattened, cuboidal and focally eosinophilic/atypical epithelium.',
  'End-stage renal disease (diabetic nephropathy)': 'Sections show advanced diabetic nephropathy with diffuse and nodular (Kimmelstiel-Wilson) mesangial expansion, extensive global glomerulosclerosis, arteriolar hyalinosis and advanced interstitial fibrosis and tubular atrophy.',
  'End-stage renal disease (hypertensive nephrosclerosis)': 'Sections show advanced arterionephrosclerosis with severe fibrointimal thickening of arcuate and interlobular arteries, arteriolar hyalinosis, ischaemic glomerular collapse/sclerosis and advanced interstitial fibrosis and tubular atrophy.',
  'End-stage renal disease (chronic glomerulonephritis, NOS)': 'Sections show end-stage renal parenchyma with extensive global glomerulosclerosis, severe tubular atrophy and interstitial fibrosis, precluding definitive subtyping of the underlying glomerulopathy.',
  'Chronic pyelonephritis / reflux nephropathy': 'Sections show broad corticomedullary scars with dense chronic interstitial inflammation, thyroidisation of atrophic tubules, periglomerular fibrosis and pelvicalyceal chronic inflammation.',
  'Xanthogranulomatous pyelonephritis': 'Sections show destructive chronic inflammation replacing the renal parenchyma, composed of sheets of lipid-laden foamy macrophages, lymphocytes, plasma cells, neutrophils and multinucleated giant cells.',
  'End-stage obstructive nephropathy / hydronephrosis': 'Sections show marked pelvicalyceal dilatation with severe cortical thinning, diffuse tubular atrophy, interstitial fibrosis and glomerulosclerosis.'
};

const ALLOGRAFT_PROSE = {
  'Chronic active T-cell-mediated rejection': 'Sections of the failed renal allograft show chronic active T-cell-mediated rejection with interstitial mononuclear inflammation (including within areas of IFTA), tubulitis and chronic allograft arteriopathy characterised by concentric fibrointimal thickening with subendothelial mononuclear inflammation.',
  'Active T-cell-mediated rejection': 'Sections of the failed renal allograft show active T-cell-mediated rejection with dense interstitial mononuclear inflammation, lymphocytic tubulitis and/or intimal arteritis.',
  'Chronic active antibody-mediated rejection': 'Sections of the failed renal allograft show chronic active antibody-mediated rejection with microvascular inflammation (glomerulitis and peritubular capillaritis) and transplant glomerulopathy with glomerular basement membrane double contours.',
  'Active antibody-mediated rejection': 'Sections of the failed renal allograft show active antibody-mediated rejection with microvascular inflammation (glomerulitis and peritubular capillaritis), endothelial swelling and fibrin thrombi.',
  'Mixed T-cell-mediated and antibody-mediated rejection': 'Sections of the failed renal allograft show features of both T-cell-mediated rejection (interstitial inflammation, tubulitis and/or arteritis) and antibody-mediated rejection (microvascular inflammation and/or transplant glomerulopathy).',
  'Severe chronic allograft nephropathy / IFTA': 'Sections of the failed renal allograft show severe interstitial fibrosis and tubular atrophy (IFTA), extensive global glomerulosclerosis and advanced vascular sclerosis without significant active rejection.',
  'BK polyomavirus nephropathy': 'Sections of the failed renal allograft show tubulointerstitial nephritis with enlarged tubular epithelial nuclei containing basophilic ground-glass intranuclear viral inclusions.',
  'Calcineurin inhibitor nephrotoxicity': 'Sections of the failed renal allograft show striped interstitial fibrosis and tubular atrophy accompanied by prominent nodular arteriolar hyalinosis and isometric tubular vacuolisation.',
  'Allograft vascular thrombosis with infarction': 'Sections of the failed renal allograft show extensive coagulative cortical and medullary infarction secondary to renal vascular thrombosis.',
  'Recurrent primary glomerular disease': 'Sections of the failed renal allograft show features of recurrent primary glomerular disease superimposed on chronic parenchymal scarring.',
  'Post-transplant lymphoproliferative disorder (PTLD)': 'Sections of the failed renal allograft show a destructive lymphoid proliferation in keeping with post-transplant lymphoproliferative disorder (PTLD).'
};

const AF_CATCMR = 'Chronic active T-cell-mediated rejection (chronic allograft arteriopathy / tubulitis)';
const AF_CAABMR = 'Chronic active antibody-mediated rejection (transplant glomerulopathy / peritubular capillaritis)';
const AF_C4D = 'C4d positive in peritubular capillaries';
const AF_BKV = 'Polyomavirus nephropathy (SV40 positive)';
const AF_TMA = 'Thrombotic microangiopathy';
const AF_CNI = 'Calcineurin inhibitor nephrotoxicity (isometric tubular vacuolation / nodular arteriolar hyalinosis)';
const AF_THROMB = 'Renal vein or artery thrombosis with cortical infarction';

const ALLOGRAFT_FEATURE_MICRO = {
  [AF_CATCMR]: 'Features of chronic active T-cell-mediated rejection are present, including chronic allograft arteriopathy and tubulitis.',
  [AF_CAABMR]: 'Features of chronic active antibody-mediated rejection are present, with transplant glomerulopathy and peritubular capillaritis.',
  [AF_C4D]: 'Immunohistochemistry demonstrates C4d positivity in peritubular capillaries.',
  [AF_BKV]: 'Tubular epithelial nuclei exhibit viral inclusions with SV40 positivity, in keeping with polyomavirus nephropathy.',
  [AF_TMA]: 'Features of thrombotic microangiopathy are present with fibrin thrombi in glomerular capillaries and arterioles.',
  [AF_CNI]: 'Features of calcineurin inhibitor nephrotoxicity are present, including isometric tubular vacuolation and nodular arteriolar hyalinosis.',
  [AF_THROMB]: 'Renal vascular thrombosis is present with associated coagulative cortical infarction.'
};

const ALLOGRAFT_FEATURE_DX = {
  [AF_CATCMR]: 'Chronic active T-cell-mediated rejection (chronic allograft arteriopathy and tubulitis)',
  [AF_CAABMR]: 'Chronic active antibody-mediated rejection (transplant glomerulopathy and peritubular capillaritis)',
  [AF_C4D]: 'Peritubular capillary C4d positive',
  [AF_BKV]: 'Polyomavirus nephropathy (SV40 positive)',
  [AF_TMA]: 'Thrombotic microangiopathy',
  [AF_CNI]: 'Calcineurin inhibitor nephrotoxicity',
  [AF_THROMB]: 'Renal vascular thrombosis with cortical infarction'
};

const INC_PAP_ADENOMA = 'Papillary adenoma';
const INC_CCRCC = 'Clear cell renal cell carcinoma';
const INC_PRCC = 'Papillary renal cell carcinoma';
const INC_ACDRCC = 'Acquired cystic disease-associated renal cell carcinoma';
const INC_PTLD = 'Post-transplant lymphoproliferative disorder (PTLD)';

const INCIDENTAL_NEOPLASIA_MICRO = {
  [INC_PAP_ADENOMA]: 'An incidental papillary adenoma is identified, composed of bland cuboidal cells forming papillary and tubular structures.',
  [INC_CCRCC]: 'An incidental clear cell renal cell carcinoma is identified, composed of nests and acini of clear cells within a delicate branching capillary network.',
  [INC_PRCC]: 'An incidental papillary renal cell carcinoma is identified, composed of papillary and tubulopapillary structures lined by atypical cuboidal to columnar cells.',
  [INC_ACDRCC]: 'An incidental acquired cystic disease-associated renal cell carcinoma is identified, showing eosinophilic cells with cribriform and microcystic architecture and intratumoural oxalate crystals.',
  [INC_PTLD]: 'An incidental post-transplant lymphoproliferative disorder (PTLD) is identified, composed of an atypical lymphoid infiltrate effacing the renal parenchyma.'
};

const INCIDENTAL_NEOPLASIA_DX = {
  [INC_PAP_ADENOMA]: 'Incidental papillary adenoma',
  [INC_CCRCC]: 'Incidental clear cell renal cell carcinoma',
  [INC_PRCC]: 'Incidental papillary renal cell carcinoma',
  [INC_ACDRCC]: 'Incidental acquired cystic disease-associated renal cell carcinoma',
  [INC_PTLD]: 'Incidental post-transplant lymphoproliferative disorder (PTLD)'
};

const isIncidentalRcc = (s) => Boolean(s && /\b(?:RCC|renal cell carcinoma)\b/i.test(s));

export function microscopy(part) {
  const v = part.values;
  const out = [];
  const dx = isAllograft(v) ? v.allograftDx : v.nativeDx;
  const af = isAllograft(v) && Array.isArray(v.allograftFeatures) ? v.allograftFeatures : [];
  const hasIncTumour = Boolean(v.incidentalTumour && v.incidentalTumour !== 'None identified');
  const incNeo = v.incidentalNeoplasia && v.incidentalNeoplasia !== 'None' ? v.incidentalNeoplasia : '';

  if (dx === 'Other (specify)') {
    const custom = stripDot(v.dxOther);
    out.push(custom ? `Sections show renal parenchyma with features of ${custom.toLowerCase()}.` : 'Sections show renal parenchyma.');
  } else {
    out.push((isAllograft(v) ? ALLOGRAFT_PROSE[dx] : NATIVE_PROSE[dx]) || 'Sections show end-stage renal parenchyma.');
  }

  if (isAllograft(v) && Array.isArray(v.banffFeatures) && v.banffFeatures.length) {
    out.push(`Additional Banff features noted include ${list(v.banffFeatures.map((x) => x.toLowerCase()))}.`);
  }

  for (const feat of af) {
    if (feat === AF_C4D && v.c4d && v.c4d !== 'Not performed') continue;
    out.push(ALLOGRAFT_FEATURE_MICRO[feat] || `Additional allograft feature: ${feat}.`);
  }

  if (Array.isArray(v.parenchymalFeatures) && v.parenchymalFeatures.length) {
    out.push(`Background parenchymal findings include ${list(v.parenchymalFeatures.map((x) => x.toLowerCase()))}.`);
  }

  if (isAllograft(v)) {
    if (v.c4d && v.c4d !== 'Not performed') out.push(`Immunohistochemistry for C4d in peritubular capillaries is ${v.c4d.toLowerCase()}.`);
    if (v.sv40 && v.sv40 !== 'Not performed') out.push(`Immunohistochemistry for SV40 (BK polyomavirus) is ${v.sv40.toLowerCase()}.`);
  }

  if (hasIncTumour) {
    out.push(`Incidental neoplasm: ${v.incidentalTumour}.`);
  }
  if (incNeo) {
    out.push(INCIDENTAL_NEOPLASIA_MICRO[incNeo] || `An incidental ${incNeo.toLowerCase()} is identified.`);
    if (incNeo === INC_PAP_ADENOMA && !hasIncTumour) {
      out.push('No renal cell carcinoma or other malignancy is identified.');
    }
  }
  if (!hasIncTumour && !incNeo) {
    out.push('No renal cell carcinoma or other malignancy is identified.');
  }

  const notes = stripDot(v.morphNotes);
  if (notes) out.push(`${cap1(notes)}.`);
  return `(${part.label}) ${out.join(' ')}`;
}

export function diagnosis(part) {
  const v = part.values;
  const side = v.side && v.side !== 'Not specified' ? `${v.side.toLowerCase()}, ` : '';
  const head = isAllograft(v) ? `(${part.label}) RENAL ALLOGRAFT, ${side}transplant nephrectomy` : `(${part.label}) NATIVE KIDNEY, ${side}nephrectomy`;
  const dx = isAllograft(v) ? v.allograftDx : v.nativeDx;
  const af = isAllograft(v) && Array.isArray(v.allograftFeatures) ? v.allograftFeatures : [];
  const hasIncTumour = Boolean(v.incidentalTumour && v.incidentalTumour !== 'None identified');
  const incNeo = v.incidentalNeoplasia && v.incidentalNeoplasia !== 'None' ? v.incidentalNeoplasia : '';

  const main = dx === 'Other (specify)' ? (stripDot(v.dxOther).toUpperCase() || 'END-STAGE RENAL PARENCHYMA (see description)') : dx.toUpperCase();
  const lines = [main];
  for (const feat of af) {
    if (feat === AF_C4D && v.c4d && v.c4d !== 'Not performed') continue;
    lines.push(ALLOGRAFT_FEATURE_DX[feat] || feat);
  }
  if (isAllograft(v) && v.c4d && v.c4d !== 'Not performed') lines.push(`Peritubular capillary C4d: ${v.c4d}`);
  if (hasIncTumour) lines.push(`Incidental neoplasm: ${v.incidentalTumour}`);
  if (incNeo) {
    lines.push(INCIDENTAL_NEOPLASIA_DX[incNeo] || `Incidental ${incNeo.toLowerCase()}`);
    if (incNeo === INC_PAP_ADENOMA && !hasIncTumour) lines.push('No malignancy identified');
  }
  if (!hasIncTumour && !incNeo) lines.push('No malignancy identified');
  return renderDiagnosis(head, lines);
}

export function flags(parts) {
  const out = [];
  for (const p of parts || []) {
    const v = p.values || {};
    const noIncNeo = !v.incidentalNeoplasia || v.incidentalNeoplasia === 'None';
    if (!isAllograft(v) && v.nativeDx === 'Autosomal dominant polycystic kidney disease (ADPKD)' && v.incidentalTumour === 'None identified' && noIncNeo) {
      out.push('adpkdNoMalignancy');
    }
    if (isAllograft(v)) out.push('banffCorrelate');
    if (isIncidentalRcc(v.incidentalTumour) || isIncidentalRcc(v.incidentalNeoplasia)) out.push('incidentalRccSynoptic');
  }
  return [...new Set(out)];
}

export function validate(part) {
  const v = part.values;
  const { out, at, err, warn } = checks();
  const info = (m, f) => at('info', m, f);
  const dx = isAllograft(v) ? v.allograftDx : v.nativeDx;
  const af = isAllograft(v) && Array.isArray(v.allograftFeatures) ? v.allograftFeatures : [];
  const incNeo = v.incidentalNeoplasia && v.incidentalNeoplasia !== 'None' ? v.incidentalNeoplasia : '';

  if (dx === 'Other (specify)' && !stripDot(v.dxOther)) err('Specify the diagnosis.', 'dxOther');

  if (isAllograft(v)) {
    if (/antibody-mediated|Mixed/i.test(v.allograftDx) && v.c4d === 'Not performed' && !af.includes(AF_C4D)) {
      warn('Antibody-mediated rejection (Banff 2022): record peritubular capillary C4d status.', 'c4d');
    }
    if (v.allograftDx === 'BK polyomavirus nephropathy' && v.sv40 !== 'Positive in tubular epithelial nuclei' && !af.includes(AF_BKV)) {
      warn('BK polyomavirus nephropathy should be confirmed with SV40 immunohistochemistry.', 'sv40');
    }
    if (v.allograftDx === 'BK polyomavirus nephropathy' || v.sv40 === 'Positive in tubular epithelial nuclei' || af.includes(AF_BKV)) {
      info(
        'Polyomavirus nephropathy (SV40): notify the transplant team for viral load monitoring and immunosuppression review.',
        af.includes(AF_BKV) ? 'allograftFeatures' : 'sv40'
      );
    }
  } else if (v.nativeDx === 'Acquired cystic kidney disease' && v.incidentalTumour === 'None identified' && !incNeo) {
    info('Acquired cystic kidney disease carries a high risk of incidental ACD-RCC; ensure solid/haemorrhagic areas are thoroughly sampled.', 'incidentalTumour');
  }

  if (isIncidentalRcc(v.incidentalTumour)) {
    warn(
      'Incidental renal cell carcinoma identified: use the full Kidney Carcinoma synoptic template (kidney_carcinoma) for formal pTNM staging and notify the clinical team.',
      'incidentalTumour'
    );
  }
  if (isIncidentalRcc(incNeo)) {
    warn(
      'Incidental renal cell carcinoma identified: use the full Kidney Carcinoma synoptic template (kidney_carcinoma) for formal pTNM staging and notify the clinical team.',
      'incidentalNeoplasia'
    );
  }

  if (incNeo === INC_PTLD || (isAllograft(v) && v.allograftDx === INC_PTLD)) {
    warn(
      'Post-transplant lymphoproliferative disorder (PTLD): perform EBER ISH and lymphoid immunophenotyping to classify the proliferation.',
      incNeo === INC_PTLD ? 'incidentalNeoplasia' : 'allograftDx'
    );
  }

  return out;
}

export default { specimenName, macro, blockKey, microscopy, diagnosis, flags, validate };
