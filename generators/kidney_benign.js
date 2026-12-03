// Kidney — non-neoplastic nephrectomy (benign resection). Pure functions: (part, ctx) -> string.
//
// Benign resections batch 4 (docs/roadmap.md, "Kidney — non-neoplastic nephrectomy").
// Grounding: RCPath G099 Tissue pathways for urological pathology (V3, Sept 2024) §2.1
//   https://www.rcpath.org/static/88d7ee53-9a54-4b9b-8bb89b03318b4c47/g099-tissue-pathways-for-urological-pathology.pdf
//   Banff 2022 renal allograft classification; WHO 5th edition Urinary and Male Genital Tumours
//   (angiomyolipoma / PEComa family). Full grounding notes in docs/reference/kidney_benign-morphology.md.
//
// Covers:
//   - End-stage / chronic parenchymal damage (chronic pyelonephritis / reflux nephropathy, XGP,
//     obstructive nephropathy / hydronephrosis, hypertensive nephrosclerosis, diabetic nephropathy,
//     chronic glomerulonephritis, ischaemic nephropathy / infarction, end-stage kidney NOS)
//   - Cystic renal disease (ADPKD, ACKD, simple renal cyst, multicystic renal dysplasia, ARPKD;
//     cystic nephroma is neoplastic and excluded)
//   - Failed renal allograft nephrectomy (rejection patterns, thrombosis, infarction, C4d, SV40)
//   - Angiomyolipoma (classic triphasic, fat-poor, AMLEC, epithelioid; QMH standard IHC names)
//   - Descriptive / unremarkable parenchyma and fibrous cyst wall without lining
//   - Renal artery / hilar vessels, pelvicalyceal / ureteric urothelium, and malignancy screen
//   - Cross-template UPGRADE_TO -> kidney_carcinoma when incidental renal cell carcinoma is found
//
// Wording is protected by tests/kidney_benign.test.js and tests/fixtures/kidney_benign/.

import { stripDot, letteredBlockKey, checks } from './_house.js';

export const CAT_CHRONIC = 'End-stage / chronic parenchymal damage';
export const CAT_CYST = 'Cystic renal disease';
export const CAT_GRAFT = 'Failed renal allograft';
export const CAT_AML = 'Angiomyolipoma';
export const CAT_DESC = 'No specific abnormality / descriptive';

export const MAL_NONE = 'No evidence of malignancy';
export const MAL_ADENOMA = 'Papillary adenoma (<= 15 mm, benign)';
export const MAL_RCC = 'Incidental renal cell carcinoma — upgrade to Kidney Ca template';
export const MAL_UC = 'Incidental urothelial carcinoma — use Ureter / pelvis Ca template';
export const MAL_OTHER = 'Other malignancy — see comment';

export const URO_CIS = 'Urothelial dysplasia / carcinoma in situ (CIS)';
export const URO_INV = 'Invasive urothelial carcinoma — use Ureter / pelvis Ca template';

const lettered = (part, ctx) => (ctx?.parts?.length || 1) > 1;
const num = (v) => {
  const n = parseFloat(String(v ?? '').trim());
  return Number.isFinite(n) ? n : null;
};
const lc1 = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : '');
const cap1 = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const listJoin = (xs) => {
  const a = (xs || []).filter(Boolean);
  if (a.length <= 1) return a[0] || '';
  return `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};
const ticked = (arr) => (Array.isArray(arr) ? arr : []).filter(Boolean);

export function sizePhrase(raw) {
  let s = String(raw || '').trim().replace(/\s*[xX×]\s*/g, ' x ');
  if (!s) return '';
  if (!/\b(cm|mm)\b/i.test(s)) s += ' cm';
  return s;
}
const withUnit = (raw, unit) => {
  const s = stripDot(raw);
  if (!s) return '';
  return /\b(cm|mm)\b/i.test(s) ? s : `${s} ${unit}`;
};

const isCystProc = (v) => v.procedure === 'Cyst deroofing' || v.procedure === 'Cyst wall excision';
const sideWord = (v) => (['Left', 'Right', 'Bilateral'].includes(v.side) ? v.side.toLowerCase() : '');
const procLabel = (v) => (v.procedure === 'Other' ? (stripDot(v.procedureOther) || 'Nephrectomy') : (v.procedure || 'Simple nephrectomy'));
const blockCount = (v) => Math.max(1, Math.round(num(v.blocks) ?? (isCystProc(v) ? 1 : 4)));
const allEmbedded = (v) => v.blockScheme === 'All embedded';
const categoryOf = (v) => v.category || CAT_CHRONIC;

// ---------- specimen ----------

export function specimenName(part) {
  const v = part.values;
  const typed = stripDot(v.specimenName);
  if (typed) return typed;
  return ['Kidney', sideWord(v), lc1(procLabel(v))].filter(Boolean).join(', ');
}

// ---------- macroscopic description ----------

const CAPSULE = {
  'Strips easily; smooth cortical surface': 'The capsule strips easily to reveal a smooth cortical surface.',
  'Adherent; coarsely scarred cortical surface': 'The capsule is adherent, revealing a coarsely scarred cortical surface.',
  'Adherent; finely granular cortical surface': 'The capsule is adherent, revealing a finely granular cortical surface.',
  'Bosselated by innumerable cysts': 'The external surface is bosselated by innumerable thin-walled cysts.',
  'Distorted by a circumscribed mass': 'The external contour is distorted by a circumscribed mass.'
};

const CUT_SURFACE = {
  'Thinned, scarred cortex with blunted calyces': 'On sectioning, the cortex is thinned and scarred with blunted calyces.',
  'Markedly dilated pelvicalyceal system with attenuated cortex': 'On sectioning, the pelvicalyceal system is markedly dilated with attenuated overlying cortex.',
  'Replaced by innumerable thin-walled cysts': 'On sectioning, the renal parenchyma is extensively replaced by innumerable thin-walled cysts.',
  'Contracted end-stage parenchyma with multiple small cysts': 'On sectioning, the parenchyma is contracted and contains multiple small cortical and medullary cysts.',
  'Swollen, haemorrhagic and infarcted parenchyma': 'On sectioning, the parenchyma is swollen, mottled, haemorrhagic and infarcted.',
  'Yellow-orange lobulated parenchyma distorting pelvicalyceal system': 'On sectioning, yellow-orange lobulated tissue distorts the pelvicalyceal system and replaces the parenchyma.',
  'Well-circumscribed yellow-tan solid mass': 'On sectioning, a well-circumscribed yellow-tan solid mass is identified.',
  'Unremarkable corticomedullary architecture': 'On sectioning, the corticomedullary architecture is unremarkable.'
};

export function macro(part, ctx) {
  if (ctx?.options && ctx.options.macro === false) return '';
  const v = part.values;
  const s = [];
  const side = sideWord(v);
  const dim = sizePhrase(v.dimensions);
  const b = blockCount(v);
  const plural = b === 1 ? '' : 's';

  if (isCystProc(v)) {
    const what = side
      ? `is a piece of membranous cyst wall labelled ${side} renal cyst`
      : 'is a piece of membranous renal cyst wall';
    s.push(`Received in formalin ${what}${dim ? `, measuring ${dim}` : ''}.`);
    const cyst = withUnit(v.maxCystCm, 'cm');
    if (cyst) s.push(`The cyst measures up to ${cyst} in diameter.`);
  } else {
    const w = num(v.weight);
    const weightStr = w !== null && w > 0 ? `weighing ${Math.round(w)} g` : '';
    const dimStr = dim ? `measuring ${dim}` : '';
    const measures = [weightStr, dimStr].filter(Boolean).join(' and ');
    const sidePref = side ? `${side} ` : '';
    let noun;
    if (v.procedure === 'Graft nephrectomy') noun = `a ${sidePref}failed renal allograft nephrectomy specimen`;
    else if (v.procedure === 'Partial nephrectomy') noun = `a ${sidePref}partial nephrectomy specimen`;
    else if (v.procedure === 'Other') noun = `a ${sidePref}kidney ${lc1(procLabel(v))} specimen`;
    else noun = `a ${sidePref}nephrectomy specimen`;
    s.push(`Received in formalin is ${noun}${measures ? ` ${measures}` : ''}.`);

    const ureter = withUnit(v.ureterLength, 'cm');
    if (ureter) s.push(`An attached segment of ureter measures ${ureter} in length.`);
    if (CAPSULE[v.capsule]) s.push(CAPSULE[v.capsule]);
    if (CUT_SURFACE[v.cutSurface]) s.push(CUT_SURFACE[v.cutSurface]);
    else if (v.cutSurface && v.cutSurface !== 'Not specified') s.push(`On sectioning, ${lc1(v.cutSurface)}.`);
    const cortex = withUnit(v.cortexMm, 'mm');
    if (cortex) s.push(`The renal cortex measures ${cortex} in thickness.`);
    if (categoryOf(v) === CAT_CYST) {
      const cyst = withUnit(v.maxCystCm, 'cm');
      if (cyst) s.push(`The largest cyst measures ${cyst} in diameter.`);
    }
    if (v.calculi === 'Present — renal pelvis / calyces') s.push('Calculi are present within the pelvicalyceal system.');
    else if (v.calculi === 'Present — staghorn calculus') s.push('A staghorn calculus occupies the pelvicalyceal system.');
  }

  const notes = stripDot(v.macroNotes);
  if (notes) s.push(`${cap1(notes)}.`);

  s.push(allEmbedded(v) ? `All embedded in ${b} block${plural}.` : `Representative sections in ${b} block${plural}.`);
  return `(${part.label}) ${s.join(' ')}`;
}

export function blockKey(part, ctx) {
  if (ctx?.options && ctx.options.macro === false) return '';
  const v = part.values;
  if (String(v.blockKeyText || '').trim()) return letteredBlockKey(part, ctx, { lettered, strip: stripDot });
  const b = blockCount(v);
  const range = b === 1 ? '(1)' : `(1-${b})`;
  if (isCystProc(v)) {
    return `(${part.label}) ${range} Renal cyst wall, ${allEmbedded(v) ? 'all embedded' : 'representative sections'}.`;
  }
  if (categoryOf(v) === CAT_AML) {
    if (b === 1) return `(${part.label}) (1) Renal mass and adjacent parenchyma.`;
    if (b === 2) return `(${part.label}) (1) Renal mass. (2) Adjacent renal parenchyma and margin.`;
    return `(${part.label}) (1-${b - 1}) Renal mass with interface and margin. (${b}) Background renal parenchyma.`;
  }
  if (b === 1) return `(${part.label}) (1) Renal parenchyma, ${allEmbedded(v) ? 'all embedded' : 'representative sections'}.`;
  if (b === 2) return `(${part.label}) (1) Hilar vessels and ureteric margin. (2) Renal parenchyma.`;
  return `(${part.label}) (1) Hilar vessels and ureteric margin. (2-${b}) Renal cortex, medulla and pelvicalyceal system, representative sections.`;
}

// ---------- microscopy ----------

const CHRONIC_PROSE = {
  'Chronic pyelonephritis / reflux nephropathy': (endStage) =>
    `Sections show ${endStage ? 'end-stage ' : ''}renal parenchyma with broad corticomedullary scarring, chronic tubulointerstitial inflammation, periglomerular fibrosis and pelvicalyceal chronic inflammation, in keeping with chronic pyelonephritis.`,
  'Xanthogranulomatous pyelonephritis': () =>
    'Sections show destructive chronic inflammation replacing the renal parenchyma, composed of sheets of lipid-laden foamy macrophages, lymphocytes, plasma cells, neutrophils and multinucleated giant cells, in keeping with xanthogranulomatous pyelonephritis.',
  'Obstructive nephropathy / hydronephrosis': (endStage) =>
    `Sections show ${endStage ? 'end-stage ' : ''}renal parenchyma with marked pelvicalyceal dilatation, cortical attenuation and parenchymal scarring, in keeping with obstructive nephropathy.`,
  'Hypertensive nephrosclerosis / arterionephrosclerosis': (endStage) =>
    `Sections show ${endStage ? 'end-stage ' : ''}renal parenchyma with advanced arterionephrosclerosis, fibrointimal thickening of arcuate and interlobular arteries, arteriolar hyalinosis and ischaemic glomerular obsolescence.`,
  'Diabetic nephropathy': (endStage) =>
    `Sections show ${endStage ? 'end-stage ' : ''}renal parenchyma with diabetic nephropathy characterised by diffuse and nodular mesangial expansion and prominent arteriolar hyalinosis.`,
  'Chronic glomerulonephritis, NOS': () =>
    'Sections show end-stage renal parenchyma with extensive glomerular obsolescence and advanced parenchymal scarring, in keeping with chronic glomerulonephritis.',
  'Ischaemic nephropathy / renal infarction': () =>
    'Sections show ischaemic renal parenchyma with areas of coagulative cortical infarction and chronic ischaemic atrophy.',
  'End-stage kidney, cause not determined': () =>
    'Sections show end-stage renal parenchyma with extensive parenchymal scarring and nephron loss.'
};

const CYST_PROSE = {
  'Autosomal dominant polycystic kidney disease (ADPKD)':
    'Sections show renal parenchyma extensively replaced by numerous cysts of variable size, in keeping with autosomal dominant polycystic kidney disease.',
  'Acquired cystic kidney disease (ACKD)':
    'Sections show contracted end-stage renal parenchyma containing multiple cortical and medullary cysts, in keeping with acquired cystic kidney disease.',
  'Simple renal cyst':
    'Sections show a simple renal cyst wall composed of fibrous connective tissue.',
  'Multicystic renal dysplasia':
    'Sections show disorganised renal parenchyma replaced by variably sized cysts and primitive ducts surrounded by concentric fibromuscular collars, in keeping with multicystic renal dysplasia.',
  'Autosomal recessive polycystic kidney disease (ARPKD)':
    'Sections show radially arranged fusiform dilatation of collecting ducts extending from the medulla to the cortex, in keeping with autosomal recessive polycystic kidney disease.'
};

const CYST_LINING = (lining, singular) => {
  const subj = singular ? 'The cyst is' : 'The cysts are';
  switch (lining) {
    case 'Flattened epithelium with focal denudation':
      return `${subj} lined by bland flattened epithelium with focal denudation.`;
    case 'Cuboidal epithelium with focal papillary hyperplasia':
      return `${subj} lined by bland cuboidal epithelium with focal papillary hyperplasia and no cytological atypia.`;
    case 'Eosinophilic / hobnail epithelium (ACKD-type)':
      return `${subj} lined by flattened to cuboidal and focally eosinophilic hobnail epithelium.`;
    case 'Fibrous wall without residual epithelium':
      return 'The cyst wall is composed of fibrous connective tissue with no residual epithelial lining identified.';
    default:
      return `${subj} lined by bland flattened to cuboidal epithelium.`;
  }
};

const GRAFT_PROSE = {
  'Chronic active T-cell-mediated rejection':
    'Sections of the failed renal allograft show chronic active T-cell-mediated rejection with interstitial mononuclear inflammation, lymphocytic tubulitis and chronic allograft arteriopathy.',
  'Active T-cell-mediated rejection':
    'Sections of the failed renal allograft show active T-cell-mediated rejection with dense interstitial mononuclear inflammation, lymphocytic tubulitis and intimal arteritis.',
  'Chronic active antibody-mediated rejection':
    'Sections of the failed renal allograft show chronic active antibody-mediated rejection with microvascular inflammation and transplant glomerulopathy.',
  'Active antibody-mediated rejection':
    'Sections of the failed renal allograft show active antibody-mediated rejection with microvascular inflammation, endothelial swelling and fibrin thrombi.',
  'Mixed T-cell-mediated and antibody-mediated rejection':
    'Sections of the failed renal allograft show mixed T-cell-mediated and antibody-mediated rejection.',
  'Severe chronic allograft nephropathy / IFTA':
    'Sections of the failed renal allograft show severe interstitial fibrosis and tubular atrophy, global glomerulosclerosis and advanced vascular sclerosis without significant active rejection.',
  'Allograft vascular thrombosis with infarction':
    'Sections of the failed renal allograft show allograft vascular thrombosis with extensive cortical and medullary coagulative infarction.',
  'BK polyomavirus nephropathy':
    'Sections of the failed renal allograft show tubulointerstitial nephritis with enlarged tubular epithelial nuclei containing basophilic intranuclear viral inclusions, in keeping with BK polyomavirus nephropathy.',
  'Calcineurin inhibitor nephrotoxicity':
    'Sections of the failed renal allograft show striped interstitial fibrosis and tubular atrophy accompanied by nodular arteriolar hyalinosis and isometric tubular vacuolisation.'
};

const AML_PROSE = {
  'Classic (triphasic) angiomyolipoma':
    'Sections show a well-circumscribed triphasic mesenchymal neoplasm composed of mature adipose tissue, thick-walled dysplastic blood vessels and bundles of bland spindle-shaped smooth muscle cells, in keeping with angiomyolipoma.',
  'Fat-poor / smooth muscle-predominant angiomyolipoma':
    'Sections show a well-circumscribed mesenchymal neoplasm composed predominantly of fascicles of bland smooth muscle cells with thick-walled dysplastic blood vessels and scant adipose tissue, in keeping with fat-poor angiomyolipoma.',
  'Angiomyolipoma with epithelial cysts (AMLEC)':
    'Sections show a smooth muscle-predominant angiomyolipoma containing epithelial-lined cysts cuffed by subepithelial cellular cambium-like stroma, in keeping with angiomyolipoma with epithelial cysts.',
  'Epithelioid angiomyolipoma':
    'Sections show a renal mesenchymal neoplasm composed predominantly of sheets and nests of polygonal epithelioid cells with abundant eosinophilic to clear cytoplasm and prominent nucleoli, in keeping with epithelioid angiomyolipoma.'
};

const DESC_PROSE = {
  'Unremarkable renal parenchyma':
    'Sections show unremarkable renal parenchyma without significant glomerular, tubulointerstitial or vascular abnormality.',
  'Mild non-specific chronic inflammation and fibrosis':
    'Sections show renal parenchyma with mild non-specific chronic interstitial inflammation and focal fibrosis.',
  'Focal cortical scarring and mild vascular sclerosis':
    'Sections show renal parenchyma with focal cortical scarring, occasional globally sclerosed glomeruli and mild vascular sclerosis.',
  'Fibrous cyst wall without epithelial lining':
    'Sections show fibrous connective tissue consistent with a cyst wall, with no residual epithelial lining identified.',
  'Haemorrhage and organising haematoma (trauma / rupture)':
    'Sections show renal parenchyma with extensive haemorrhage, fibrin and organising haematoma.'
};

const ARTERY_PROSE = {
  Unremarkable: 'The renal artery and hilar vessels are unremarkable.',
  'Atherosclerosis / arteriosclerosis': 'The renal artery shows atherosclerosis and fibrointimal thickening.',
  'Fibromuscular dysplasia': 'The renal artery shows medial fibroplasia with alternating wall thinning and thickening, in keeping with fibromuscular dysplasia.',
  'Renal artery stenosis': 'The renal artery shows severe luminal narrowing consistent with renal artery stenosis.',
  Thrombosis: 'Luminal thrombus is present within the renal artery.',
  Aneurysm: 'The renal artery shows aneurysmal dilatation with attenuation of the media.',
  Vasculitis: 'The renal artery shows transmural inflammatory infiltration consistent with vasculitis.',
  'Chronic allograft arteriopathy': 'The renal artery shows concentric fibrointimal thickening consistent with chronic allograft arteriopathy.'
};

const URO_PROSE = {
  Unremarkable: 'The pelvicalyceal and ureteric urothelium is unremarkable.',
  'Chronic pyelitis / reactive urothelial hyperplasia': 'The pelvicalyceal urothelium shows reactive hyperplasia with underlying chronic pyelitis.',
  'Squamous metaplasia': 'The pelvicalyceal urothelium shows squamous metaplasia without dysplasia.',
  'Pyelitis cystica et glandularis': 'The pelvicalyceal mucosa shows pyelitis cystica et glandularis.',
  'Ulceration and acute inflammation': 'The pelvicalyceal urothelium shows focal ulceration with acute and chronic inflammation.',
  [URO_CIS]: 'The pelvicalyceal urothelium shows high-grade urothelial atypia amounting to carcinoma in situ.',
  [URO_INV]: 'Invasive urothelial carcinoma is identified involving the pelvicalyceal urothelium; see comment.'
};

function amlIhcSentence(items) {
  const pos = [];
  const neg = [];
  for (const x of items) {
    if (/ positive$/i.test(x)) pos.push(x.replace(/ positive$/i, ''));
    else if (/ negative$/i.test(x)) neg.push(x.replace(/ negative$/i, ''));
  }
  if (!pos.length && !neg.length) return '';
  const bits = [];
  if (pos.length) bits.push(`positive for ${listJoin(pos)}`);
  if (neg.length) bits.push(`negative for ${listJoin(neg)}`);
  return `On immunohistochemistry, the tumour cells are ${bits.join(' and ')}.`;
}

export function microscopy(part) {
  const v = part.values;
  const s = [];
  const cat = categoryOf(v);

  if (cat === CAT_CHRONIC) {
    const endStage = v.damageSeverity === 'End-stage / severe';
    if (v.chronicCause === 'Other') {
      const other = stripDot(v.chronicCauseOther);
      s.push(other
        ? `Sections show ${endStage ? 'end-stage ' : ''}renal parenchyma with features of ${lc1(other)}.`
        : `Sections show ${endStage ? 'end-stage ' : ''}chronically damaged renal parenchyma.`);
    } else {
      const fn = CHRONIC_PROSE[v.chronicCause] || CHRONIC_PROSE['Chronic pyelonephritis / reflux nephropathy'];
      s.push(fn(endStage));
    }
    const feats = ticked(v.chronicFeatures).map((f) => lc1(f));
    if (feats.length) {
      const sev = v.damageSeverity === 'Moderate' ? 'Moderate chronic' : v.damageSeverity === 'Mild' ? 'Mild chronic' : 'Parenchymal';
      s.push(`${sev} changes include ${listJoin(feats)}.`);
    }
  } else if (cat === CAT_CYST) {
    const singular = v.cystPattern === 'Simple renal cyst' || v.cystPattern === 'Other benign cyst';
    if (v.cystPattern === 'Other benign cyst') {
      const other = stripDot(v.cystOther);
      s.push(other ? `Sections show a benign renal cyst (${lc1(other)}).` : 'Sections show a benign renal cyst.');
    } else {
      s.push(CYST_PROSE[v.cystPattern] || CYST_PROSE['Autosomal dominant polycystic kidney disease (ADPKD)']);
    }
    s.push(CYST_LINING(v.cystLining, singular));
    const wall = ticked(v.cystWallFeatures);
    const hasNoAtypia = wall.includes('No cytological atypia');
    const otherWall = wall
      .filter((w) => w !== 'No cytological atypia')
      .map((w) => (w === 'Fibrous wall with chronic inflammation' ? 'chronic inflammation within the fibrous wall' : lc1(w)));
    if (otherWall.length) s.push(`Associated features include ${listJoin(otherWall)}.`);
    if (hasNoAtypia && v.cystLining !== 'Cuboidal epithelium with focal papillary hyperplasia') {
      s.push('No cytological atypia is identified.');
    }
  } else if (cat === CAT_GRAFT) {
    if (v.graftPattern === 'Other') {
      const other = stripDot(v.graftPatternOther);
      s.push(other
        ? `Sections of the failed renal allograft show ${lc1(other)}.`
        : 'Sections of the failed renal allograft show chronic allograft damage.');
    } else {
      s.push(GRAFT_PROSE[v.graftPattern] || GRAFT_PROSE['Chronic active T-cell-mediated rejection']);
    }
    if (v.graftThrombosis && v.graftThrombosis !== 'Absent') {
      s.push(`Vascular thrombosis is present (${lc1(v.graftThrombosis)}).`);
    }
    if (v.graftInfarction && v.graftInfarction !== 'Absent') {
      s.push(`${cap1(lc1(v.graftInfarction))} is present.`);
    }
    const gFeats = ticked(v.graftFeatures).map((f) => lc1(f));
    if (gFeats.length) s.push(`Additional allograft features include ${listJoin(gFeats)}.`);
    if (v.c4d && v.c4d !== 'Not performed') {
      s.push(`Immunohistochemistry for C4d in peritubular capillaries is ${lc1(v.c4d)}.`);
    }
    if (v.sv40 && v.sv40 !== 'Not performed') {
      s.push(`Immunohistochemistry for SV40 is ${lc1(v.sv40)}.`);
    }
  } else if (cat === CAT_AML) {
    s.push(AML_PROSE[v.amlSubtype] || AML_PROSE['Classic (triphasic) angiomyolipoma']);
    const sz = withUnit(v.amlSizeMm, 'mm');
    if (sz) s.push(`The tumour measures ${sz} in greatest dimension.`);
    if (v.amlAtypia === 'Present — see comment') {
      s.push('Nuclear atypia, mitotic activity and/or necrosis are noted; see comment.');
    } else {
      s.push('There is no significant cytological atypia, coagulative tumour necrosis or increased mitotic activity.');
    }
    if (v.amlMargin === 'Clear (completely excised)') s.push('The excision margin is clear.');
    else if (v.amlMargin === 'Involved') s.push('The lesion extends to the excision margin.');
    else if (v.amlMargin === 'Cannot be assessed / fragmented') s.push('Excision margin status cannot be assessed due to fragmentation.');
    const ihc = amlIhcSentence(ticked(v.amlIhc));
    if (ihc) s.push(ihc);
  } else {
    s.push(DESC_PROSE[v.descriptiveFinding] || DESC_PROSE['Unremarkable renal parenchyma']);
  }

  if (!isCystProc(v)) {
    if (ARTERY_PROSE[v.renalArtery]) s.push(ARTERY_PROSE[v.renalArtery]);
    if (URO_PROSE[v.urothelium]) s.push(URO_PROSE[v.urothelium]);
  }

  const invUro = !isCystProc(v) && v.urothelium === URO_INV;
  const cisUro = !isCystProc(v) && v.urothelium === URO_CIS;
  if (v.malignancy === MAL_ADENOMA) {
    s.push('An incidental renal papillary adenoma measuring 15 mm or less is present.');
    if (!invUro) s.push(cisUro ? 'There is no evidence of invasive malignancy.' : 'There is no evidence of malignancy.');
  } else if (v.malignancy === MAL_RCC) {
    s.push('An incidental renal cell carcinoma is identified; see comment.');
  } else if (v.malignancy === MAL_UC) {
    if (!invUro) s.push('An incidental urothelial carcinoma is identified; see comment.');
  } else if (v.malignancy === MAL_OTHER) {
    s.push('Malignancy is identified; see comment.');
  } else if (!invUro) {
    s.push(cisUro ? 'There is no evidence of invasive malignancy.' : 'There is no evidence of malignancy.');
  }

  const notes = stripDot(v.additionalNotes);
  if (notes) s.push(`${cap1(notes)}.`);
  return `(${part.label}) ${s.join(' ')}`;
}

// ---------- diagnosis ----------

const CHRONIC_DX = {
  'Chronic pyelonephritis / reflux nephropathy': 'CHRONIC PYELONEPHRITIS',
  'Xanthogranulomatous pyelonephritis': 'XANTHOGRANULOMATOUS PYELONEPHRITIS',
  'Obstructive nephropathy / hydronephrosis': 'OBSTRUCTIVE NEPHROPATHY / HYDRONEPHROSIS',
  'Hypertensive nephrosclerosis / arterionephrosclerosis': 'ARTERIONEPHROSCLEROSIS',
  'Diabetic nephropathy': 'DIABETIC NEPHROPATHY',
  'Chronic glomerulonephritis, NOS': 'CHRONIC GLOMERULONEPHRITIS',
  'Ischaemic nephropathy / renal infarction': 'ISCHAEMIC NEPHROPATHY / RENAL INFARCTION',
  'End-stage kidney, cause not determined': 'END-STAGE KIDNEY'
};

const CYST_DX = {
  'Autosomal dominant polycystic kidney disease (ADPKD)': 'AUTOSOMAL DOMINANT POLYCYSTIC KIDNEY DISEASE',
  'Acquired cystic kidney disease (ACKD)': 'ACQUIRED CYSTIC KIDNEY DISEASE',
  'Simple renal cyst': 'SIMPLE RENAL CYST',
  'Multicystic renal dysplasia': 'MULTICYSTIC RENAL DYSPLASIA',
  'Autosomal recessive polycystic kidney disease (ARPKD)': 'AUTOSOMAL RECESSIVE POLYCYSTIC KIDNEY DISEASE'
};

const GRAFT_DX = {
  'Chronic active T-cell-mediated rejection': 'CHRONIC ACTIVE T-CELL-MEDIATED REJECTION',
  'Active T-cell-mediated rejection': 'ACTIVE T-CELL-MEDIATED REJECTION',
  'Chronic active antibody-mediated rejection': 'CHRONIC ACTIVE ANTIBODY-MEDIATED REJECTION',
  'Active antibody-mediated rejection': 'ACTIVE ANTIBODY-MEDIATED REJECTION',
  'Mixed T-cell-mediated and antibody-mediated rejection': 'MIXED T-CELL-MEDIATED AND ANTIBODY-MEDIATED REJECTION',
  'Severe chronic allograft nephropathy / IFTA': 'SEVERE CHRONIC ALLOGRAFT NEPHROPATHY',
  'Allograft vascular thrombosis with infarction': 'ALLOGRAFT VASCULAR THROMBOSIS with INFARCTION',
  'BK polyomavirus nephropathy': 'BK POLYOMAVIRUS NEPHROPATHY',
  'Calcineurin inhibitor nephrotoxicity': 'CALCINEURIN INHIBITOR NEPHROTOXICITY'
};

const AML_DX = {
  'Classic (triphasic) angiomyolipoma': 'ANGIOMYOLIPOMA',
  'Fat-poor / smooth muscle-predominant angiomyolipoma': 'FAT-POOR ANGIOMYOLIPOMA',
  'Angiomyolipoma with epithelial cysts (AMLEC)': 'ANGIOMYOLIPOMA with EPITHELIAL CYSTS',
  'Epithelioid angiomyolipoma': 'EPITHELIOID ANGIOMYOLIPOMA'
};

const DESC_DX = {
  'Unremarkable renal parenchyma': 'NO EVIDENCE OF MALIGNANCY',
  'Mild non-specific chronic inflammation and fibrosis': 'MILD CHRONIC INTERSTITIAL INFLAMMATION AND FIBROSIS',
  'Focal cortical scarring and mild vascular sclerosis': 'FOCAL CORTICAL SCARRING AND MILD VASCULAR SCLEROSIS',
  'Fibrous cyst wall without epithelial lining': 'FIBROUS CYST WALL; no epithelial lining identified',
  'Haemorrhage and organising haematoma (trauma / rupture)': 'HAEMORRHAGE AND ORGANISING HAEMATOMA'
};

const ARTERY_DX = {
  'Fibromuscular dysplasia': 'FIBROMUSCULAR DYSPLASIA OF RENAL ARTERY',
  'Renal artery stenosis': 'RENAL ARTERY STENOSIS',
  Thrombosis: 'RENAL ARTERY THROMBOSIS',
  Aneurysm: 'RENAL ARTERY ANEURYSM',
  Vasculitis: 'RENAL ARTERY VASCULITIS'
};

export function mainLine(v) {
  const clauses = [];
  const cat = categoryOf(v);

  if (cat === CAT_CHRONIC) {
    const endStage = v.damageSeverity === 'End-stage / severe';
    if (v.chronicCause === 'Other') {
      const other = stripDot(v.chronicCauseOther).toUpperCase();
      clauses.push(other ? (endStage ? `END-STAGE KIDNEY with ${other}` : other) : 'END-STAGE KIDNEY');
    } else if (v.chronicCause === 'End-stage kidney, cause not determined') {
      clauses.push('END-STAGE KIDNEY');
    } else {
      const cause = CHRONIC_DX[v.chronicCause] || 'CHRONIC PYELONEPHRITIS';
      clauses.push(endStage ? `END-STAGE KIDNEY with ${cause}` : cause);
    }
    if (!isCystProc(v) && v.calculi === 'Present — staghorn calculus') clauses.push('STAGHORN CALCULUS');
    else if (!isCystProc(v) && v.calculi === 'Present — renal pelvis / calyces') clauses.push('NEPHROLITHIASIS');
  } else if (cat === CAT_CYST) {
    if (v.cystPattern === 'Other benign cyst') {
      const other = stripDot(v.cystOther).toUpperCase();
      clauses.push(other || 'BENIGN RENAL CYST');
    } else {
      clauses.push(CYST_DX[v.cystPattern] || 'AUTOSOMAL DOMINANT POLYCYSTIC KIDNEY DISEASE');
    }
    if (v.cystLining === 'Fibrous wall without residual epithelium') clauses.push('no epithelial lining identified');
  } else if (cat === CAT_GRAFT) {
    const g = v.graftPattern === 'Other'
      ? (stripDot(v.graftPatternOther).toUpperCase() || 'CHRONIC ALLOGRAFT DAMAGE')
      : (GRAFT_DX[v.graftPattern] || 'CHRONIC ACTIVE T-CELL-MEDIATED REJECTION');
    clauses.push(`FAILED RENAL ALLOGRAFT with ${g}`);
    if (v.graftThrombosis && v.graftThrombosis !== 'Absent' && v.graftPattern !== 'Allograft vascular thrombosis with infarction') {
      clauses.push(v.graftThrombosis.toUpperCase());
    }
    if (v.graftInfarction && v.graftInfarction !== 'Absent' && v.graftPattern !== 'Allograft vascular thrombosis with infarction') {
      clauses.push(v.graftInfarction.toUpperCase());
    }
  } else if (cat === CAT_AML) {
    const main = AML_DX[v.amlSubtype] || 'ANGIOMYOLIPOMA';
    clauses.push(v.amlAtypia === 'Present — see comment' ? `${main}; see comment` : main);
    if (v.amlMargin === 'Clear (completely excised)') clauses.push('excision margin clear');
    else if (v.amlMargin === 'Involved') clauses.push('excision margin involved');
  } else {
    clauses.push(DESC_DX[v.descriptiveFinding] || 'NO EVIDENCE OF MALIGNANCY');
  }

  if (!isCystProc(v)) {
    if (ARTERY_DX[v.renalArtery] && !(cat === CAT_GRAFT && v.renalArtery === 'Thrombosis')) {
      clauses.push(ARTERY_DX[v.renalArtery]);
    }
    if (v.urothelium === URO_CIS) clauses.push('UROTHELIAL CARCINOMA IN SITU');
    else if (v.urothelium === URO_INV) clauses.push('INVASIVE UROTHELIAL CARCINOMA; see comment');
  }

  if (v.malignancy === MAL_ADENOMA) clauses.push('incidental PAPILLARY ADENOMA');
  else if (v.malignancy === MAL_RCC) clauses.push('INCIDENTAL RENAL CELL CARCINOMA; see comment');
  else if (v.malignancy === MAL_UC && !(!isCystProc(v) && v.urothelium === URO_INV)) clauses.push('INCIDENTAL UROTHELIAL CARCINOMA; see comment');
  else if (v.malignancy === MAL_OTHER) clauses.push('MALIGNANCY IDENTIFIED; see comment');

  return clauses.join('; ');
}

export function diagnosis(part) {
  const v = part.values;
  const head = ['KIDNEY', sideWord(v), lc1(procLabel(v))].filter(Boolean).join(', ');
  return `(${part.label}) ${head} - ${mainLine(v)}`;
}

// ---------- flags & checks ----------

export function flags(parts) {
  const out = [];
  for (const p of parts || []) {
    const v = p.values || {};
    if (v.malignancy === MAL_UC || (!isCystProc(v) && v.urothelium === URO_INV)) out.push('urothelialCancer');
    if (categoryOf(v) === CAT_AML && (v.amlSubtype === 'Epithelioid angiomyolipoma' || v.amlAtypia === 'Present — see comment')) {
      out.push('epithelioidOrAtypicalAml');
    }
    if (categoryOf(v) === CAT_CYST && v.cystPattern === 'Acquired cystic kidney disease (ACKD)' && v.malignancy === MAL_NONE) {
      out.push('ackdBenign');
    }
  }
  return [...new Set(out)];
}

export function validate(part) {
  const v = part.values;
  const { out, at, err, warn } = checks();
  const info = (m, f) => at('info', m, f);
  const cat = categoryOf(v);

  if (!sideWord(v)) warn('The side is not stated.', 'side');
  if (!stripDot(v.dimensions)) warn('Record the kidney / specimen dimensions (RCPath G099 §2.1).', 'dimensions');

  if (v.procedure === 'Other' && !stripDot(v.procedureOther)) err('Specify the procedure.', 'procedureOther');
  if (cat === CAT_CHRONIC && v.chronicCause === 'Other' && !stripDot(v.chronicCauseOther)) err('Specify the cause of chronic renal damage.', 'chronicCauseOther');
  if (cat === CAT_CYST && v.cystPattern === 'Other benign cyst' && !stripDot(v.cystOther)) err('Specify the benign cyst type.', 'cystOther');
  if (cat === CAT_GRAFT && v.graftPattern === 'Other' && !stripDot(v.graftPatternOther)) err('Specify the failed allograft pathology.', 'graftPatternOther');

  if (/cystic\s+nephroma/i.test(`${v.cystOther || ''} ${v.additionalNotes || ''}`)) {
    warn('Cystic nephroma (mixed epithelial and stromal tumour family) is a neoplastic lesion excluded from the non-neoplastic kidney template.', 'cystPattern');
  }

  if (isCystProc(v) && cat !== CAT_CYST && cat !== CAT_DESC) {
    warn('Procedure is a cyst deroofing / cyst wall excision, but the primary pathology is not cystic.', 'category');
  }
  if (v.procedure === 'Graft nephrectomy' && cat !== CAT_GRAFT) {
    warn('Procedure is Graft nephrectomy, but the primary pathology is not set to Failed renal allograft.', 'category');
  }

  if (cat === CAT_CYST && v.cystPattern === 'Acquired cystic kidney disease (ACKD)' && v.malignancy === MAL_NONE) {
    info('Acquired cystic kidney disease carries an increased risk of incidental ACD-RCC; ensure solid or haemorrhagic areas and thickened cyst walls are thoroughly sampled.', 'malignancy');
  }
  if (cat === CAT_CYST && v.cystPattern === 'Autosomal dominant polycystic kidney disease (ADPKD)' && v.malignancy === MAL_NONE) {
    info('Sample any thickened cyst wall or solid / haemorrhagic nodule to exclude incidental renal cell carcinoma.', 'malignancy');
  }

  if (cat === CAT_GRAFT) {
    if (/antibody-mediated|Mixed/i.test(v.graftPattern || '') && v.c4d === 'Not performed') {
      warn('Antibody-mediated rejection (Banff 2022): record peritubular capillary C4d status.', 'c4d');
    }
    if (v.graftPattern === 'BK polyomavirus nephropathy' && v.sv40 !== 'Positive in tubular epithelial nuclei') {
      warn('BK polyomavirus nephropathy: confirm with SV40 immunohistochemistry.', 'sv40');
    }
  }

  if (cat === CAT_AML) {
    if (v.amlSubtype === 'Epithelioid angiomyolipoma' || v.amlAtypia === 'Present — see comment') {
      warn('Epithelioid angiomyolipoma (>=80% epithelioid cells) or atypical AML: assess adverse features (pleomorphism, >=2 mitoses/10 HPF, atypical mitoses, necrosis, venous/extrarenal extension) and consider MDT review.', 'amlAtypia');
    }
    if ((v.amlSubtype === 'Fat-poor / smooth muscle-predominant angiomyolipoma' || v.amlSubtype === 'Epithelioid angiomyolipoma') && !ticked(v.amlIhc).length) {
      info('Fat-poor and epithelioid angiomyolipomas can mimic RCC: confirm with HMB45, Melan-A, SMA (positive) and AE1/AE3, PAX8 (negative).', 'amlIhc');
    }
  }

  if (v.malignancy === MAL_RCC) {
    warn('Incidental renal cell carcinoma identified: click Upgrade this part to complete formal pTNM staging on the Kidney Ca synoptic template.', 'malignancy');
  }
  if (v.malignancy === MAL_UC || (!isCystProc(v) && v.urothelium === URO_INV)) {
    warn(
      'Urothelial carcinoma identified: use the Ureter / pelvis Ca synoptic template for formal pTNM staging.',
      v.malignancy === MAL_UC ? 'malignancy' : 'urothelium'
    );
  }

  return out;
}

// Cross-template upgrade: when an incidental renal cell carcinoma is identified, offer
// "Upgrade this part" into the Kidney Ca synoptic (schemas/kidney_carcinoma.json) carrying
// specimen metadata and gross measurements over.
export const UPGRADE_TO = {
  to: 'kidney_carcinoma',
  label: 'Upgrade this part',
  when: (v) => v.malignancy === MAL_RCC,
  map: (v) => ({
    specimenName: stripDot(v.specimenName),
    procedure: v.procedure === 'Partial nephrectomy' ? 'Partial nephrectomy' : 'Total nephrectomy',
    laterality: ['Left', 'Right'].includes(v.side) ? v.side : 'Not specified',
    weight: v.weight ? String(v.weight) : '',
    specimenDims: stripDot(v.dimensions),
    blocks: v.blocks ? String(v.blocks) : ''
  })
};

export default { specimenName, macro, blockKey, microscopy, diagnosis, flags, validate, UPGRADE_TO };
