// Lung — non-neoplastic / benign resection. Pure functions: (part, ctx) -> string.
//
// Grounding: WHO Classification of Tumours: Thoracic Tumours (5th edition, 2021);
//   Stocker Classification of Congenital Pulmonary Airway Malformations (CPAM) &
//   Bronchopulmonary Sequestration; RCPath Tissue Pathways for Non-Neoplastic Thoracic
//   Pathology. Full grounding notes in docs/reference/lung_benign-morphology.md.
//
// Covers:
//   - Congenital malformations & sequestration (intralobar, extralobar, hybrid sequestration/CPAM,
//     CPAM types 1–4, bronchogenic cyst, congenital lobar overinflation, bronchial atresia)
//   - Emphysema, bullae & pneumothorax (subpleural blebs/bullae, bullous emphysema,
//     spontaneous pneumothorax with eosinophilic pleuritis, catamenial pneumothorax / endometriosis)
//   - Bronchiectasis, infection & inflammatory lesions (bronchiectasis, aspergilloma,
//     necrotising / non-necrotising granulomatous inflammation, lung abscess, organising pneumonia,
//     endogenous lipoid pneumonia, IgG4-related lung disease)
//   - Benign pulmonary tumours & tumour-like lesions (pulmonary hamartoma, sclerosing pneumocytoma,
//     solitary fibrous tumour, intrapulmonary lymph node, chondroma, IMT, granular cell tumour,
//     meningothelial-like nodule, clear cell 'sugar' tumour / PEComa)
//   - Vascular & ischaemic lesions (pulmonary AVM, infarction, organising haematoma, thromboembolism)
//   - Descriptive / unremarkable lung parenchyma
//   - Cross-template UPGRADE_TO -> lung_carcinoma when incidental carcinoma or carcinoid is found
//
// Wording is protected by tests/lung_benign.test.js and tests/fixtures/lung_benign/.

import { stripDot, letteredBlockKey, checks } from './_house.js';

export const CAT_MALFORM = 'Congenital malformation / sequestration';
export const CAT_BULLA = 'Emphysema, bullae and pneumothorax';
export const CAT_INFECT = 'Bronchiectasis, infection and inflammatory';
export const CAT_TUMOUR = 'Benign pulmonary tumour / tumour-like lesion';
export const CAT_VASC = 'Vascular and ischaemic lesion';
export const CAT_DESC = 'No specific abnormality / descriptive';

export const MAL_NONE = 'No evidence of malignancy';
export const MAL_CA = 'Incidental lung carcinoma — upgrade to Lung Ca template';
export const MAL_NET = 'Incidental carcinoid / neuroendocrine tumour — upgrade to Lung Ca template';
export const MAL_AAH = 'Atypical adenomatous hyperplasia (AAH) / focal AIS — see comment';
export const MAL_OTHER = 'Other malignancy — see comment';

export const SEQUESTRATION_TYPES = [
  'Intralobar bronchopulmonary sequestration',
  'Extralobar bronchopulmonary sequestration',
  'Hybrid lesion (bronchopulmonary sequestration with CPAM type 2)'
];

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

/** Convert cm specimen dimensions ("12.0 x 8.5 x 4.5") to mm ("120 x 85 x 45") for lung_carcinoma UPGRADE_TO. */
export function cmDimsToMm(raw) {
  const s = stripDot(raw);
  if (!s) return '';
  if (/\bmm\b/i.test(s)) return s.replace(/\s*mm\b/gi, '').replace(/\s*[xX×]\s*/g, ' x ').trim();
  const clean = s.replace(/\s*cm\b/gi, '').trim();
  const parts = clean.split(/\s*[xX×]\s*/).filter(Boolean);
  if (!parts.length || parts.some((p) => !Number.isFinite(parseFloat(p)))) return clean;
  return parts.map((p) => {
    const mm = Math.round(parseFloat(p) * 10);
    return String(mm);
  }).join(' x ');
}

const isCystProc = (v) => v.procedure === 'Cyst excision';
const isBullaProc = (v) => v.procedure === 'Bullectomy';
const isPneumonectomy = (v) => v.procedure === 'Pneumonectomy';
const isSequestration = (v) => categoryOf(v) === CAT_MALFORM && SEQUESTRATION_TYPES.includes(v.malformType || 'Intralobar bronchopulmonary sequestration');
const sideWord = (v) => (['Left', 'Right', 'Bilateral'].includes(v.side) ? v.side.toLowerCase() : '');
const procLabel = (v) => (v.procedure === 'Other' ? (stripDot(v.procedureOther) || 'Resection') : (v.procedure || 'Lobectomy'));
const defaultBlocks = (v) => {
  if (isBullaProc(v) || isCystProc(v)) return 2;
  if (v.procedure === 'Wedge resection') return 3;
  if (v.procedure === 'Sequestrectomy') return 4;
  return 5;
};
const blockCount = (v) => Math.max(1, Math.round(num(v.blocks) ?? defaultBlocks(v)));
const allEmbedded = (v) => v.blockScheme === 'All embedded';
const categoryOf = (v) => v.category || CAT_MALFORM;

/** Concise anatomical site phrase combining side + lobe/site (e.g. "left lower lobe", "left extralobar"). */
export function sitePhrase(v) {
  const side = sideWord(v);
  const lobe = v.lobe || 'Not stated';
  if (isPneumonectomy(v) || lobe === 'Whole lung' || lobe === 'Not stated') return side;
  if (lobe === 'Extralobar / separate thoracic mass') return [side, 'extralobar'].filter(Boolean).join(' ');
  if (lobe === 'Subdiaphragmatic / extrathoracic') return [side, 'subdiaphragmatic'].filter(Boolean).join(' ');
  if (lobe === 'Other') {
    const other = stripDot(v.lobeOther);
    if (!other) return side;
    if (side && !new RegExp(`\\b${side}\\b`, 'i').test(other)) return `${side} ${lc1(other)}`;
    return lc1(other);
  }
  return [side, lc1(lobe)].filter(Boolean).join(' ');
}

// ---------- specimen ----------

export function specimenName(part) {
  const v = part.values;
  const typed = stripDot(v.specimenName);
  if (typed) return typed;
  return ['Lung', sitePhrase(v), lc1(procLabel(v))].filter(Boolean).join(', ');
}

// ---------- macroscopic description ----------

const PLEURA = {
  'Smooth and glistening': 'The visceral pleural surface is smooth and glistening.',
  'Fibrous adhesions / thickened pleura': 'The visceral pleura shows fibrous adhesions and focal thickening.',
  'Separate complete visceral pleural investment (extralobar)': 'The specimen is invested by its own separate, complete visceral pleura.',
  'Subpleural blebs / bullae': 'Subpleural blebs and bullae are present on the pleural surface.',
  'Ruptured bulla / pleural defect': 'A ruptured subpleural bulla with a focal pleural defect is identified.',
  'Puckered / retracted overlying a lesion': 'The overlying visceral pleura is focally puckered.',
  'Fibrinous exudate': 'The visceral pleura is covered by a fibrinous exudate.'
};

const CUT_SURFACE = {
  'Multicystic and consolidated parenchyma filled with mucoid / purulent material':
    'On sectioning, the parenchyma is consolidated and multicystic, with dilated spaces containing mucoid to purulent material.',
  'Multiple thin-walled cysts (CPAM-like)':
    'On sectioning, the parenchyma contains multiple thin-walled cystic spaces.',
  'Unilocular cyst filled with mucoid / turbid fluid':
    'On sectioning, a unilocular cyst filled with mucoid to turbid fluid is present.',
  'Emphysematous parenchyma with subpleural bullae':
    'On sectioning, the lung parenchyma shows emphysematous change with subpleural bullae.',
  'Dilated bronchi extending to the pleura (bronchiectasis)':
    'On sectioning, markedly dilated thick-walled bronchi filled with mucopurulent secretions extend towards the subpleural region.',
  'Cavitary lesion containing friable brown-grey fungal ball (mycetoma)':
    'On sectioning, a cavitary lesion contains a friable brown-grey mass consistent with a fungal ball.',
  'Necrotic / suppurative abscess cavity':
    'On sectioning, a necrotic suppurative abscess cavity surrounded by consolidated lung parenchyma is present.',
  'Caseating / tan-yellow necrotic nodule(s)':
    'On sectioning, well-demarcated tan-yellow necrotic nodule(s) are identified.',
  'Well-circumscribed glistening lobulated cartilaginous nodule':
    'On sectioning, a well-circumscribed glistening lobulated pale-grey cartilaginous nodule is identified.',
  'Well-circumscribed firm tan-white / haemorrhagic solid nodule':
    'On sectioning, a well-circumscribed firm tan-white to haemorrhagic solid nodule is identified.',
  'Wedge-shaped firm dark-red haemorrhagic area (infarct)':
    'On sectioning, a wedge-shaped subpleural firm dark-red haemorrhagic area consistent with infarction is present.',
  'Dilated tortuous subpleural / parenchymal vessels':
    'On sectioning, dilated tortuous abnormal vascular channels are identified within the parenchyma.',
  'Spongy, unremarkable parenchyma':
    'On sectioning, the lung parenchyma is spongy and unremarkable.'
};

export function macro(part, ctx) {
  if (ctx?.options && ctx.options.macro === false) return '';
  const v = part.values;
  const s = [];
  const side = sideWord(v);
  const site = sitePhrase(v);
  const dim = sizePhrase(v.dimensions);
  const b = blockCount(v);
  const plural = b === 1 ? '' : 's';

  if (isCystProc(v)) {
    const pref = side ? `${side} ` : '';
    s.push(`Received in formalin is a ${pref}pulmonary cyst excision specimen${dim ? ` measuring ${dim}` : ''}.`);
  } else {
    const w = isBullaProc(v) ? null : num(v.weight);
    const weightStr = w !== null && w > 0 ? `weighing ${Math.round(w)} g` : '';
    const dimStr = dim ? `measuring ${dim}` : '';
    const measures = [weightStr, dimStr].filter(Boolean).join(' and ');
    let noun;
    if (isPneumonectomy(v)) {
      noun = `a ${side ? `${side} ` : ''}pneumonectomy specimen`;
    } else if (site && site !== side) {
      noun = `a ${site} ${lc1(procLabel(v))} specimen`;
    } else if (side) {
      noun = `a ${side} lung ${lc1(procLabel(v))} specimen`;
    } else {
      noun = `a lung ${lc1(procLabel(v))} specimen`;
    }
    s.push(`Received in formalin is ${noun}${measures ? ` ${measures}` : ''}.`);
  }

  if (PLEURA[v.pleuralSurface]) s.push(PLEURA[v.pleuralSurface]);
  if (CUT_SURFACE[v.cutSurface]) s.push(CUT_SURFACE[v.cutSurface]);
  else if (v.cutSurface && v.cutSurface !== 'Not specified') s.push(`On sectioning, ${lc1(v.cutSurface)}.`);

  if (categoryOf(v) === CAT_MALFORM) {
    if (v.aberrantVesselGross === 'Identified — systemic feeding artery present') {
      s.push('An aberrant systemic feeding artery is identified.');
    } else if (v.aberrantVesselGross === 'Identified — clipped / ligated systemic feeding artery') {
      s.push('A clipped/ligated aberrant systemic feeding artery is identified.');
    }
  }

  const lesionSz = withUnit(v.lesionSizeCm, 'cm');
  if (lesionSz) {
    if (categoryOf(v) === CAT_BULLA || isBullaProc(v)) {
      s.push(`The largest bulla measures ${lesionSz} in greatest dimension.`);
    } else if (isCystProc(v) || (categoryOf(v) === CAT_MALFORM && /CPAM|Bronchogenic cyst/i.test(v.malformType || ''))) {
      s.push(`The largest cyst measures ${lesionSz} in diameter.`);
    } else {
      s.push(`The dominant lesion measures ${lesionSz} in greatest dimension.`);
    }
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
  const mode = allEmbedded(v) ? 'all embedded' : 'representative sections';

  if (isCystProc(v)) {
    return `(${part.label}) ${range} Pulmonary cyst wall, ${mode}.`;
  }
  if (isBullaProc(v)) {
    return `(${part.label}) ${range} Subpleural bullae and adjacent lung parenchyma, ${mode}.`;
  }
  if (isSequestration(v)) {
    const extralobar = v.malformType === 'Extralobar bronchopulmonary sequestration' || v.procedure === 'Sequestrectomy';
    const hasVessel = /^Identified/.test(v.aberrantVesselGross || '');
    if (b === 1) return `(${part.label}) (1) Sequestered lung parenchyma${hasVessel ? ' and aberrant systemic artery' : ''}, ${mode}.`;
    if (extralobar) {
      if (b === 2) return `(${part.label}) (1) Vascular pedicle${hasVessel ? ' (aberrant systemic feeding artery)' : ''}. (2) Sequestered lung parenchyma.`;
      return `(${part.label}) (1) Vascular pedicle${hasVessel ? ' (aberrant systemic feeding artery)' : ''}. (2-${b}) Sequestered lung parenchyma, ${mode}.`;
    }
    if (b === 2) return `(${part.label}) (1) Bronchial and vascular resection margins. (2) Sequestered lung parenchyma.`;
    if (hasVessel) {
      return `(${part.label}) (1) Bronchial and vascular resection margins. (2) Aberrant systemic feeding artery. (${b === 3 ? '3' : `3-${b}`}) Sequestered lung parenchyma, ${mode}.`;
    }
    return `(${part.label}) (1) Bronchial and vascular resection margins. (2-${b}) Sequestered lung parenchyma and adjacent lung, ${mode}.`;
  }
  if (categoryOf(v) === CAT_TUMOUR) {
    if (b === 1) return `(${part.label}) (1) Pulmonary lesion and adjacent parenchyma, ${mode}.`;
    if (b === 2) return `(${part.label}) (1) Pulmonary lesion with excision margin. (2) Background lung parenchyma.`;
    return `(${part.label}) (1-${b - 1}) Pulmonary lesion with interface and excision margin. (${b}) Background lung parenchyma.`;
  }
  if (b === 1) return `(${part.label}) (1) Lung parenchyma, ${mode}.`;
  if (b === 2) return `(${part.label}) (1) Resection margin(s). (2) Lung parenchyma.`;
  return `(${part.label}) (1) Bronchial and vascular resection margins. (2-${b}) Lung parenchyma and pleura, ${mode}.`;
}

// ---------- microscopy ----------

const MALFORM_PROSE = {
  'Intralobar bronchopulmonary sequestration':
    'Sections show intralobar bronchopulmonary sequestration composed of maldeveloped, non-functioning pulmonary parenchyma lacking normal tracheobronchial communication.',
  'Extralobar bronchopulmonary sequestration':
    'Sections show extralobar bronchopulmonary sequestration invested by its own separate visceral pleura, composed of maldeveloped lung parenchyma with dilated bronchiolar and alveolar structures.',
  'Hybrid lesion (bronchopulmonary sequestration with CPAM type 2)':
    'Sections show a hybrid congenital pulmonary lesion combining features of bronchopulmonary sequestration and congenital pulmonary airway malformation (CPAM) type 2, with multiple small back-to-back cysts lined by cuboidal to columnar bronchiolar-type epithelium.',
  'Congenital pulmonary airway malformation (CPAM), type 1':
    'Sections show congenital pulmonary airway malformation (CPAM), type 1, composed of large cystic spaces lined by pseudostratified ciliated columnar respiratory epithelium with fibromuscular walls.',
  'Congenital pulmonary airway malformation (CPAM), type 2':
    'Sections show congenital pulmonary airway malformation (CPAM), type 2, composed of multiple small uniform back-to-back cysts lined by cuboidal to columnar bronchiolar-type epithelium with thin fibromuscular walls.',
  'Congenital pulmonary airway malformation (CPAM), type 3':
    'Sections show congenital pulmonary airway malformation (CPAM), type 3, characterised by compact, adenomatoid microcystic bronchiolar-type structures lined by ciliated cuboidal epithelium.',
  'Congenital pulmonary airway malformation (CPAM), type 4':
    'Sections show congenital pulmonary airway malformation (CPAM), type 4, characterised by peripheral thin-walled cystic airspaces lined by flattened alveolar-type epithelium without a subepithelial primitive mesenchymal cambium layer.',
  'Bronchogenic cyst':
    'Sections show a bronchogenic cyst lined by bland pseudostratified ciliated columnar respiratory epithelium, with a fibromuscular wall containing mature hyaline cartilage, smooth muscle and seromucinous glands.',
  'Congenital lobar overinflation (emphysema)':
    'Sections show markedly overdistended, simplified alveolar spaces without destructive interstitial inflammation or fibrosis, in keeping with congenital lobar overinflation.',
  'Bronchial atresia':
    'Sections show focal bronchial obliteration with a distally dilated mucocele and surrounding hyperinflated lung parenchyma, in keeping with bronchial atresia.'
};

const SYSTEMIC_ARTERY_PROSE = {
  'Present (hypertrophied / atherosclerotic elastic artery)':
    'A prominent thick-walled aberrant systemic elastic artery showing intimal fibroplasia and atherosclerotic change is identified.',
  'Present (unremarkable elastic artery)':
    'An aberrant systemic elastic artery is identified.',
  'Not sampled / not identified histologically (correlate with imaging)':
    'An aberrant systemic elastic artery is not identified in the histological sections sampled; correlation with imaging and intraoperative findings is advised.'
};

const BULLA_PROSE = {
  'Subpleural blebs / bullae with emphysematous change':
    'Sections show lung parenchyma with emphysematous airspace enlargement and subpleural blebs and bullae.',
  'Bullous emphysema':
    'Sections show lung parenchyma with pronounced bullous emphysema characterised by large thin-walled subpleural and parenchymal emphysematous bullae.',
  'Apical subpleural scarring with blebs (spontaneous pneumothorax)':
    'Sections show subpleural blebs and bullae with apical fibroelastotic pleural scarring, consistent with spontaneous pneumothorax.',
  'Catamenial pneumothorax / pleural endometriosis':
    'Sections show lung parenchyma and visceral pleura containing foci of benign endometrial-type glands and/or stroma with haemosiderin-laden macrophages, consistent with pleural endometriosis in keeping with catamenial pneumothorax.'
};

const INFECT_PROSE = {
  Bronchiectasis:
    'Sections show lung parenchyma with markedly dilated bronchi exhibiting chronic mural inflammation, peribronchial fibrosis and luminal mucopurulent exudate, in keeping with bronchiectasis.',
  'Aspergilloma (fungal ball / mycetoma)':
    'Sections show a pulmonary cavity containing a tangled mass of septate fungal hyphae with acute-angle branching morphologically consistent with Aspergillus species (aspergilloma), lined by inflamed fibrous tissue and metaplastic epithelium.',
  'Necrotising granulomatous inflammation':
    'Sections show lung parenchyma containing confluent necrotising epithelioid granulomas with central caseous necrosis, rimmed by epithelioid histiocytes, lymphocytes and Langhans-type multinucleated giant cells.',
  'Non-necrotising granulomatous inflammation':
    'Sections show lung parenchyma containing well-formed non-necrotising epithelioid granulomas with multinucleated giant cells.',
  'Lung abscess / necrotising pneumonia':
    'Sections show lung parenchyma with suppurative necrosis, dense neutrophilic exudate, granulation tissue and surrounding organising fibrosis, in keeping with a lung abscess.',
  'Organising pneumonia':
    'Sections show patchy intra-alveolar and intrabronchiolar pale myxoid fibroblastic plugs (Masson bodies) with preserved background alveolar architecture and mild chronic interstitial inflammation, in keeping with organising pneumonia.',
  'Chronic lipoid / endogenous obstructive pneumonia':
    'Sections show alveolar spaces distended by numerous lipid-laden foamy macrophages with variable interstitial chronic inflammation and fibrosis, in keeping with endogenous lipoid pneumonia.',
  'IgG4-related lung disease':
    'Sections show dense lymphoplasmacytic inflammation rich in plasma cells accompanied by storiform fibrosis and obliterative phlebitis, in keeping with IgG4-related lung disease.'
};

const SPECIAL_STAINS_PROSE = {
  Pending: 'Special stains (ZN and GMS/PAS) are pending and will be reported in an addendum.',
  'Negative for acid-fast bacilli and fungal organisms': 'Special stains (ZN and GMS/PAS) are negative for acid-fast bacilli and fungal organisms.',
  'Acid-fast bacilli identified (ZN positive)': 'Ziehl-Neelsen stain demonstrates acid-fast bacilli.',
  'Fungal hyphae identified (GMS / PAS positive), non-invasive': 'GMS/PAS stains highlight septate fungal hyphae confined to the cavity lumen with no evidence of tissue invasion or angioinvasion.',
  'Invasive fungal hyphae identified (GMS / PAS positive) — see comment': 'GMS/PAS stains demonstrate invasive fungal hyphae within the pulmonary parenchyma; see comment.',
  'Fungal yeast forms identified (GMS / PAS positive)': 'GMS/PAS stains demonstrate fungal yeast forms.'
};

const TUMOUR_PROSE = {
  'Pulmonary hamartoma':
    'Sections show a well-circumscribed lobulated benign mesenchymal lesion composed of mature hyaline cartilage, fibromyxoid stroma and mature adipose tissue intersected by clefts lined by entrapped bland ciliated respiratory epithelium, in keeping with a pulmonary hamartoma.',
  'Sclerosing pneumocytoma':
    'Sections show a well-circumscribed benign neoplasm showing variable papillary, solid, sclerotic and haemorrhagic architecture composed of a dual population of surface cuboidal epithelial cells and uniform round stromal cells, in keeping with a sclerosing pneumocytoma.',
  'Solitary fibrous tumour':
    'Sections show a well-circumscribed spindle cell neoplasm composed of bland ovoid to spindled cells arranged in a patternless architecture within variably collagenous stroma containing branching staghorn-type blood vessels, in keeping with a solitary fibrous tumour.',
  'Intrapulmonary lymph node':
    'Sections show a well-circumscribed subpleural intrapulmonary lymph node with anthracotic pigment and reactive lymphoid follicles.',
  'Pulmonary chondroma':
    'Sections show a well-circumscribed lobulated nodule composed of mature hyaline cartilage surrounded by a thin fibrous pseudocapsule without entrapped epithelial clefts, in keeping with a pulmonary chondroma.',
  'Inflammatory myofibroblastic tumour':
    'Sections show a proliferation of bland myofibroblastic spindle cells arranged in fascicles within a variably myxoid to collagenous stroma accompanied by a prominent lymphoplasmacytic infiltrate, in keeping with an inflammatory myofibroblastic tumour.',
  'Granular cell tumour':
    'Sections show sheets and nests of polygonal cells with abundant granular eosinophilic cytoplasm and small uniform bland nuclei, in keeping with a granular cell tumour.',
  'Pulmonary meningothelial-like nodule(s)':
    'Sections show small interstitial whorled nests of bland uniform ovoid cells expanding alveolar septa, in keeping with pulmonary meningothelial-like nodule(s).',
  "PEComa / clear cell 'sugar' tumour":
    "Sections show a well-circumscribed nodule composed of sheets and nests of uniform epithelioid cells with abundant clear to eosinophilic cytoplasm separated by a rich sinusoidal capillary network, in keeping with a pulmonary clear cell 'sugar' tumour (PEComa)."
};

const VASC_PROSE = {
  'Pulmonary arteriovenous malformation (AVM)':
    'Sections show a conglomerate of markedly dilated, tortuous thin- and thick-walled abnormal vascular channels without an intervening normal capillary bed, in keeping with a pulmonary arteriovenous malformation.',
  'Pulmonary infarction (haemorrhagic)':
    'Sections show a well-demarcated subpleural zone of haemorrhagic coagulative necrosis with ghosts of alveolar septa and overlying fibrinous pleuritis, in keeping with pulmonary infarction.',
  'Organising pulmonary haematoma':
    'Sections show a circumscribed collection of blood clot, fibrin and haemosiderin-laden macrophages surrounded by organising granulation tissue and a fibrous wall, in keeping with an organising pulmonary haematoma.',
  'Pulmonary thromboembolism with organising thrombus':
    'Sections show organising and recanalising luminal thromboemboli within muscular pulmonary arteries.'
};

const DESC_PROSE = {
  'Unremarkable lung parenchyma':
    'Sections show unremarkable alveolated lung parenchyma and airways without significant pathological abnormality.',
  'Mild non-specific chronic inflammation and focal fibrosis':
    'Sections show lung parenchyma with mild non-specific chronic inflammation and focal interstitial fibrosis.',
  'Subpleural anthracosis and apical fibrous scar':
    'Sections show subpleural anthracosis and a bland apical fibroelastotic scar.',
  'Fibrous cyst wall without residual epithelial lining':
    'Sections show a benign fibrous cyst wall with chronic inflammation and no residual epithelial lining identified.',
  'Focal alveolar haemorrhage and oedema':
    'Sections show lung parenchyma with focal intra-alveolar haemorrhage and oedema.'
};

const BG_PROSE = {
  Unremarkable: 'The background lung parenchyma is unremarkable.',
  'Emphysematous change': 'The background lung parenchyma shows emphysematous change.',
  'Anthracosis and smoking-related change': 'The background lung parenchyma shows anthracosis and mild smoking-related respiratory bronchiolitis.',
  'Secondary obstructive / organising pneumonia': 'The adjacent lung parenchyma shows secondary obstructive and organising pneumonia.',
  'Focal interstitial fibrosis': 'The background lung parenchyma shows focal interstitial fibrosis.',
  'Vascular congestion / hypertensive change': 'The background lung parenchyma shows vascular congestion and mild hypertensive vascular changes.'
};

function marginSentence(v) {
  if (v.margins === 'Unremarkable / clear') {
    if (v.procedure === 'Wedge resection' || isBullaProc(v)) return 'The parenchymal resection margin is unremarkable.';
    if (v.procedure === 'Sequestrectomy') return 'The resection margin is unremarkable.';
    return 'The bronchial and vascular resection margins are unremarkable.';
  }
  if (v.margins === 'Chronic inflammation at bronchial margin') {
    return 'The bronchial resection margin shows mild chronic inflammation without atypia.';
  }
  if (v.margins === 'Lesion extends to parenchymal staple line') {
    return 'The lesion extends to the parenchymal staple-line margin.';
  }
  return '';
}

const LN_PROSE = {
  'Anthracotic and reactive, negative for malignancy': 'Hilar and intrapulmonary lymph nodes show anthracosis and reactive lymphoid hyperplasia.',
  'Reactive with non-necrotising granulomas': 'Hilar and intrapulmonary lymph nodes contain non-necrotising epithelioid granulomas.',
  'Necrotising granulomatous lymphadenitis': 'Hilar and intrapulmonary lymph nodes show necrotising granulomatous lymphadenitis.'
};

function ihcSentence(items, subject = 'the lesional cells') {
  const pos = [];
  const neg = [];
  const extra = [];
  for (const x of items) {
    if (x === 'Ki-67 low') { extra.push('the Ki-67 proliferation index is low'); continue; }
    if (x === 'AE1/AE3 positive (surface cells only)') { extra.push('AE1/AE3 highlights surface epithelial cells only (negative in stromal cells)'); continue; }
    if (/ positive$/i.test(x)) pos.push(x.replace(/ positive$/i, ''));
    else if (/ negative$/i.test(x)) neg.push(x.replace(/ negative$/i, ''));
  }
  if (!pos.length && !neg.length && !extra.length) return '';
  const bits = [];
  if (pos.length) bits.push(`positive for ${listJoin(pos)}`);
  if (neg.length) bits.push(`negative for ${listJoin(neg)}`);
  const sentences = [];
  if (bits.length) sentences.push(`On immunohistochemistry, ${subject} are ${bits.join(' and ')}.`);
  if (extra.length) sentences.push(`${bits.length ? 'In addition, ' : 'On immunohistochemistry, '}${listJoin(extra)}.`);
  return sentences.join(' ');
}

const MALFORM_FEAT_TEXT = {
  'Dilated mucus-filled airways / cysts lined by ciliated respiratory epithelium': 'dilated mucus-filled airways lined by ciliated respiratory epithelium',
  'Chronic inflammation and interstitial fibrosis': 'chronic inflammation with interstitial fibrosis'
};

export function microscopy(part) {
  const v = part.values;
  const s = [];
  const cat = categoryOf(v);

  if (cat === CAT_MALFORM) {
    const mt = v.malformType || 'Intralobar bronchopulmonary sequestration';
    if (mt === 'Other congenital pulmonary malformation') {
      const other = stripDot(v.malformOther);
      s.push(other ? `Sections show lung parenchyma with features of ${lc1(other)}.` : 'Sections show lung parenchyma with a congenital pulmonary malformation.');
    } else {
      s.push(MALFORM_PROSE[mt] || MALFORM_PROSE['Intralobar bronchopulmonary sequestration']);
    }
    if (SEQUESTRATION_TYPES.includes(mt) && SYSTEMIC_ARTERY_PROSE[v.systemicArtery]) {
      s.push(SYSTEMIC_ARTERY_PROSE[v.systemicArtery]);
    }
    const feats = ticked(v.malformFeatures);
    const hasNoAtypia = feats.includes('No cytological atypia or cambium-like mesenchymal proliferation');
    const regular = feats
      .filter((f) => f !== 'No cytological atypia or cambium-like mesenchymal proliferation')
      .map((f) => MALFORM_FEAT_TEXT[f] || lc1(f));
    if (regular.length) s.push(`Histological features include ${listJoin(regular)}.`);
    if (v.mucinousProlif === 'Focal bland mucinous cell clusters (benign)') {
      s.push('Focal clusters of bland mucinous columnar cells are present without cytological atypia or stromal invasion.');
    } else if (v.mucinousProlif === 'Extensive mucinous proliferation — see comment') {
      s.push('Extensive mucinous epithelial proliferation is identified; see comment.');
    }
    if (hasNoAtypia) s.push('No cytological atypia or primitive cambium-like mesenchymal proliferation is identified.');
  } else if (cat === CAT_BULLA) {
    if (v.bullaPattern === 'Other') {
      const other = stripDot(v.bullaOther);
      s.push(other ? `Sections show lung parenchyma with ${lc1(other)}.` : 'Sections show lung parenchyma with bullous emphysematous change.');
    } else {
      s.push(BULLA_PROSE[v.bullaPattern] || BULLA_PROSE['Subpleural blebs / bullae with emphysematous change']);
    }
    const feats = ticked(v.bullaFeatures);
    const hasNegMimics = feats.includes('No granulomas, Langerhans cell histiocytosis or LAM cells');
    const regular = feats
      .filter((f) => f !== 'No granulomas, Langerhans cell histiocytosis or LAM cells')
      .map((f) => lc1(f));
    if (regular.length) s.push(`Associated features include ${listJoin(regular)}.`);
    if (hasNegMimics) s.push('No granulomas, Langerhans cell histiocytosis or lymphangioleiomyomatosis (LAM) cells are identified.');
    if (v.bullaPattern === 'Catamenial pneumothorax / pleural endometriosis') {
      const ihc = ihcSentence(ticked(v.endoIhc), 'the endometrial foci');
      if (ihc) s.push(ihc);
    }
  } else if (cat === CAT_INFECT) {
    if (v.infectPattern === 'Other inflammatory / infectious lesion') {
      const other = stripDot(v.infectOther);
      s.push(other ? `Sections show lung parenchyma with features of ${lc1(other)}.` : 'Sections show lung parenchyma with inflammatory and infectious changes.');
    } else {
      s.push(INFECT_PROSE[v.infectPattern] || INFECT_PROSE.Bronchiectasis);
    }
    const feats = ticked(v.infectFeatures);
    const hasNoInv = feats.includes('No fungal tissue invasion or angioinvasion');
    const regular = feats
      .filter((f) => f !== 'No fungal tissue invasion or angioinvasion')
      .filter((f) => !(v.infectPattern === 'Aspergilloma (fungal ball / mycetoma)' && f === 'Septate acute-angle branching fungal hyphae (Aspergillus-type)'))
      .map((f) => lc1(f));
    if (regular.length) s.push(`Associated histological features include ${listJoin(regular)}.`);
    if (hasNoInv && v.specialStains !== 'Fungal hyphae identified (GMS / PAS positive), non-invasive') {
      s.push('There is no evidence of fungal tissue invasion or angioinvasion.');
    }
    if (SPECIAL_STAINS_PROSE[v.specialStains]) s.push(SPECIAL_STAINS_PROSE[v.specialStains]);
  } else if (cat === CAT_TUMOUR) {
    const bt = v.benignTumourType || 'Pulmonary hamartoma';
    if (bt === 'Other benign tumour / tumour-like lesion') {
      const other = stripDot(v.benignTumourOther);
      s.push(other ? `Sections show a benign pulmonary lesion (${lc1(other)}).` : 'Sections show a benign pulmonary tumour / tumour-like lesion.');
    } else {
      s.push(TUMOUR_PROSE[bt] || TUMOUR_PROSE['Pulmonary hamartoma']);
    }
    const sz = withUnit(v.tumourSizeMm, 'mm');
    if (sz) s.push(`The lesion measures ${sz} in greatest dimension.`);
    if (v.tumourAtypia === 'Present — see comment') {
      s.push('Cytological atypia, increased mitotic activity and/or necrosis are noted; see comment.');
    } else {
      s.push('There is no significant cytological atypia, coagulative tumour necrosis or increased mitotic activity.');
    }
    if (v.tumourMargin === 'Clear (completely excised)') s.push('The excision margin is clear.');
    else if (v.tumourMargin === 'Involved') s.push('The lesion extends to the excision margin.');
    else if (v.tumourMargin === 'Cannot be assessed / fragmented') s.push('Excision margin status cannot be assessed due to fragmentation.');
    const ihc = ihcSentence(ticked(v.tumourIhc), 'the tumour cells');
    if (ihc) s.push(ihc);
  } else if (cat === CAT_VASC) {
    if (v.vascularPattern === 'Other vascular / ischaemic lesion') {
      const other = stripDot(v.vascularOther);
      s.push(other ? `Sections show lung parenchyma with ${lc1(other)}.` : 'Sections show lung parenchyma with vascular and ischaemic changes.');
    } else {
      s.push(VASC_PROSE[v.vascularPattern] || VASC_PROSE['Pulmonary arteriovenous malformation (AVM)']);
    }
  } else {
    s.push(DESC_PROSE[v.descriptiveFinding] || DESC_PROSE['Unremarkable lung parenchyma']);
  }

  if (!isCystProc(v)) {
    const skipUnremarkableBg = cat === CAT_DESC && (v.descriptiveFinding || 'Unremarkable lung parenchyma') === 'Unremarkable lung parenchyma' && v.backgroundLung === 'Unremarkable';
    if (!skipUnremarkableBg && BG_PROSE[v.backgroundLung]) s.push(BG_PROSE[v.backgroundLung]);
    const skipDupMargin = cat === CAT_TUMOUR
      && (v.procedure === 'Wedge resection' || isBullaProc(v))
      && v.margins === 'Unremarkable / clear'
      && v.tumourMargin === 'Clear (completely excised)';
    if (!skipDupMargin) {
      const mText = marginSentence(v);
      if (mText) s.push(mText);
    }
  }
  if (LN_PROSE[v.lymphNodes]) s.push(LN_PROSE[v.lymphNodes]);

  if (v.malignancy === MAL_CA) {
    s.push('An incidental lung carcinoma is identified; see comment.');
  } else if (v.malignancy === MAL_NET) {
    s.push('An incidental pulmonary carcinoid / neuroendocrine tumour is identified; see comment.');
  } else if (v.malignancy === MAL_AAH) {
    s.push('Atypical adenomatous hyperplasia / focal adenocarcinoma in situ is identified; see comment.');
  } else if (v.malignancy === MAL_OTHER) {
    s.push('Malignancy is identified; see comment.');
  } else {
    s.push('There is no evidence of malignancy.');
  }

  const notes = stripDot(v.additionalNotes);
  if (notes) s.push(`${cap1(notes)}.`);
  return `(${part.label}) ${s.join(' ')}`;
}

// ---------- diagnosis ----------

const MALFORM_DX = {
  'Intralobar bronchopulmonary sequestration': 'INTRALOBAR BRONCHOPULMONARY SEQUESTRATION',
  'Extralobar bronchopulmonary sequestration': 'EXTRALOBAR BRONCHOPULMONARY SEQUESTRATION',
  'Hybrid lesion (bronchopulmonary sequestration with CPAM type 2)': 'BRONCHOPULMONARY SEQUESTRATION with CPAM TYPE 2-LIKE FEATURES (HYBRID LESION)',
  'Congenital pulmonary airway malformation (CPAM), type 1': 'CONGENITAL PULMONARY AIRWAY MALFORMATION (CPAM), TYPE 1',
  'Congenital pulmonary airway malformation (CPAM), type 2': 'CONGENITAL PULMONARY AIRWAY MALFORMATION (CPAM), TYPE 2',
  'Congenital pulmonary airway malformation (CPAM), type 3': 'CONGENITAL PULMONARY AIRWAY MALFORMATION (CPAM), TYPE 3',
  'Congenital pulmonary airway malformation (CPAM), type 4': 'CONGENITAL PULMONARY AIRWAY MALFORMATION (CPAM), TYPE 4',
  'Bronchogenic cyst': 'BRONCHOGENIC CYST',
  'Congenital lobar overinflation (emphysema)': 'CONGENITAL LOBAR OVERINFLATION',
  'Bronchial atresia': 'BRONCHIAL ATRESIA'
};

const BULLA_DX = {
  'Subpleural blebs / bullae with emphysematous change': 'SUBPLEURAL BLEBS AND BULLAE with EMPHYSEMATOUS CHANGE',
  'Bullous emphysema': 'BULLOUS EMPHYSEMA',
  'Apical subpleural scarring with blebs (spontaneous pneumothorax)': 'SUBPLEURAL BLEBS AND APICAL SCARRING',
  'Catamenial pneumothorax / pleural endometriosis': 'PLEURAL ENDOMETRIOSIS (CATAMENIAL PNEUMOTHORAX)'
};

const INFECT_DX = {
  Bronchiectasis: 'BRONCHIECTASIS',
  'Aspergilloma (fungal ball / mycetoma)': 'ASPERGILLOMA (FUNGAL BALL)',
  'Necrotising granulomatous inflammation': 'NECROTISING GRANULOMATOUS INFLAMMATION',
  'Non-necrotising granulomatous inflammation': 'NON-NECROTISING GRANULOMATOUS INFLAMMATION',
  'Lung abscess / necrotising pneumonia': 'LUNG ABSCESS',
  'Organising pneumonia': 'ORGANISING PNEUMONIA',
  'Chronic lipoid / endogenous obstructive pneumonia': 'ENDOGENOUS LIPOID PNEUMONIA',
  'IgG4-related lung disease': 'IgG4-RELATED LUNG DISEASE'
};

const TUMOUR_DX = {
  'Pulmonary hamartoma': 'PULMONARY HAMARTOMA',
  'Sclerosing pneumocytoma': 'SCLEROSING PNEUMOCYTOMA',
  'Solitary fibrous tumour': 'SOLITARY FIBROUS TUMOUR',
  'Intrapulmonary lymph node': 'INTRAPULMONARY LYMPH NODE',
  'Pulmonary chondroma': 'PULMONARY CHONDROMA',
  'Inflammatory myofibroblastic tumour': 'INFLAMMATORY MYOFIBROBLASTIC TUMOUR',
  'Granular cell tumour': 'GRANULAR CELL TUMOUR',
  'Pulmonary meningothelial-like nodule(s)': 'PULMONARY MENINGOTHELIAL-LIKE NODULE(S)',
  "PEComa / clear cell 'sugar' tumour": "PULMONARY CLEAR CELL 'SUGAR' TUMOUR (PEComa)"
};

const VASC_DX = {
  'Pulmonary arteriovenous malformation (AVM)': 'PULMONARY ARTERIOVENOUS MALFORMATION',
  'Pulmonary infarction (haemorrhagic)': 'PULMONARY INFARCTION',
  'Organising pulmonary haematoma': 'ORGANISING PULMONARY HAEMATOMA',
  'Pulmonary thromboembolism with organising thrombus': 'PULMONARY THROMBOEMBOLISM'
};

const DESC_DX = {
  'Unremarkable lung parenchyma': 'NO EVIDENCE OF MALIGNANCY',
  'Mild non-specific chronic inflammation and focal fibrosis': 'MILD CHRONIC INFLAMMATION AND FOCAL FIBROSIS',
  'Subpleural anthracosis and apical fibrous scar': 'SUBPLEURAL ANTHRACOSIS AND APICAL FIBROUS SCAR',
  'Fibrous cyst wall without residual epithelial lining': 'FIBROUS CYST WALL; no epithelial lining identified',
  'Focal alveolar haemorrhage and oedema': 'FOCAL ALVEOLAR HAEMORRHAGE AND OEDEMA'
};

export function mainLine(v) {
  const clauses = [];
  const cat = categoryOf(v);

  if (cat === CAT_MALFORM) {
    const mt = v.malformType || 'Intralobar bronchopulmonary sequestration';
    let main = mt === 'Other congenital pulmonary malformation'
      ? (stripDot(v.malformOther).toUpperCase() || 'CONGENITAL PULMONARY MALFORMATION')
      : (MALFORM_DX[mt] || 'INTRALOBAR BRONCHOPULMONARY SEQUESTRATION');
    if (ticked(v.malformFeatures).includes('Fungal colonisation / aspergilloma')) {
      main += ' with SECONDARY ASPERGILLOMA';
    }
    clauses.push(main);
    if (v.mucinousProlif === 'Extensive mucinous proliferation — see comment') {
      clauses.push('extensive mucinous epithelial proliferation; see comment');
    }
  } else if (cat === CAT_BULLA) {
    let main = v.bullaPattern === 'Other'
      ? (stripDot(v.bullaOther).toUpperCase() || 'BULLOUS EMPHYSEMA')
      : (BULLA_DX[v.bullaPattern] || 'SUBPLEURAL BLEBS AND BULLAE with EMPHYSEMATOUS CHANGE');
    if (ticked(v.bullaFeatures).includes('Reactive eosinophilic pleuritis') && v.bullaPattern !== 'Catamenial pneumothorax / pleural endometriosis') {
      main += main.includes(' with ') ? ' and REACTIVE EOSINOPHILIC PLEURITIS' : ' with REACTIVE EOSINOPHILIC PLEURITIS';
    }
    clauses.push(main);
  } else if (cat === CAT_INFECT) {
    const main = v.infectPattern === 'Other inflammatory / infectious lesion'
      ? (stripDot(v.infectOther).toUpperCase() || 'INFLAMMATORY / INFECTIOUS PULMONARY LESION')
      : (INFECT_DX[v.infectPattern] || 'BRONCHIECTASIS');
    clauses.push(main);
    if (v.specialStains === 'Acid-fast bacilli identified (ZN positive)') clauses.push('acid-fast bacilli identified');
    else if (v.specialStains === 'Invasive fungal hyphae identified (GMS / PAS positive) — see comment') clauses.push('invasive fungal hyphae identified; see comment');
    else if (v.specialStains === 'Fungal hyphae identified (GMS / PAS positive), non-invasive' && v.infectPattern !== 'Aspergilloma (fungal ball / mycetoma)') {
      clauses.push('non-invasive fungal hyphae identified');
    } else if (v.specialStains === 'Fungal yeast forms identified (GMS / PAS positive)') clauses.push('fungal yeast forms identified');
  } else if (cat === CAT_TUMOUR) {
    const bt = v.benignTumourType || 'Pulmonary hamartoma';
    const main = bt === 'Other benign tumour / tumour-like lesion'
      ? (stripDot(v.benignTumourOther).toUpperCase() || 'BENIGN PULMONARY LESION')
      : (TUMOUR_DX[bt] || 'PULMONARY HAMARTOMA');
    clauses.push(v.tumourAtypia === 'Present — see comment' ? `${main}; see comment` : main);
    if (v.tumourMargin === 'Clear (completely excised)') clauses.push('excision margin clear');
    else if (v.tumourMargin === 'Involved') clauses.push('excision margin involved');
  } else if (cat === CAT_VASC) {
    const main = v.vascularPattern === 'Other vascular / ischaemic lesion'
      ? (stripDot(v.vascularOther).toUpperCase() || 'VASCULAR / ISCHAEMIC PULMONARY LESION')
      : (VASC_DX[v.vascularPattern] || 'PULMONARY ARTERIOVENOUS MALFORMATION');
    clauses.push(main);
  } else {
    clauses.push(DESC_DX[v.descriptiveFinding] || 'NO EVIDENCE OF MALIGNANCY');
  }

  if (v.lymphNodes === 'Necrotising granulomatous lymphadenitis') clauses.push('NECROTISING GRANULOMATOUS LYMPHADENITIS');
  else if (v.lymphNodes === 'Reactive with non-necrotising granulomas') clauses.push('NON-NECROTISING GRANULOMATOUS LYMPHADENITIS');

  if (v.malignancy === MAL_CA) clauses.push('INCIDENTAL LUNG CARCINOMA; see comment');
  else if (v.malignancy === MAL_NET) clauses.push('INCIDENTAL PULMONARY CARCINOID / NEUROENDOCRINE TUMOUR; see comment');
  else if (v.malignancy === MAL_AAH) clauses.push('ATYPICAL ADENOMATOUS HYPERPLASIA / FOCAL AIS; see comment');
  else if (v.malignancy === MAL_OTHER) clauses.push('MALIGNANCY IDENTIFIED; see comment');

  return clauses.join('; ');
}

export function diagnosis(part) {
  const v = part.values;
  const head = ['LUNG', sitePhrase(v), lc1(procLabel(v))].filter(Boolean).join(', ');
  return `(${part.label}) ${head} - ${mainLine(v)}`;
}

// ---------- flags & checks ----------

export function flags(parts) {
  const out = [];
  for (const p of parts || []) {
    const v = p.values || {};
    const cat = categoryOf(v);
    if (v.malignancy === MAL_CA || v.malignancy === MAL_NET) out.push('incidentalLungNeoplasm');
    if (isSequestration(v) && v.systemicArtery === 'Not sampled / not identified histologically (correlate with imaging)') {
      out.push('sequestrationVesselNotSampled');
    }
    if (cat === CAT_MALFORM && v.mucinousProlif === 'Extensive mucinous proliferation — see comment') {
      out.push('extensiveMucinousProlif');
    }
    if (cat === CAT_MALFORM && v.malformType === 'Congenital pulmonary airway malformation (CPAM), type 4') {
      out.push('cpamType4');
    }
    if ((cat === CAT_INFECT && /granulomatous/i.test(v.infectPattern || '')) || /granulomatous/i.test(v.lymphNodes || '')) {
      out.push('granulomatousInflammation');
    }
    if (cat === CAT_TUMOUR && (
      ['Solitary fibrous tumour', 'Inflammatory myofibroblastic tumour'].includes(v.benignTumourType)
      || v.tumourAtypia === 'Present — see comment'
    )) {
      out.push('sftOrImtOrAtypical');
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
  if (!stripDot(v.dimensions)) warn('Record the specimen dimensions.', 'dimensions');

  if (v.procedure === 'Other' && !stripDot(v.procedureOther)) err('Specify the procedure.', 'procedureOther');
  if (v.lobe === 'Other' && !stripDot(v.lobeOther)) err('Specify the lobe or anatomical site.', 'lobeOther');
  if (cat === CAT_MALFORM && v.malformType === 'Other congenital pulmonary malformation' && !stripDot(v.malformOther)) {
    err('Specify the congenital pulmonary malformation.', 'malformOther');
  }
  if (cat === CAT_BULLA && v.bullaPattern === 'Other' && !stripDot(v.bullaOther)) {
    err('Specify the emphysema / pleural finding.', 'bullaOther');
  }
  if (cat === CAT_INFECT && v.infectPattern === 'Other inflammatory / infectious lesion' && !stripDot(v.infectOther)) {
    err('Specify the inflammatory or infectious lesion.', 'infectOther');
  }
  if (cat === CAT_TUMOUR && v.benignTumourType === 'Other benign tumour / tumour-like lesion' && !stripDot(v.benignTumourOther)) {
    err('Specify the benign pulmonary tumour or lesion.', 'benignTumourOther');
  }
  if (cat === CAT_VASC && v.vascularPattern === 'Other vascular / ischaemic lesion' && !stripDot(v.vascularOther)) {
    err('Specify the vascular or ischaemic lesion.', 'vascularOther');
  }

  if (isBullaProc(v) && cat !== CAT_BULLA && cat !== CAT_DESC) {
    warn('Procedure is Bullectomy, but primary pathology is not set to Emphysema, bullae and pneumothorax.', 'category');
  }
  if (isCystProc(v) && cat !== CAT_MALFORM && cat !== CAT_DESC) {
    warn('Procedure is Cyst excision, but primary pathology is not set to Congenital malformation / sequestration.', 'category');
  }

  // Congenital malformation / sequestration checks
  if (cat === CAT_MALFORM) {
    const mt = v.malformType || 'Intralobar bronchopulmonary sequestration';
    if (SEQUESTRATION_TYPES.includes(mt)
      && (v.aberrantVesselGross || 'Not identified / not stated') === 'Not identified / not stated'
      && v.systemicArtery === 'Not sampled / not identified histologically (correlate with imaging)') {
      warn('Bronchopulmonary sequestration: an aberrant systemic feeding artery is not recorded grossly or histologically; confirm preoperative CT angiography / intraoperative findings.', 'systemicArtery');
    }
    if (mt === 'Extralobar bronchopulmonary sequestration'
      && v.pleuralSurface !== 'Separate complete visceral pleural investment (extralobar)'
      && !ticked(v.malformFeatures).includes('Separate complete visceral pleural investment')) {
      info('Extralobar sequestration is invested by its own separate visceral pleura (distinguishing it from intralobar sequestration).', 'pleuralSurface');
    }
    if (mt === 'Congenital pulmonary airway malformation (CPAM), type 1') {
      if (v.mucinousProlif === 'Extensive mucinous proliferation — see comment') {
        warn('Extensive mucinous proliferation in CPAM type 1 requires thorough sampling to exclude KRAS-mutated invasive mucinous adenocarcinoma.', 'mucinousProlif');
      } else if (v.mucinousProlif === 'Focal bland mucinous cell clusters (benign)') {
        info('Focal bland mucinous clusters occur in CPAM type 1; ensure adequate sampling excludes invasive mucinous adenocarcinoma.', 'mucinousProlif');
      }
    }
    if (mt === 'Congenital pulmonary airway malformation (CPAM), type 4') {
      warn('CPAM type 4 closely mimics cystic (type I) pleuropulmonary blastoma (PPB); sample cyst walls extensively for a subepithelial cambium layer / rhabdomyoblastic stroma and correlate with DICER1.', 'malformType');
    }
  }

  // Emphysema / pneumothorax checks
  if (cat === CAT_BULLA) {
    if (v.bullaPattern === 'Catamenial pneumothorax / pleural endometriosis' && !ticked(v.endoIhc).length) {
      info('Catamenial pneumothorax / pleural endometriosis: consider confirming endometrial glands and stroma with ER, PR, PAX8 and CD10 immunohistochemistry.', 'endoIhc');
    }
    if (v.bullaPattern !== 'Catamenial pneumothorax / pleural endometriosis'
      && ticked(v.bullaFeatures).includes('Pleural endometriosis (endometrial glands and/or stroma)')) {
      warn('Pleural endometriosis is ticked under associated features; consider switching the primary pattern to Catamenial pneumothorax / pleural endometriosis.', 'bullaPattern');
    }
  }

  // Infection / granuloma checks
  if (cat === CAT_INFECT) {
    if (v.infectPattern === 'Necrotising granulomatous inflammation' && v.specialStains === 'Not performed') {
      warn('Necrotising granulomatous inflammation: perform ZN and GMS/PAS special stains and correlate with mycobacterial/fungal culture and PCR.', 'specialStains');
    }
    if (v.infectPattern === 'Aspergilloma (fungal ball / mycetoma)' && v.specialStains === 'Not performed') {
      info('Aspergilloma: GMS/PAS stains help confirm septate acute-angle branching hyphae and exclude cavity-wall tissue invasion or angioinvasion.', 'specialStains');
    }
    if (v.specialStains === 'Invasive fungal hyphae identified (GMS / PAS positive) — see comment') {
      warn('Invasive fungal infection identified: document tissue invasion, angioinvasion and hyphal morphology (Aspergillus vs Mucorales) in the comment and notify the clinical team urgently.', 'specialStains');
    }
  }

  // Benign tumour checks
  if (cat === CAT_TUMOUR) {
    const bt = v.benignTumourType || 'Pulmonary hamartoma';
    const ihc = ticked(v.tumourIhc);
    if (bt === 'Sclerosing pneumocytoma' && !ihc.length) {
      info('Sclerosing pneumocytoma: confirm dual cell population (surface cells TTF-1+, EMA+, AE1/AE3+; round stromal cells TTF-1+, EMA+, AE1/AE3−) to exclude adenocarcinoma or carcinoid.', 'tumourIhc');
    }
    if (bt === 'Solitary fibrous tumour' && !ihc.includes('STAT6 positive')) {
      warn('Solitary fibrous tumour: confirm diffuse nuclear STAT6 positivity (and CD34) and evaluate mitotic count (>=4/10 HPF), necrosis and size (Demicco risk stratification).', 'tumourIhc');
    }
    if (bt === 'Inflammatory myofibroblastic tumour') {
      info('Inflammatory myofibroblastic tumour (intermediate-grade neoplasm): assess ALK (or ROS1/NTRK) status and margin clearance.', 'tumourIhc');
    }
    if (bt === "PEComa / clear cell 'sugar' tumour" && !ihc.includes('HMB45 positive')) {
      info("Clear cell 'sugar' tumour (PEComa): confirm HMB45 positivity and AE1/AE3 negativity to exclude metastatic clear cell renal cell carcinoma.", 'tumourIhc');
    }
    if (v.tumourAtypia === 'Present — see comment') {
      warn('Atypia, increased mitotic activity or necrosis noted: document mitotic count, risk stratification and consider multidisciplinary team review.', 'tumourAtypia');
    }
  }

  // Incidental malignancy upgrade checks
  if (v.malignancy === MAL_CA || v.malignancy === MAL_NET) {
    warn('Incidental lung carcinoma or neuroendocrine tumour identified: click Upgrade this part to complete formal AJCC 9th edition pTNM staging on the Lung Ca synoptic template.', 'malignancy');
  }

  return out;
}

const UPGRADE_PROC = {
  'Wedge resection': 'Wedge resection',
  Segmentectomy: 'Segmentectomy',
  Lobectomy: 'Lobectomy',
  Bilobectomy: 'Bilobectomy',
  Pneumonectomy: 'Pneumonectomy'
};

const UPGRADE_LOBES = {
  'Upper lobe': ['Upper lobe'],
  'Middle lobe': ['Middle lobe'],
  'Lower lobe': ['Lower lobe'],
  Lingula: ['Lingula'],
  'Upper and middle lobes': ['Upper lobe', 'Middle lobe'],
  'Middle and lower lobes': ['Middle lobe', 'Lower lobe'],
  'Whole lung': ['Whole lung']
};

// Cross-template upgrade: when an incidental lung carcinoma or carcinoid/NET is found,
// offer "Upgrade this part" into the Lung Ca synoptic (schemas/lung_carcinoma.json)
// carrying specimen metadata, lobe(s), weight, and mm-converted dimensions over.
export const UPGRADE_TO = {
  to: 'lung_carcinoma',
  label: 'Upgrade this part',
  when: (v) => v.malignancy === MAL_CA || v.malignancy === MAL_NET,
  map: (v) => ({
    specimenName: stripDot(v.specimenName),
    procedure: UPGRADE_PROC[v.procedure] || 'Wedge resection',
    laterality: ['Right', 'Left'].includes(v.side) ? v.side : 'Not specified',
    lobes: UPGRADE_LOBES[v.lobe] || [],
    weight: v.weight ? String(v.weight) : '',
    specimenDims: cmDimsToMm(v.dimensions),
    blockKeyText: stripDot(v.blockKeyText)
  })
};

export default { specimenName, macro, blockKey, microscopy, diagnosis, flags, validate, UPGRADE_TO };
