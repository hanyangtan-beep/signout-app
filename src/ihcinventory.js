// Hospital IHC & ISH Stain Inventory (parsed from live QMH stainlist.dbf, last modified 2026-11-10).
// Counts: 185 Immuno (184 diagnostic + 1 negative control) + 5 ISH (3 diagnostic + 2 controls) = 190 total.
//
// Used by src/aiihc.js and src/aidraft.js to ground AI stain suggestions against available
// in-house antibodies and ISH probes while displaying standard pathology names.

export const HOSPITAL_IHC_INVENTORY = Object.freeze([
  { code: 'Actin', displayName: 'SMA', desc: 'Actin, Smooth Muscle', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'ACTH', displayName: 'ACTH', desc: 'Adrenocorticotropic Hormone', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'AE', displayName: 'AE1/AE3', desc: 'AE1/AE3, Cytokeratin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: '-ve', displayName: '-ve', desc: '-ve', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: true, isControl: true },
  { code: 'ALK1', displayName: 'ALK', desc: 'ALK1, Clone: 5A4', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'AFP', displayName: 'AFP', desc: 'alpha-1-Fetoprotein', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Ber-EP4', displayName: 'Ber-EP4', desc: 'Ber-EP4, Epithelial Antigen', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'bcl2', displayName: 'BCL2', desc: 'bcl-2 oncoprotein', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'bcl6', displayName: 'BCL6', desc: 'bcl-6 oncoprotein', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CA125', displayName: 'CA125', desc: 'CA125', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'C4d', displayName: 'C4d', desc: 'C4d', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Cal', displayName: 'Calcitonin', desc: 'Calcitonin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Calre', displayName: 'Calretinin', desc: 'Calretinin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Calp', displayName: 'Calponin', desc: 'Calponin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CAM', displayName: 'CAM 5.2', desc: 'Cam 5.2, Cytokeratin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD2', displayName: 'CD2', desc: 'CD2', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD3', displayName: 'CD3', desc: 'CD3', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD5', displayName: 'CD5', desc: 'CD5', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD7', displayName: 'CD7', desc: 'CD7', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD23', displayName: 'CD23', desc: 'CD23', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD34', displayName: 'CD34', desc: 'CD34', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD79a', displayName: 'CD79a', desc: 'CD79a', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'c-kit', displayName: 'CD117', desc: 'CD117, c-kit', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD138', displayName: 'CD138', desc: 'CD138', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CDX2', displayName: 'CDX2', desc: 'CDX2', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CG', displayName: 'Chromogranin A', desc: 'Chromogranin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Cyc D1', displayName: 'Cyclin D1', desc: 'Cyclin D1, bcl1', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CK7', displayName: 'CK7', desc: 'Cytokeratin 7', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CK19', displayName: 'CK19', desc: 'Cytokeratin 19', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CK20', displayName: 'CK20', desc: 'Cytokeratin 20', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CMV', displayName: 'CMV', desc: 'Cytomegalovirus', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Des', displayName: 'Desmin', desc: 'Desmin, D33', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'E-cad', displayName: 'E-cadherin', desc: 'E-cadherin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'EMA', displayName: 'EMA', desc: 'Epithelial Membrane Antigen', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'ER', displayName: 'ER', desc: 'Estrogen Receptor', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'F8', displayName: 'Factor VIII', desc: 'Factor VIII-related antigen', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'FSH', displayName: 'FSH', desc: 'Follicle Stimulating Hormone', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Gas', displayName: 'Gastrin', desc: 'Gastrin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'GFAP', displayName: 'GFAP', desc: 'Glial Fibrillary Acidic Protein', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Glu', displayName: 'Glucagon', desc: 'Glucagon', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'GCDFP', displayName: 'GCDFP-15', desc: 'Gross Cystic Disease Fluid Protein BRST2', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'GH', displayName: 'GH', desc: 'Growth Hormone', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'HBsAg', displayName: 'HBsAg', desc: 'HBsAg', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Hepa', displayName: 'HepPar-1', desc: 'Hepatocyte(+blocking)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'HSV', displayName: 'HSV', desc: 'Herpes Simplex Virus', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'HMB45', displayName: 'HMB45', desc: 'HMB45', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'hCG', displayName: 'hCG', desc: 'human Chorionic Gonadotropin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'hPL', displayName: 'hPL', desc: 'Placental Lactogen (human)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'IgA', displayName: 'IgA', desc: 'IgA', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'IgG', displayName: 'IgG', desc: 'IgG', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'IgM', displayName: 'IgM', desc: 'IgM', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Inh', displayName: 'Inhibin', desc: 'Inhibin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Ins', displayName: 'Insulin', desc: 'Insulin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'kappa', displayName: 'Kappa', desc: 'Kappa light chain', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'K903', displayName: '34betaE12', desc: 'k903 (34betaE12)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'lambda', displayName: 'Lambda', desc: 'Lambda light chain', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Lys', displayName: 'Lysozyme', desc: 'Lysozyme, Muramidase', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Meso', displayName: 'HBME-1', desc: 'Mesothelial cell (HBME-1)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'MIB1', displayName: 'Ki-67', desc: 'MIB1 (Ki67 Proliferating cells)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'MNF116', displayName: 'MNF116', desc: 'MNF116', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'MPO', displayName: 'MPO', desc: 'Myeloperoxidase', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Myoge', displayName: 'Myogenin', desc: 'Myogenin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'NF', displayName: 'Neurofilament', desc: 'Neurofilament', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'NSE', displayName: 'NSE', desc: 'Neuron Specific Enolase', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'p16', displayName: 'p16', desc: 'p16', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'p53', displayName: 'p53', desc: 'p53', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'p63', displayName: 'p63', desc: 'p63', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'PTH', displayName: 'PTH', desc: 'Parathyroid Hormone', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'PLAP', displayName: 'PLAP', desc: 'Placental Alkaline Phosphatase', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'PnC', displayName: 'Pneumocystis', desc: 'Pneumocystis Carinii', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'PR', displayName: 'PR', desc: 'Progesterone Receptor', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Prol', displayName: 'Prolactin', desc: 'Prolactin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'PSA', displayName: 'PSA', desc: 'Prostate Specific Antigen', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'PSAP', displayName: 'PSAP', desc: 'Prostate Specific Acid Phosphatase', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'S-100', displayName: 'S100', desc: 'S-100', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Ser', displayName: 'Serotonin', desc: 'Serotonin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Som', displayName: 'Somatostatin', desc: 'Somatostatin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Syn', displayName: 'Synaptophysin', desc: 'Synaptophysin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD4', displayName: 'CD4', desc: 'T4', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD8', displayName: 'CD8', desc: 'T8', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'TdT', displayName: 'TdT', desc: 'TdT', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'TIA-1', displayName: 'TIA-1', desc: 'TIA-1', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Thy', displayName: 'Thyroglobulin', desc: 'Thyroglobulin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'TSH', displayName: 'TSH', desc: 'Thyroid Stimulating Hormone', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'TTF', displayName: 'TTF-1', desc: 'Thyroid Transcription Factor, TTF-1', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Vim', displayName: 'Vimentin', desc: 'Vimentin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Melan-A', displayName: 'Melan-A', desc: 'Human Melan-A', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'PAX-5', displayName: 'PAX5', desc: 'PAX-5', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'GLY-3', displayName: 'Glypican-3', desc: 'GLYPICAN-3', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'IgG4', displayName: 'IgG4', desc: 'IgG4', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'NPM', displayName: 'NPM1', desc: 'Anti-Human Nucleophosmin', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'WT1', displayName: 'WT1', desc: 'WT1, Wilms\' Tumor 1', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CXCL13', displayName: 'CXCL13', desc: 'CXCL13', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'FLI-1', displayName: 'FLI-1', desc: 'FLI-1', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'TCR-bf1', displayName: 'TCR-betaF1', desc: 'T Cell Receptor beta Chain (TCRBC)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'TCR-CgM1', displayName: 'TCR-gamma', desc: 'T Cell Receptor Gamma Chain (TCRGC)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'h-CALD', displayName: 'Caldesmon', desc: 'Caldesmon', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'PAX-8', displayName: 'PAX8', desc: 'PAX-8, CLONE: MRQ-50', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'DOG1', displayName: 'DOG1', desc: 'DOG1, CLONE: SP31', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Napsin A', displayName: 'Napsin A', desc: 'Napsin A, CLONE: TMU-Ad02', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'NeuN', displayName: 'NeuN', desc: 'Neuronal Nuclei, CLONE: A60', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'IDH1', displayName: 'IDH1 R132H', desc: 'IDH1 R132H, Clone: H09', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'GPA', displayName: 'Glycophorin A', desc: 'Glycophorin A, Clone: JC159', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD61', displayName: 'CD61', desc: 'CD61, Clone: 2f2', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'SV40', displayName: 'SV40', desc: 'Simian virus 40 (MRQ-4)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'c-Myc', displayName: 'c-MYC', desc: 'c-Myc, Clone:Y69', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD10', displayName: 'CD10', desc: 'CALLA (CD10)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD15', displayName: 'CD15', desc: 'Leu M1 (CD15)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD1a', displayName: 'CD1a', desc: 'O10 (CD1a)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD20', displayName: 'CD20', desc: 'L26 (CD20)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD21', displayName: 'CD21', desc: 'CR2 (CD21)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD30', displayName: 'CD30', desc: 'BerH2 (CD30 Reed-sternberg cells )', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD31', displayName: 'CD31', desc: 'Endothelial Cell (CD31)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD35', displayName: 'CD35', desc: 'DRC (CD35)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD43', displayName: 'CD43', desc: 'MT1 (CD43)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD45', displayName: 'CD45', desc: 'Leucocyte Common Antigen (CD45)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD56', displayName: 'CD56', desc: 'NKH (CD56)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD57', displayName: 'CD57', desc: 'HNK-1, leu-7 (CD57)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD68', displayName: 'CD68', desc: 'Macrophage, KP1 (CD68)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD99', displayName: 'CD99', desc: 'O13, Ewing\'s Sarcoma (CD99)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CEA (m)', displayName: 'mCEA', desc: 'Carcinoembryonic antigen (monoclonal)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CEA (p)', displayName: 'pCEA', desc: 'Carcinoembryonic antigen (polyclonal)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CMV (e)', displayName: 'CMV (early)', desc: 'Early Cytomegalovirus', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'HER2', displayName: 'HER2', desc: 'Anti-HER-2/neu (clone 4B5)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'p57***', displayName: 'p57', desc: 'p57 (to exclude CHM)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD45R0', displayName: 'CD45RO', desc: 'UCHL1 (CD45R0)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'INI-1', displayName: 'INI1', desc: 'INI-1 (Anti-BAF47)', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'ATRX', displayName: 'ATRX', desc: 'ATRX, Clone: Rabbit Polyclonal', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Olig2', displayName: 'OLIG2', desc: 'Olig2, Clone: 211F1.1', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'MUM1', displayName: 'MUM1', desc: 'MUM1, Clone:MUM1p', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'PD-L1', displayName: 'PD-L1', desc: 'PD-L1(for Lymphoid), E1L3N, Cell Signal', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'MLH-1', displayName: 'MLH1', desc: 'MLH-1, Clone: G168-15', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'MSH2', displayName: 'MSH2', desc: 'MSH2, Clone: FE11', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'MSH6', displayName: 'MSH6', desc: 'MSH6, Clone: 44/MSH6', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'PMS2', displayName: 'PMS2', desc: 'PMS2, Clone: A16-4', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'B-catenin', displayName: 'Beta-catenin', desc: 'Beta-catenin, Clone: 14', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CK5/6', displayName: 'CK5/6', desc: 'CK5/6, Clone: D5/16B4', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'GATA3', displayName: 'GATA3', desc: 'GATA3, Clone: L50-823', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'MUC4', displayName: 'MUC4', desc: 'MUC4, Clone: 8G-7', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'p40', displayName: 'p40', desc: 'p40, Clone: BC28', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'SALL4', displayName: 'SALL4', desc: 'SALL4', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'GS', displayName: 'Glutamine synthetase', desc: 'Glutamine synthetase, Clone:6/GS', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'SOX11', displayName: 'SOX11', desc: 'SOX-11, CLONE: MRQ-58', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'LEF1', displayName: 'LEF1', desc: 'LEF1, CLONE: EP2030Y', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'HSP70', displayName: 'HSP70', desc: 'HSP70, Clone: W27', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'ARG1', displayName: 'Arginase-1', desc: 'Arginase 1, Clone: SP156', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'STAT6', displayName: 'STAT6', desc: 'STAT6, Clone: YE361', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD19', displayName: 'CD19', desc: 'CD19, Clone: BT51E', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Pit-1', displayName: 'PIT1', desc: 'Pit-1, Clone: D-7', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'SOX10', displayName: 'SOX10', desc: 'SOX10, Clone: EP268', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'SSTR2A', displayName: 'SSTR2A', desc: 'SSTR2A, Clone: UMB1', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'SF-1', displayName: 'SF1', desc: 'Steroidogenic Factor 1, Clone: N1665', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CAIX', displayName: 'CA-IX', desc: 'Carbonic Anhydrase IX, Clone: MQR-54', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'AMACR', displayName: 'AMACR', desc: 'p504s, Clone: SP116', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'BCOR', displayName: 'BCOR', desc: 'BCOR, Clone: C-10', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'OCT3/4', displayName: 'OCT3/4', desc: 'OCT3/4, Clone: N1NK', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'SATB2', displayName: 'SATB2', desc: 'SATB2, Clone: EP281', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Pan-Trk', displayName: 'Pan-TRK', desc: 'Pan-Trk, Clone: EPR17341', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'T-PIT', displayName: 'TPIT', desc: 'T-PIT, Anti-TBX19, Clone: Polyclonal', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CD33', displayName: 'CD33', desc: 'CD33, Clone: PWS44', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'H3K27me3', displayName: 'H3K27me3', desc: 'H3K27me3, Clone: C36B11', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'SMARCA4', displayName: 'SMARCA4', desc: 'SMARCA4 (BRG1), Clone: EPNCIR111A', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'MUC6', displayName: 'MUC6', desc: 'Mucin 6, Clone: CLH5', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'H3.3G34W', displayName: 'H3.3 G34W', desc: 'H3.3G34W, clone: RM263', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'SS18-SSX', displayName: 'SS18-SSX', desc: 'SS18-SSX fusion-specific, Clone: E9X9V', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'CathepsinK', displayName: 'Cathepsin K', desc: 'Cathepsin K, Clone: 3F9', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'NKX3.1', displayName: 'NKX3.1', desc: 'NKX3.1, Clone: EP356', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'AR.', displayName: 'AR', desc: 'Androgen Receptor, Clone: AR441', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'p120', displayName: 'p120', desc: 'p120 Catenin, Clone: MRQ-5', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'SDHB', displayName: 'SDHB', desc: 'Succinate dehydrogenase B, Polyclonal', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Rb', displayName: 'RB1', desc: 'Retinoblastoma protein, Clone: G3-245', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Bry', displayName: 'Brachyury', desc: 'Brachyury, Clone: EPR18113', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'PRAME', displayName: 'PRAME', desc: 'PRAME, Clone: EPR20330', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'DDIT3', displayName: 'DDIT3', desc: 'DDIT3, Clone: 9C8', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'ERG', displayName: 'ERG', desc: 'ERG, Clone: EPR3864', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'Claudin18', displayName: 'Claudin 18', desc: 'Claudin18, Clone:43-14A', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'BOB-1', displayName: 'BOB.1', desc: 'BOB-1, Clone: TG14', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'OCT-2', displayName: 'OCT2', desc: 'OCT-2, Clone: Oct-207', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'MyoD1', displayName: 'MyoD1', desc: 'Clone: EP212', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'FH', displayName: 'FH', desc: 'Fumarate Hydratase', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: '2SC', displayName: '2SC', desc: 'S-(2-succino)cysteine, Clone: Polyclonal', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'HHV-8', displayName: 'HHV8', desc: 'Human Herpesvirus 8, Clone:13B10', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'ICOS', displayName: 'ICOS', desc: 'ICOS, Clone: EPR20560', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'BRAF V600E', displayName: 'BRAF V600E', desc: 'BRAF V600E Clone:VE1', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'TCR-D', displayName: 'TCR-delta', desc: 'TCR-D, Clone:H-41', reqType: 'Immuno', reqGroup: 'Immuno', stainType: 'I', needLabel: false },
  { code: 'EBER', displayName: 'EBER ISH', desc: 'EBER (ISH Staining)', reqType: 'ISH', reqGroup: 'In Situ Hybridization', stainType: 'I', needLabel: false },
  { code: 'RNA +ve', displayName: 'RNA +ve', desc: 'RNA Positive control (ISH Staining)', reqType: 'ISH', reqGroup: 'In Situ Hybridization', stainType: 'I', needLabel: false, isControl: true },
  { code: 'ISH -ve', displayName: 'ISH -ve', desc: 'Negative Control (ISH Staining)', reqType: 'ISH', reqGroup: 'In Situ Hybridization', stainType: 'I', needLabel: false, isControl: true },
  { code: 'K-ISH', displayName: 'Kappa ISH', desc: 'Kappa probe (ISH Staining)', reqType: 'ISH', reqGroup: 'In Situ Hybridization', stainType: 'I', needLabel: false },
  { code: 'L-ISH', displayName: 'Lambda ISH', desc: 'Lambda probe (ISH Staining)', reqType: 'ISH', reqGroup: 'In Situ Hybridization', stainType: 'I', needLabel: false }
]);

export const HOSPITAL_DIAGNOSTIC_STAINS = Object.freeze(
  HOSPITAL_IHC_INVENTORY.filter((x) => !x.isControl)
);

export const HOSPITAL_IMMUNO_CODES = Object.freeze(
  HOSPITAL_DIAGNOSTIC_STAINS.filter((x) => x.reqType === 'Immuno').map((x) => x.code)
);

export const HOSPITAL_ISH_CODES = Object.freeze(
  HOSPITAL_IHC_INVENTORY.filter((x) => x.reqType === 'ISH').map((x) => x.code)
);

export const HOSPITAL_IHC_BY_CODE = Object.freeze(
  Object.fromEntries(HOSPITAL_IHC_INVENTORY.map((item) => [item.code.toUpperCase(), item]))
);

/** Normalise a stain name/code for lookup (strips whitespace, punctuation, and Greek beta). */
export function normalizeStainKey(name) {
  return String(name || '')
    .replace(/\u03b2/gi, 'beta')
    .replace(/\u03b1/gi, 'alpha')
    .replace(/\u03b3/gi, 'gamma')
    .replace(/\u03b4/gi, 'delta')
    .toUpperCase()
    .replace(/[\s_\-/().*]+/g, '');
}

/** Standard pathology synonyms mapped to QMH stain codes. */
const STAIN_ALIASES = {
  Actin: ['SMA', 'Smooth Muscle Actin', 'alpha-SMA', 'aSMA', 'ASMA', 'Actin'],
  AE: ['AE1/AE3', 'AE1AE3', 'AE1-AE3', 'Pan-CK', 'PanCK', 'Pan-cytokeratin', 'Pancytokeratin', 'Cytokeratin AE1/AE3'],
  ALK1: ['ALK', 'ALK-1', 'ALK1', 'ALK 5A4'],
  AFP: ['alpha-fetoprotein', 'alpha-1-fetoprotein'],
  bcl2: ['BCL-2', 'BCL2'],
  bcl6: ['BCL-6', 'BCL6'],
  Cal: ['Calcitonin'],
  Calre: ['Calretinin'],
  Calp: ['Calponin'],
  CAM: ['CAM 5.2', 'CAM5.2', 'CAM52'],
  'c-kit': ['CD117', 'c-KIT', 'cKIT', 'KIT'],
  CG: ['Chromogranin', 'Chromogranin A', 'CgA'],
  'Cyc D1': ['Cyclin D1', 'BCL1', 'BCL-1', 'CCND1'],
  Des: ['Desmin'],
  'E-cad': ['E-cadherin', 'ECAD', 'E cadherin'],
  ER: ['Estrogen receptor', 'Oestrogen receptor'],
  F8: ['Factor VIII', 'Factor 8', 'FVIII', 'vWF'],
  Gas: ['Gastrin'],
  Glu: ['Glucagon'],
  GCDFP: ['GCDFP-15', 'GCDFP15', 'BRST2', 'BRST-2'],
  Hepa: ['HepPar-1', 'HepPar1', 'Hep Par 1', 'Hepatocyte'],
  hCG: ['beta-hCG', 'bhCG'],
  Inh: ['Inhibin', 'Inhibin alpha', 'Inhibin-alpha'],
  Ins: ['Insulin'],
  kappa: ['Kappa', 'Kappa light chain'],
  K903: ['34betaE12', '34BE12', 'HMWCK', 'CK903', 'CK 903', 'K903'],
  lambda: ['Lambda', 'Lambda light chain'],
  Lys: ['Lysozyme', 'Muramidase'],
  Meso: ['HBME-1', 'HBME1', 'Mesothelial cell'],
  MIB1: ['Ki-67', 'Ki67', 'MIB-1', 'MIB1'],
  MPO: ['Myeloperoxidase'],
  Myoge: ['Myogenin', 'Myf4'],
  NF: ['Neurofilament', 'NFP'],
  PnC: ['Pneumocystis', 'PJP', 'PCP'],
  PR: ['Progesterone receptor'],
  Prol: ['Prolactin', 'PRL'],
  PTH: ['Parathyroid hormone'],
  'S-100': ['S100', 'S-100'],
  Ser: ['Serotonin'],
  Som: ['Somatostatin'],
  Syn: ['Synaptophysin'],
  Thy: ['Thyroglobulin', 'Tg'],
  TTF: ['TTF-1', 'TTF1'],
  Vim: ['Vimentin'],
  'Melan-A': ['Melan A', 'MART-1', 'MART1'],
  'PAX-5': ['PAX5', 'PAX-5'],
  'GLY-3': ['Glypican-3', 'Glypican 3', 'GPC3'],
  NPM: ['NPM1', 'Nucleophosmin'],
  WT1: ['WT-1', 'WT1'],
  'TCR-bf1': ['TCR-beta', 'TCR-betaF1', 'TCRBF1', 'Beta-F1', 'BF1', 'TCRBC'],
  'TCR-CgM1': ['TCR-gamma', 'TCRG', 'TCRGC', 'TCR-CgM1'],
  'h-CALD': ['Caldesmon', 'h-Caldesmon', 'hCaldesmon'],
  'PAX-8': ['PAX8', 'PAX-8'],
  IDH1: ['IDH1 R132H', 'IDH-1', 'IDH1'],
  GPA: ['Glycophorin A'],
  'c-Myc': ['c-MYC', 'MYC'],
  CD10: ['CALLA'],
  CD15: ['Leu M1'],
  CD30: ['BerH2'],
  CD45: ['LCA', 'Leucocyte common antigen', 'Leukocyte common antigen'],
  CD68: ['KP1'],
  CD99: ['O13', 'MIC2'],
  'CEA (m)': ['mCEA', 'CEA', 'CEA monoclonal', 'monoclonal CEA'],
  'CEA (p)': ['pCEA', 'CEA polyclonal', 'polyclonal CEA'],
  'CMV (e)': ['CMV early', 'Early CMV'],
  HER2: ['HER-2', 'HER2/neu', 'c-erbB-2', 'ERBB2'],
  'p57***': ['p57', 'p57KIP2'],
  CD45R0: ['CD45RO', 'UCHL1', 'UCHL-1'],
  'INI-1': ['INI1', 'INI-1', 'SMARCB1', 'BAF47'],
  Olig2: ['OLIG2', 'Olig-2'],
  'PD-L1': ['PDL1', 'PD-L1'],
  'MLH-1': ['MLH1', 'MLH-1'],
  'B-catenin': ['Beta-catenin', 'Beta catenin', 'CTNNB1'],
  'CK5/6': ['CK 5/6', 'CK5', 'CK56'],
  GS: ['Glutamine synthetase'],
  SOX11: ['SOX-11'],
  ARG1: ['Arginase-1', 'Arginase 1', 'Arginase'],
  'Pit-1': ['PIT1', 'Pit-1', 'POU1F1'],
  SOX10: ['SOX-10'],
  SSTR2A: ['SSTR2', 'SSTR2A'],
  'SF-1': ['SF1', 'SF-1', 'Steroidogenic factor 1'],
  CAIX: ['CA-IX', 'CA9', 'CA 9', 'Carbonic anhydrase IX'],
  AMACR: ['p504s', 'Racemase'],
  'OCT3/4': ['OCT4', 'OCT-4', 'OCT3/4', 'POU5F1'],
  'Pan-Trk': ['Pan-TRK', 'PanTRK'],
  'T-PIT': ['TPIT', 'T-PIT', 'TBX19'],
  SMARCA4: ['BRG1', 'SMARCA4'],
  'H3.3G34W': ['H3.3 G34W', 'H3F3A G34W', 'G34W'],
  CathepsinK: ['Cathepsin K', 'CathK'],
  'AR.': ['AR', 'Androgen receptor'],
  p120: ['p120 catenin', 'p120'],
  Rb: ['RB1', 'Rb', 'Retinoblastoma'],
  Bry: ['Brachyury'],
  Claudin18: ['Claudin 18', 'Claudin 18.2', 'Claudin18.2', 'CLDN18'],
  'BOB-1': ['BOB.1', 'BOB1', 'BOB-1'],
  'OCT-2': ['OCT2', 'OCT-2'],
  FH: ['Fumarate hydratase'],
  'HHV-8': ['HHV8', 'HHV-8', 'LANA-1', 'KSHV'],
  'BRAF V600E': ['BRAF V600E', 'BRAF VE1', 'VE1'],
  'TCR-D': ['TCR-delta', 'TCRD', 'TCR-D'],
  EBER: ['EBER', 'EBER ISH', 'EBER-ISH', 'EBV ISH'],
  'K-ISH': ['Kappa ISH', 'Kappa-ISH', 'K-ISH'],
  'L-ISH': ['Lambda ISH', 'Lambda-ISH', 'L-ISH']
};

const _NORM_INDEX = new Map();
for (const item of HOSPITAL_DIAGNOSTIC_STAINS) {
  _NORM_INDEX.set(normalizeStainKey(item.code), item);
  if (item.displayName) _NORM_INDEX.set(normalizeStainKey(item.displayName), item);
  for (const alias of STAIN_ALIASES[item.code] || []) {
    const key = normalizeStainKey(alias);
    if (key && !_NORM_INDEX.has(key)) _NORM_INDEX.set(key, item);
  }
}

/**
 * Look up an antibody or ISH probe in the hospital diagnostic inventory (exact, normalised, or synonym).
 * Also handles trailing qualifiers such as "Ki-67 (MIB1)" or "p57 IHC".
 * Returns the inventory entry or null if not available in-house.
 */
export function findHospitalStain(query) {
  const raw = String(query || '').trim();
  if (!raw) return null;

  const lookupOne = (s) => {
    const upper = s.trim().toUpperCase();
    const direct = HOSPITAL_IHC_BY_CODE[upper];
    if (direct && !direct.isControl) return direct;
    return _NORM_INDEX.get(normalizeStainKey(s)) || null;
  };

  const direct = lookupOne(raw);
  if (direct) return direct;

  // Strip trailing "IHC" / "stain" / "immunostain" qualifier.
  const strippedQualifier = raw.replace(/\s+(?:IHC|immunostain|stain|probe)$/i, '').trim();
  if (strippedQualifier !== raw) {
    const hit = lookupOne(strippedQualifier);
    if (hit) return hit;
  }

  // Try text before parenthetical (e.g. "Ki-67 (MIB1)" -> "Ki-67"), then inside parenthetical.
  const m = /^([^(]+?)\s*\(([^)]+)\)/.exec(raw);
  if (m) {
    const before = lookupOne(m[1]);
    if (before) return before;
    const inside = lookupOne(m[2]);
    if (inside) return inside;
  }

  return null;
}

/** Standard pathology names for all 187 diagnostic in-house stains (184 Immuno + 3 ISH). */
export const HOSPITAL_IMMUNO_NAMES = Object.freeze(
  HOSPITAL_DIAGNOSTIC_STAINS.filter((x) => x.reqType === 'Immuno').map((x) => x.displayName)
);

export const HOSPITAL_ISH_NAMES = Object.freeze(
  HOSPITAL_DIAGNOSTIC_STAINS.filter((x) => x.reqType === 'ISH').map((x) => x.displayName)
);

/** Compact prompt block listing available in-house stains using standard pathology names. */
export const HOSPITAL_IHC_PROMPT_LIST = [
  `Available in-house Immuno stains (${HOSPITAL_IMMUNO_NAMES.length}): ${HOSPITAL_IMMUNO_NAMES.join(', ')}`,
  `Available in-house ISH probes (${HOSPITAL_ISH_NAMES.length}): ${HOSPITAL_ISH_NAMES.join(', ')}`
].join('\n');
