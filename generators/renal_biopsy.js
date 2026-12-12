// Medical renal biopsy — synoptic report (Banff 2022/2024 / Oxford MEST-C / ISN-RPS / RPS Diabetic).
import { renderSynoptic, renderDiagnosis } from '../src/synoptic.js';
import {
  deriveOxfordFromCounts,
  classifyBanffAllograft,
  joinBanffScores,
  ifGradeNum,
} from '../src/renalalgo.js';
import { stripDot, checks } from './_house.js';

const int = (v) => { const n = parseInt(String(v ?? '').trim(), 10); return Number.isFinite(n) ? n : null; };
const num = (v) => { const n = parseFloat(String(v ?? '').trim()); return Number.isFinite(n) ? n : null; };
const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));
const uc1 = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const lettered = (part, ctx) => new Set((ctx?.case?.parts || []).map((p) => p.label)).size > 1;

function joinProseList(items) {
  const clean = items.filter(Boolean);
  if (!clean.length) return '';
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]} and ${clean[1]}`;
  return `${clean.slice(0, -1).join(', ')} and ${clean[clean.length - 1]}`;
}

export function specimenName(part) {
  const v = part.values;
  const typed = stripDot(v.specimenName);
  if (typed) return uc1(typed);
  if (/transplant/i.test(v.biopsyContext || '')) return 'Transplant kidney, needle core biopsy';
  const lat = v.laterality && !/Not specified|Transplant/i.test(v.laterality) ? `${v.laterality} ` : '';
  return `${uc1(`${lat}native kidney`)}, needle core biopsy`;
}

export function specimens(parts) {
  return parts.map((p) => `(${p.label}) ${specimenName(p)}`).join('\n');
}

export function macro(part, ctx) {
  if (ctx?.options && ctx.options.macro === false) return '';
  const v = part.values;
  const tag = lettered(part, ctx) ? `(${part.label}) ` : '';
  const c = int(v.coresCount);
  return `${tag}Received for medical renal evaluation ${c === 1 ? 'is 1 needle core' : `are ${c || 'multiple'} needle cores`} of renal tissue, apportioned for light microscopy, immunofluorescence and electron microscopy.`;
}

function dxLabel(v) {
  const d = v.primaryDx || 'IgA nephropathy';
  if (/specify/i.test(d) && stripDot(v.primaryDxOther)) return uc1(stripDot(v.primaryDxOther));
  return d;
}

const DX_MORPH = {
  'IgA nephropathy': 'Glomeruli show mesangial matrix expansion and variable mesangial hypercellularity, with or without endocapillary hypercellularity, segmental glomerulosclerosis, crescents and tubular erythrocyte casts.',
  'Lupus nephritis (ISN/RPS)': 'Glomeruli demonstrate immune-complex-mediated proliferative and/or membranous lesions with endocapillary hypercellularity, hyaline wire-loop subendothelial deposits, karyorrhexis and variable cellular or fibrocellular crescents.',
  'Membranous nephropathy (PLA2R-associated / secondary)': 'Glomeruli exhibit diffuse, uniform glomerular basement membrane thickening with subepithelial silver-positive projections and pinhole lucencies on methenamine silver stain, typically without significant endocapillary hypercellularity.',
  'Minimal change disease': 'Glomeruli appear unremarkable on light microscopy with normocellular mesangium, patent capillary loops and intact tubulointerstitial architecture; diagnosis rests on diffuse podocyte foot process effacement on electron microscopy with negative immunofluorescence.',
  'Focal segmental glomerulosclerosis (FSGS)': 'Segmental obliteration of glomerular capillary tufts by hyaline insudates, foam cells and increased extracellular matrix with adhesions to Bowman capsule involves a subset of glomeruli.',
  'Diabetic nephropathy (RPS)': 'Glomeruli show diffuse mesangial matrix expansion, glomerular basement membrane thickening, nodular mesangial sclerosis (Kimmelstiel-Wilson nodules), exudative hyaline lesions and prominent afferent and efferent arteriolar hyalinosis.',
  'Pauci-immune crescentic glomerulonephritis (ANCA-associated)': 'Glomeruli show focal-to-diffuse necrotising and crescentic glomerulonephritis with fibrinoid necrosis of capillary tufts, glomerular basement membrane rupture and cellular or fibrocellular crescents in the absence of significant immune deposits.',
  'Immune complex-mediated MPGN / C3 glomerulopathy': 'Glomeruli display accentuated lobular architecture with mesangial and endocapillary hypercellularity and widespread glomerular basement membrane double contours on silver stain.',
  'Thrombotic microangiopathy (TMA)': 'Glomerular capillary loops and arterioles show endothelial swelling, mesangiolysis, fragmented erythrocytes, fibrin thrombi and mucoid intimal hyperplasia with ischaemic wrinkling of capillary walls.',
  'Acute tubular injury / necrosis (ATN)': 'Proximal and distal tubules show epithelial flattening, loss of brush border, cytoplasmic vacuolation, apical blebbing, luminal cellular debris and mitotic regeneration with interstitial oedema and unremarkable glomeruli.',
  'Acute tubulointerstitial nephritis (AIN)': 'Interstitium is expanded by oedema and a dense inflammatory infiltrate of lymphocytes, plasma cells and variable eosinophils accompanied by lymphocytic tubulitis, while glomeruli and vessels are spared.',
  'Renal amyloidosis (AL / AA)': 'Glomerular mesangium, capillary walls and/or arterioles contain amorphous, acellular eosinophilic deposits that are weakly PAS-positive, silver-negative and show Congo red apple-green birefringence under polarised light.',
  'Light chain cast nephropathy / MGRS': 'Distal tubules contain fractured, polychromatophilic Tamm-Horsfall-associated protein casts surrounded by cellular and giant cell reactions with acute tubular injury and monotypic light-chain restriction.',
  'Hypertensive arterionephrosclerosis': 'Arteries and arterioles show fibrointimal thickening, medial hypertrophy and arteriolar hyalinosis accompanied by global ischaemic glomerulosclerosis, wrinkling of glomerular capillary tufts and patchy cortical scarring.',
  'Allograft: No evidence of rejection (Banff Category 1)': 'Allograft cortex shows intact glomerular capillary loops, no significant interstitial inflammation or tubulitis, no arteritis and negative C4d without active rejection.',
  'Allograft: Borderline changes suspicious for acute TCMR (Banff Category 3)': 'Focal interstitial mononuclear inflammation is accompanied by mild lymphocytic tubulitis without intimal arteritis.',
  'Allograft: Acute T-cell-mediated rejection (TCMR, Banff Category 4)': 'Allograft cortex shows interstitial mononuclear inflammation with significant lymphocytic tubulitis and/or intimal arteritis involving arterial endothelium.',
  'Allograft: Chronic active T-cell-mediated rejection (Banff Category 4)': 'Significant mononuclear inflammation within areas of interstitial fibrosis and tubular atrophy is accompanied by lymphocytic tubulitis and/or chronic allograft arteriopathy with mononuclear intimal infiltration.',
  'Allograft: Active antibody-mediated rejection (AMR, Banff Category 2)': 'Microvascular inflammation with glomerulitis and/or peritubular capillaritis is accompanied by peritubular capillary C4d deposition and/or acute microvascular injury.',
  'Allograft: Chronic active antibody-mediated rejection (Banff Category 2)': 'Transplant glomerulopathy with glomerular basement membrane double contours is accompanied by active microvascular inflammation and/or peritubular capillary C4d deposition.',
  'Allograft: Polyomavirus (BK) nephropathy': 'Tubular epithelial cells show enlarged hyperchromatic ground-glass intranuclear viral inclusions, tubular injury and lymphoplasmacytic tubulointerstitial inflammation confirmed by nuclear SV40 immunostaining.',
  'Allograft: Calcineurin inhibitor (CNI) nephrotoxicity': 'Proximal tubules show isometric cytoplasmic vacuolation and arterioles display nodular peripheral medial arteriolar hyalinosis, with or without striped cortical fibrosis.',
  'Anti-GBM glomerulonephritis': 'Glomeruli show diffuse necrotising and crescentic glomerulonephritis with segmental fibrinoid necrosis, glomerular basement membrane rupture and cellular crescents.',
  'C3 glomerulopathy (C3GN / dense deposit disease)': 'Glomeruli display mesangial and membranoproliferative architecture with capillary-wall thickening and glomerular basement membrane double contours on silver stain.',
  'Post-infectious / infection-related glomerulonephritis': 'Glomeruli show diffuse global endocapillary hypercellularity with prominent intraluminal neutrophils and variable mesangial expansion.',
  'Monoclonal immunoglobulin deposition disease / PGNMID (MGRS)': 'Glomeruli show nodular mesangial matrix expansion and/or membranoproliferative capillary-wall thickening associated with monotypic immunoglobulin deposition.',
  'Thin basement membrane lesion / Alport spectrum': 'Glomeruli appear normocellular or mildly mesangial-expanded on light microscopy with preserved architecture and variable interstitial foam cells.',
};

const LM_PATTERN_PROSE = {
  'Normocellular / minimal change': 'Viable glomeruli appear normocellular with patent capillary loops and unremarkable glomerular basement membranes',
  'Mesangial proliferative': 'Viable glomeruli show mesangial matrix expansion and mesangial hypercellularity',
  'Endocapillary proliferative / exudative': 'Glomeruli show endocapillary hypercellularity with luminal leucocytes and capillary-loop narrowing',
  'Membranoproliferative (lobular with GBM double contours)': 'Glomeruli display accentuated lobular architecture with mesangial and endocapillary hypercellularity and glomerular basement membrane double contours',
  'Membranous (diffuse capillary-wall thickening / spikes)': 'Glomeruli show diffuse uniform capillary-wall thickening with subepithelial projections on silver stain',
  'Focal segmental glomerulosclerosis / collapse': 'A subset of glomeruli shows segmental tuft sclerosis and capillary collapse with adhesion to Bowman capsule',
  'Nodular glomerulosclerosis (Kimmelstiel-Wilson)': 'Glomeruli show diffuse and nodular mesangial matrix expansion forming Kimmelstiel-Wilson nodules',
  'Crescentic / necrotising glomerulonephritis': 'Glomeruli show necrotising and crescentic glomerulonephritis with tuft disruption and cellular or fibrocellular crescents',
  'Amorphous Congo-red positive amyloid deposits': 'Glomerular mesangium and capillary walls are expanded by amorphous acellular eosinophilic amyloid material',
  'Thrombotic microangiopathy (fibrin thrombi / mesangiolysis)': 'Glomeruli show endothelial swelling, mesangiolysis and intracapillary fibrin thrombi consistent with thrombotic microangiopathy',
  'Tubulointerstitial / cast-predominant injury': 'Glomeruli are relatively spared without primary proliferative glomerulonephritis',
};

const TUBULAR_PROSE = {
  'Acute tubular epithelial injury / simplification': 'acute tubular epithelial injury with simplification',
  'Erythrocyte casts': 'intratubular erythrocyte casts',
  'Fractured polychromatophilic casts with cellular reaction': 'fractured polychromatophilic casts with surrounding cellular reaction',
  'Interstitial oedema and eosinophil-rich infiltrate': 'interstitial oedema and an eosinophil-rich inflammatory infiltrate',
  'Lymphocytic tubulitis': 'lymphocytic tubulitis',
  'Isometric proximal tubular cytoplasmic vacuolation': 'isometric proximal tubular cytoplasmic vacuolation',
  'Basophilic ground-glass intranuclear viral inclusions': 'basophilic ground-glass intranuclear viral inclusions within tubular epithelium',
  'Foam cells in interstitium': 'interstitial foam cells',
};

const VASCULAR_PROSE = {
  'Fibrointimal thickening (arteriosclerosis)': 'fibrointimal arterial thickening',
  'Arteriolar hyalinosis (afferent / efferent)': 'afferent and efferent arteriolar hyalinosis',
  'Nodular peripheral medial arteriolar hyalinosis': 'nodular peripheral medial arteriolar hyalinosis',
  'Intimal arteritis / endarteritis': 'intimal arteritis',
  'Fibrinoid arterial necrosis': 'fibrinoid arterial necrosis',
  'Intraluminal thrombi / mucoid intimal hyperplasia': 'intraluminal thrombi and mucoid intimal hyperplasia',
};

const IF_PATTERN_PROSE = {
  'Negative / pauci-immune': 'Direct immunofluorescence is negative / pauci-immune',
  'Mesangial IgA-dominant / co-dominant (granular)': 'Direct immunofluorescence demonstrates dominant or co-dominant granular mesangial IgA staining',
  'Granular capillary-loop (subepithelial)': 'Direct immunofluorescence demonstrates diffuse granular capillary-loop staining',
  'Full-house mesangial and capillary-wall (IgG, IgA, IgM, C3, C1q)': 'Direct immunofluorescence demonstrates full-house granular mesangial and capillary-wall staining',
  'Linear glomerular basement membrane (IgG)': 'Direct immunofluorescence demonstrates linear glomerular basement membrane staining',
  'C3-dominant (>= 2 intensities above immunoglobulins)': 'Direct immunofluorescence demonstrates C3-dominant granular staining',
  'Granular mesangial and capillary-wall Ig-mediated MPGN': 'Direct immunofluorescence demonstrates granular mesangial and capillary-wall immunoglobulin and complement staining',
  'Monotypic light-chain restriction (kappa or lambda)': 'Direct immunofluorescence demonstrates monotypic light-chain-restricted staining',
  'Linear pseudo-accentuation of GBM and tubular basement membranes': 'Direct immunofluorescence shows mild linear pseudo-accentuation along glomerular and tubular basement membranes',
};

const C4D_PROSE = {
  'Negative (C4d0)': 'Peritubular capillary C4d is negative (C4d0)',
  'Minimal < 10% PTC (C4d1)': 'Peritubular capillary C4d shows minimal staining (C4d1)',
  'Focal 10-50% PTC (C4d2)': 'Peritubular capillary C4d shows focal linear staining (C4d2)',
  'Diffuse > 50% PTC (C4d3)': 'Peritubular capillary C4d shows diffuse linear staining (C4d3)',
};

const EM_GBM_PROSE = {
  'Normal thickness and trilaminar architecture': 'Glomerular basement membranes show normal thickness and trilaminar architecture',
  'Diffusely thickened lamina densa': 'Glomerular basement membranes show diffusely thickened lamina densa',
  'Uniformly attenuated / thinned lamina densa': 'Glomerular basement membranes show uniformly attenuated, thinned lamina densa',
  'Irregular splitting and basket-weave lamination of lamina densa': 'Glomerular basement membranes show irregular splitting and basket-weave lamination of the lamina densa',
  'Subepithelial spikes and intramembranous incorporation': 'Glomerular basement membranes show subepithelial projections and intramembranous deposit incorporation',
  'Double contours with mesangial / cellular interposition': 'Glomerular basement membranes show double contours with cellular interposition',
  'Subendothelial widening by electron-lucent fluffy material': 'Glomerular basement membranes show subendothelial widening by electron-lucent fluffy material',
};

const EM_FPE_PROSE = {
  Preserved: 'Podocyte foot processes are preserved',
  'Focal / segmental effacement': 'Podocyte foot processes show focal and segmental effacement',
  'Extensive / diffuse effacement': 'Podocyte foot processes show extensive diffuse effacement',
};

const isAllograft = (v) => /transplant|allograft/i.test(v?.biopsyContext || '');
const isIga = (v) => (v?.primaryDx || 'IgA nephropathy') === 'IgA nephropathy';
const isLupus = (v) => v?.primaryDx === 'Lupus nephritis (ISN/RPS)';
const isDiabetic = (v) => v?.primaryDx === 'Diabetic nephropathy (RPS)';
const isFsgs = (v) => v?.primaryDx === 'Focal segmental glomerulosclerosis (FSGS)';
const isMembranous = (v) => v?.primaryDx === 'Membranous nephropathy (PLA2R-associated / secondary)';
const isAmyloid = (v) => v?.primaryDx === 'Renal amyloidosis (AL / AA)';
const isPauciImmune = (v) => /Pauci-immune crescentic/i.test(v?.primaryDx || '');
const isAntiGbm = (v) => v?.primaryDx === 'Anti-GBM glomerulonephritis';

function oxfordScore(v) {
  const parts = [v.oxfordM, v.oxfordE, v.oxfordS, v.oxfordT, v.oxfordC]
    .filter((x) => x && !/^Not scored$/i.test(x));
  return parts.length ? parts.join(' ') : stripDot(v.mestcScore);
}

function lupusClassValue(v) {
  const lc = stripDot(v.lupusClass);
  return lc && !/^Not specified$/i.test(lc) ? lc : '';
}

function rpsDiabeticValue(v) {
  if (!isDiabetic(v)) return '';
  const rps = stripDot(v.rpsDiabeticClass);
  if (!rps || /^Not specified$/i.test(rps)) return '';
  // Strip any textbook percentage threshold so released-report prose stays clean.
  return rps.replace(/,\s*>\s*50%\s*global\s*sclerosis/i, '');
}

function effectiveBanffScores(v) {
  const typed = stripDot(v.banffScores);
  if (typed) return typed;
  if (!isAllograft(v)) return '';
  return joinBanffScores(v);
}

function composeLmSummary(v) {
  const typed = stripDot(v.lmSummary);
  if (typed) return typed;

  const pat = stripDot(v.lmPattern);
  const tubs = Array.isArray(v.tubularFindings) ? v.tubularFindings.filter(Boolean) : [];
  const vascs = Array.isArray(v.vascularFindings) ? v.vascularFindings.filter(Boolean) : [];
  const hasCongo = Boolean(v.congoRed && !/^Not performed$/i.test(v.congoRed));
  const hasSv40 = Boolean(v.sv40Ihc && !/^Not performed$/i.test(v.sv40Ihc));

  if (!pat && !tubs.length && !vascs.length && !hasCongo && !hasSv40) {
    return DX_MORPH[v.primaryDx || ''] || '';
  }

  const sentences = [];
  const tot = int(v.glomTotal);
  const gs = int(v.glomGlobalScl);
  const ss = int(v.glomSegScl);
  const cr = int(v.glomCrescents);
  const nec = int(v.glomNecrosis);
  const ifta = num(v.iftaPct);

  if (tot !== null) {
    const details = [];
    if (gs !== null) details.push(gs === 0 ? 'none globally sclerosed' : `${gs} globally sclerosed`);
    if (ss !== null && ss > 0) details.push(`${ss} segmentally sclerosed`);
    if (cr !== null && cr > 0) details.push(`${cr} with cellular or fibrocellular crescents`);
    if (nec !== null && nec > 0) details.push(`${nec} with fibrinoid necrosis or karyorrhexis`);
    sentences.push(`Sections contain ${tot} ${tot === 1 ? 'glomerulus' : 'glomeruli'}${details.length ? ` (${joinProseList(details)})` : ''}`);
  }

  if (pat) {
    sentences.push(LM_PATTERN_PROSE[pat] || uc1(pat));
  }

  if (tubs.length) {
    const mapped = tubs.map((t) => TUBULAR_PROSE[t] || t.toLowerCase());
    sentences.push(`The tubulointerstitial compartment shows ${joinProseList(mapped)}`);
  }
  if (ifta !== null) {
    sentences.push(`Interstitial fibrosis and tubular atrophy involve approximately ${fmt(ifta)}% of the sampled cortex`);
  }

  if (vascs.length) {
    const onlyUnremarkable = vascs.length === 1 && vascs[0] === 'Unremarkable arteries and arterioles';
    if (onlyUnremarkable) {
      sentences.push('Sampled arteries and arterioles are unremarkable');
    } else {
      const mapped = vascs
        .filter((x) => x !== 'Unremarkable arteries and arterioles')
        .map((x) => VASCULAR_PROSE[x] || x.toLowerCase());
      if (mapped.length) sentences.push(`Arteries and arterioles show ${joinProseList(mapped)}`);
    }
  }

  if (hasCongo) {
    sentences.push(
      /^Positive/i.test(v.congoRed)
        ? 'Congo red special stain is positive with apple-green birefringence under polarised light'
        : 'Congo red special stain is negative for amyloid'
    );
  }
  if (hasSv40) {
    sentences.push(
      /^Positive/i.test(v.sv40Ihc)
        ? 'SV40 immunohistochemistry shows nuclear positivity in tubular epithelial cells'
        : 'SV40 immunohistochemistry is negative'
    );
  }

  return sentences.join('. ');
}

function composeIfSummary(v) {
  const typed = stripDot(v.ifSummary);
  if (typed) return typed;

  const ifGlom = int(v.ifGlomCount);
  const pat = stripDot(v.ifPattern);
  const reactants = [
    ['IgG', stripDot(v.ifIgG)],
    ['IgA', stripDot(v.ifIgA)],
    ['IgM', stripDot(v.ifIgM)],
    ['C3', stripDot(v.ifC3)],
    ['C1q', stripDot(v.ifC1q)],
    ['kappa', stripDot(v.ifKappa)],
    ['lambda', stripDot(v.ifLambda)],
  ];
  const anyReactant = reactants.some(([, val]) => Boolean(val));
  const c4d = v.ifC4d && !/^Not performed$/i.test(v.ifC4d) ? stripDot(v.ifC4d) : '';

  if (ifGlom === null && !pat && !anyReactant && !c4d) return '';

  const sentences = [];
  if (ifGlom !== null) {
    sentences.push(`Immunofluorescence tissue contains ${ifGlom} ${ifGlom === 1 ? 'glomerulus' : 'glomeruli'}`);
  }
  if (pat) {
    sentences.push(IF_PATTERN_PROSE[pat] || `Direct immunofluorescence shows ${pat.toLowerCase()}`);
  }

  const pos = reactants.filter(([, val]) => val && !/^Negative$/i.test(val)).map(([name, val]) => `${name} (${val})`);
  const neg = reactants.filter(([, val]) => /^Negative$/i.test(val)).map(([name]) => name);

  if (pos.length && neg.length) {
    sentences.push(`Staining is positive for ${joinProseList(pos)}, while ${joinProseList(neg)} ${neg.length === 1 ? 'is' : 'are'} negative`);
  } else if (pos.length) {
    sentences.push(`Staining is positive for ${joinProseList(pos)}`);
  } else if (neg.length) {
    sentences.push(`Staining is negative for ${joinProseList(neg)}`);
  }

  if (c4d) {
    sentences.push(C4D_PROSE[c4d] || `Peritubular capillary C4d: ${c4d}`);
  }

  return sentences.join('. ');
}

function composeEmSummary(v) {
  const typed = stripDot(v.emSummary);
  if (typed) return typed;

  const status = stripDot(v.emStatus);
  if (status === 'Pending') {
    return 'Electron microscopy is pending and will be reported in a supplementary report';
  }
  if (status === 'Not performed') {
    return 'Electron microscopy was not performed';
  }

  const fpe = stripDot(v.emFootProcess);
  const gbm = stripDot(v.emGbm);
  const deps = Array.isArray(v.emDeposits) ? v.emDeposits.filter(Boolean) : [];

  if (!fpe && !gbm && !deps.length) return '';

  const sentences = [];
  if (gbm) sentences.push(EM_GBM_PROSE[gbm] || uc1(gbm));
  if (fpe) sentences.push(EM_FPE_PROSE[fpe] || `Podocyte foot processes: ${fpe.toLowerCase()}`);
  if (deps.length) {
    if (deps.length === 1 && deps[0] === 'No electron-dense immune-type deposits') {
      sentences.push('No electron-dense immune-type deposits are identified');
    } else {
      const mapped = deps.map((d) => d.charAt(0).toLowerCase() + d.slice(1));
      sentences.push(`Ultrastructural examination demonstrates ${joinProseList(mapped)}`);
    }
  }

  return sentences.join('. ');
}

export function synoptic(part, ctx) {
  const v = part.values;
  const item = (label, value) => (value !== '' && value !== null && value !== undefined ? { label, value } : null);
  const tot = int(v.glomTotal);
  const gs = int(v.glomGlobalScl);
  const ss = int(v.glomSegScl);
  const cr = int(v.glomCrescents);
  const nec = int(v.glomNecrosis);
  const art = int(v.arteriesCount);
  const ifta = num(v.iftaPct);

  const lm = composeLmSummary(v);
  const ifs = composeIfSummary(v);
  const ems = composeEmSummary(v);
  const banffStr = effectiveBanffScores(v);

  const mestc = isIga(v) ? oxfordScore(v) : '';
  const lc = isLupus(v) ? lupusClassValue(v) : '';
  const ai = isLupus(v) ? stripDot(v.nihActivity) : '';
  const ci = isLupus(v) ? stripDot(v.nihChronicity) : '';
  const rps = rpsDiabeticValue(v);
  const columbia = isFsgs(v) && v.columbiaVariant && !/^Not specified$/i.test(v.columbiaVariant) ? v.columbiaVariant : '';
  const pla2rVal = isMembranous(v) && v.pla2r && !/^Not performed$/i.test(v.pla2r) ? v.pla2r : '';
  const mnAgVal = isMembranous(v) && v.mnAntigen && !/^Not performed$/i.test(v.mnAntigen) ? v.mnAntigen : '';
  const amyloidType = isAmyloid(v) && v.amyloidSubtyping && !/^Not performed$/i.test(v.amyloidSubtyping) ? v.amyloidSubtyping : '';
  const dsaVal = isAllograft(v) && v.dsaStatus && !/^Not known/i.test(v.dsaStatus) ? v.dsaStatus : '';

  const sections = [
    { heading: 'Specimen adequacy', items: [
      item('Biopsy context', v.biopsyContext || 'Native kidney biopsy'),
      tot !== null ? item('Total glomeruli (LM)', String(tot)) : null,
      gs !== null ? item('Globally sclerosed glomeruli', `${gs}${tot ? ` (${Math.round((gs / tot) * 100)}%)` : ''}`) : null,
      ss !== null ? item('Segmentally sclerosed glomeruli', String(ss)) : null,
      cr !== null ? item('Glomeruli with crescents', String(cr)) : null,
      nec !== null ? item('Glomeruli with fibrinoid necrosis / karyorrhexis', String(nec)) : null,
      art !== null ? item('Arteries sampled', String(art)) : null,
      ifta !== null ? item('Interstitial fibrosis & tubular atrophy (IFTA)', `${fmt(ifta)}%`) : null,
    ] },
    { heading: 'Classification & scoring', items: [
      item('Primary diagnosis', dxLabel(v)),
      mestc ? item('Oxford MEST-C score', mestc) : null,
      lc ? item('ISN/RPS Lupus Nephritis class', lc) : null,
      ai ? item('Modified NIH Activity Index', ai) : null,
      ci ? item('Modified NIH Chronicity Index', ci) : null,
      rps ? item('RPS Diabetic Nephropathy class', rps) : null,
      columbia ? item('Columbia variant', columbia) : null,
      pla2rVal ? item('PLA2R immunostaining', pla2rVal) : null,
      mnAgVal ? item('Extended membranous antigen IHC', mnAgVal) : null,
      amyloidType ? item('Amyloid subtyping', amyloidType) : null,
      banffStr ? item('Banff lesion scores', banffStr) : null,
      dsaVal ? item('Donor-specific antibody (DSA) status', dsaVal) : null,
    ] },
    { heading: 'Microscopic examination', items: [
      lm ? { label: 'Light microscopy', para: `${stripDot(lm)}.` } : null,
      ifs ? { label: 'Immunofluorescence', para: `${stripDot(ifs)}.` } : null,
      ems ? { label: 'Electron microscopy', para: `${stripDot(ems)}.` } : null,
      stripDot(v.additionalNotes) ? { label: 'Additional notes', para: `${stripDot(v.additionalNotes)}.` } : null,
    ] },
  ].map((s) => ({ ...s, items: s.items.filter(Boolean) })).filter((s) => s.items.length);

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
  const clauses = [dxLabel(v).toUpperCase()];
  const mestc = isIga(v) ? oxfordScore(v) : '';
  if (mestc) clauses.push(`Oxford classification ${mestc}`);
  if (isLupus(v)) {
    const lc = lupusClassValue(v);
    if (lc) clauses.push(lc);
    const ai = stripDot(v.nihActivity);
    const ci = stripDot(v.nihChronicity);
    if (ai || ci) {
      clauses.push([ai ? `NIH Activity Index ${ai}` : '', ci ? `NIH Chronicity Index ${ci}` : ''].filter(Boolean).join(', '));
    }
  }
  const rps = rpsDiabeticValue(v);
  if (rps) clauses.push(rps);
  if (isFsgs(v) && v.columbiaVariant && !/^Not specified$/i.test(v.columbiaVariant)) {
    clauses.push(`Columbia classification: ${v.columbiaVariant}`);
  }
  if (isMembranous(v) && v.pla2r && !/^Not performed$/i.test(v.pla2r)) {
    clauses.push(/^Positive/i.test(v.pla2r) ? 'PLA2R positive' : 'PLA2R negative');
  }
  if (isMembranous(v) && v.mnAntigen && !/^Not performed$/i.test(v.mnAntigen)) {
    clauses.push(v.mnAntigen);
  }
  if (isAmyloid(v) && v.amyloidSubtyping && !/^Not performed$/i.test(v.amyloidSubtyping)) {
    clauses.push(`Amyloid subtyping: ${v.amyloidSubtyping}`);
  }
  const banffStr = effectiveBanffScores(v);
  if (banffStr) clauses.push(`Banff scores: ${banffStr}`);
  const ifta = num(v.iftaPct);
  if (ifta !== null) clauses.push(`Interstitial fibrosis and tubular atrophy approximately ${fmt(ifta)}%`);
  return renderDiagnosis(head, clauses.map((c, i) => (i === clauses.length - 1 ? `${c}.` : c)));
}

export function validate(part) {
  const v = part.values;
  const { out, at, err, warn } = checks();
  const info = (m, f) => at('info', m, f);
  if (!v.primaryDx) err('Primary diagnosis not recorded.', 'primaryDx');

  const tot = int(v.glomTotal);
  const art = int(v.arteriesCount);
  if (isAllograft(v)) {
    if (tot !== null && tot < 7) {
      warn(`Limited glomerular sampling adequacy (${tot} glomeruli; Banff adequacy requires >= 10 glomeruli and >= 2 arteries, < 7 glomeruli is inadequate).`, 'glomTotal');
    } else if ((tot !== null && tot < 10) || (art !== null && art < 2)) {
      warn('Banff adequacy threshold (< 10 glomeruli or < 2 arteries): specimen is marginal / inadequate.', 'glomTotal');
    }
  } else if (tot !== null && tot < 10) {
    warn(`Limited glomerular sampling adequacy (${tot} glomeruli on light microscopy; native renal biopsy typically requires >= 10 glomeruli).`, 'glomTotal');
  }

  const gs = int(v.glomGlobalScl);
  const ss = int(v.glomSegScl);
  const cr = int(v.glomCrescents);
  const nec = int(v.glomNecrosis);
  if (tot !== null && gs !== null && gs > tot) err(`Globally sclerosed glomeruli (${gs}) exceeds total glomeruli (${tot}).`, 'glomGlobalScl');
  if (tot !== null && ss !== null && ss > tot) err(`Segmentally sclerosed glomeruli (${ss}) exceeds total glomeruli (${tot}).`, 'glomSegScl');
  if (tot !== null && cr !== null && cr > tot) err(`Glomeruli with crescents (${cr}) exceeds total glomeruli (${tot}).`, 'glomCrescents');
  if (tot !== null && nec !== null && nec > tot) err(`Glomeruli with fibrinoid necrosis (${nec}) exceeds total glomeruli (${tot}).`, 'glomNecrosis');

  // Urgent clinical communication checks (RPGN: Pauci-immune ANCA & Anti-GBM)
  if (isPauciImmune(v)) {
    warn('Pauci-immune crescentic glomerulonephritis: prompt clinical communication recommended (rapidly progressive glomerulonephritis).', 'primaryDx');
  }
  if (isAntiGbm(v) || (v.ifPattern === 'Linear glomerular basement membrane (IgG)' && ((cr ?? 0) > 0 || (nec ?? 0) > 0))) {
    warn('Anti-GBM glomerulonephritis: urgent clinical communication recommended (pulmonary-renal syndrome / rapidly progressive glomerulonephritis).', 'primaryDx');
  }

  // Lupus ISN/RPS NIH Activity / Chronicity check
  if (isLupus(v)) {
    const lc = lupusClassValue(v);
    if (/Class\s+(?:III|IV)\b/i.test(lc)) {
      const hasAi = Boolean(stripDot(v.nihActivity)) || /\bAI\b/i.test(lc);
      const hasCi = Boolean(stripDot(v.nihChronicity)) || /\bCI\b/i.test(lc);
      if (!hasAi || !hasCi) {
        info('Lupus nephritis Class III/IV: record modified NIH Activity Index (/24) and Chronicity Index (/12).', !hasAi ? 'nihActivity' : 'nihChronicity');
      }
    }
  }

  // IgA Oxford MEST-C completeness + Oxford T & C count mismatch checks
  if (isIga(v)) {
    if (!oxfordScore(v)) {
      info('IgA nephropathy: record Oxford MEST-C score (M, E, S, T, C).', 'oxfordM');
    }
    const ox = deriveOxfordFromCounts(v);
    if (ox.mismatchT) {
      warn(`Oxford T mismatch: recorded ${v.oxfordT}, whereas cortical IFTA of ${fmt(ox.iftaPct)}% corresponds to ${ox.derivedT} (T0 <= 25%, T1 26-50%, T2 > 50%).`, 'oxfordT');
    }
    if (ox.mismatchC) {
      warn(`Oxford C mismatch: recorded ${v.oxfordC}, whereas ${ox.glomCrescents}/${ox.glomTotal} glomeruli with crescents (${fmt(ox.crescentPct)}%) corresponds to ${ox.derivedC} (C0 none, C1 < 25%, C2 >= 25%).`, 'oxfordC');
    }
  }

  // Light-chain restriction discordance check (>= 2 grades difference without MGRS / amyloid / cast / lupus)
  const kGrade = ifGradeNum(v.ifKappa);
  const lGrade = ifGradeNum(v.ifLambda);
  const isParaproteinOrLupus = /amyloid|cast nephropathy|MGRS|Monoclonal immunoglobulin|PGNMID|Lupus nephritis/i.test(v.primaryDx || '');
  if (!isParaproteinOrLupus) {
    if (kGrade !== null && lGrade !== null && Math.abs(kGrade - lGrade) >= 2) {
      warn(`Light-chain restriction discordance (kappa ${v.ifKappa} vs lambda ${v.ifLambda}, >= 2 grades difference): evaluate for MGRS / PGNMID, monoclonal immunoglobulin deposition disease, AL amyloidosis or light-chain cast nephropathy.`, 'ifKappa');
    } else if (v.ifPattern === 'Monotypic light-chain restriction (kappa or lambda)') {
      warn('Monotypic light-chain restriction selected on immunofluorescence without an MGRS, amyloid or cast nephropathy primary diagnosis.', 'ifPattern');
    }
  }

  // Banff score vs chosen Allograft category discordance checks
  if (isAllograft(v) || /^Allograft:/i.test(v.primaryDx || '')) {
    const b = classifyBanffAllograft(v);
    const dx = v.primaryDx || '';
    const hasAnyBanffScore = Object.values(b.scores).some((val) => val !== null && val !== '');

    if (hasAnyBanffScore || /^Positive/i.test(v.sv40Ihc || '')) {
      if (dx === 'Allograft: No evidence of rejection (Banff Category 1)' && b.derivedPrimaryDx && b.derivedPrimaryDx !== dx) {
        warn(`Banff discordance: recorded Banff lesions indicate "${b.headline || b.derivedPrimaryDx}", conflicting with Banff Category 1 (No evidence of rejection).`, 'primaryDx');
      } else if (dx === 'Allograft: Borderline changes suspicious for acute TCMR (Banff Category 3)') {
        if (/^Acute TCMR/.test(b.tcmrGrade)) {
          warn(`Banff discordance: recorded scores qualify for ${b.tcmrGrade} (Banff Category 4) rather than Borderline changes (Banff Category 3).`, 'primaryDx');
        } else if (b.scores.i === 0 && b.scores.t === 0 && (b.scores.v === 0 || b.scores.v === null)) {
          warn('Banff discordance: Borderline TCMR selected, but interstitial inflammation and tubulitis are scored i0 t0.', 'banff_t');
        }
      } else if (dx === 'Allograft: Acute T-cell-mediated rejection (TCMR, Banff Category 4)') {
        const subThreshold = (b.scores.v === null || b.scores.v === 0)
          && b.scores.i !== null
          && b.scores.t !== null
          && !((b.scores.i >= 2) && (b.scores.t >= 2));
        if (subThreshold) {
          warn(`Banff discordance: Acute TCMR (Category 4) requires i >= 2 with t >= 2 or v >= 1 (recorded i${b.scores.i} t${b.scores.t}${b.scores.v !== null ? ` v${b.scores.v}` : ''}).`, 'banff_t');
        }
      } else if (dx === 'Allograft: Active antibody-mediated rejection (AMR, Banff Category 2)') {
        if (b.cgPositive) {
          warn(`Banff discordance: transplant glomerulopathy (${b.scores.cgRaw || 'cg > 0'}) with active AMR lesions corresponds to Chronic active AMR rather than purely Active AMR.`, 'banff_cg');
        } else if (b.hasMviInputs && b.mviSum === 0 && b.scores.c4d === 0 && !b.dsaPositive) {
          warn('Banff discordance: Active AMR selected, but microvascular inflammation and C4d are negative (g0 ptc0 C4d0).', 'banff_c4d');
        }
      } else if (dx === 'Allograft: Chronic active antibody-mediated rejection (Banff Category 2)' && b.scores.cg === 0) {
        warn('Banff discordance: Chronic active AMR selected, whereas transplant glomerulopathy is scored cg0.', 'banff_cg');
      } else if (dx === 'Allograft: Chronic active T-cell-mediated rejection (Banff Category 4)') {
        if ((b.scores.iifta !== null && b.scores.iifta < 2 && (b.scores.cv === null || b.scores.cv === 0)) || (b.scores.t !== null && b.scores.t < 2 && (b.scores.cv === null || b.scores.cv === 0))) {
          warn('Banff discordance: Chronic active TCMR requires i-IFTA >= 2 with t >= 2 (and ti >= 2) or chronic allograft arteriopathy.', 'banff_iifta');
        }
      } else if (dx === 'Allograft: Polyomavirus (BK) nephropathy' && v.sv40Ihc === 'Negative' && b.scores.pvl === 0) {
        warn('Banff discordance: Polyomavirus (BK) nephropathy selected, but SV40 IHC is negative and Banff pvl is pvl0.', 'sv40Ihc');
      }
    }
  }

  return out;
}

export default { specimenName, specimens, macro, synoptic, diagnosis, validate };
