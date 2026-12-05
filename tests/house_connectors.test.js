// House connectors (2026-09-24, user request; extended to "without" clauses): the printed diagnosis
// keeps "with" lower case between capitalised terms, "TUBULAR ADENOMA with LOW GRADE DYSPLASIA", so
// each capitalised term codes separately in SNOMED, never prints the qualifier phrases in capitals,
// and lower-cases capital "WITHOUT" together with its following negated words up to a clause boundary
// while preserving clinical acronyms (src/style.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createCase, generate } from '../src/engine.js';
import { SECTIONS, applyEdit, ruleChecks, safeEdit } from '../src/proofread.js';
import { houseConnectors } from '../src/style.js';
import { schemaSync } from './_schema.js';

test('houseConnectors: lower-case "with" and its article; qualifier phrases by position; AND untouched', () => {
  assert.equal(houseConnectors('DUODENUM, D2, biopsy - TUBULAR ADENOMA WITH LOW GRADE DYSPLASIA'), 'DUODENUM, D2, biopsy - TUBULAR ADENOMA with LOW GRADE DYSPLASIA');
  assert.equal(houseConnectors('LYMPH NODE, station 7, EBUS-TBNA - METASTATIC ADENOCARCINOMA, CONSISTENT WITH LUNG PRIMARY'), 'LYMPH NODE, station 7, EBUS-TBNA - METASTATIC ADENOCARCINOMA, consistent with LUNG PRIMARY', 'after a comma: lower case');
  assert.equal(houseConnectors('SKIN, excision - IN KEEPING WITH A DERMATOFIBROMA'), 'SKIN, excision - In keeping with a DERMATOFIBROMA', 'opening a clause: sentence case');
  assert.equal(houseConnectors('CONSISTENT WITH X\n- COMPATIBLE with Y'), 'Consistent with X\n- Compatible with Y');
  assert.equal(houseConnectors('LUNG, wedge excision x frozen section - ADENOCARCINOMA WITH A LEPIDIC PATTERN'), 'LUNG, wedge excision x frozen section - ADENOCARCINOMA with a LEPIDIC PATTERN');
  assert.equal(houseConnectors('MUCINOUS CYSTIC NEOPLASM WITH AN ASSOCIATED INVASIVE CARCINOMA'), 'MUCINOUS CYSTIC NEOPLASM with an ASSOCIATED INVASIVE CARCINOMA');
  assert.equal(houseConnectors('INVASIVE FUNGAL SINUSITIS WITH ANGIOINVASION'), 'INVASIVE FUNGAL SINUSITIS with ANGIOINVASION', '"AN" inside a word is not an article');
  assert.equal(houseConnectors('UTERUS WITH CERVIX AND ADNEXA'), 'UTERUS with CERVIX AND ADNEXA', 'AND stays as written');
  const sentence = 'Stomach, antrum, biopsy - Chronic gastritis with erosion, consistent with NSAID effect';
  assert.equal(houseConnectors(sentence), sentence, 'sentence-case lines are unchanged');
});

test('houseConnectors: lower-case "without" clauses up to a clause boundary, preserving clinical acronyms', () => {
  assert.equal(houseConnectors('ENDOMETRIAL HYPERPLASIA WITHOUT ATYPIA'), 'ENDOMETRIAL HYPERPLASIA without atypia');
  assert.equal(houseConnectors('UTERUS WITHOUT CERVIX, supracervical hysterectomy'), 'UTERUS without cervix, supracervical hysterectomy');
  assert.equal(houseConnectors('UTERUS WITHOUT CERVIX AND ADNEXA'), 'UTERUS without cervix AND ADNEXA', 'stops at AND');
  assert.equal(houseConnectors('UTERUS WITHOUT CERVIX AND BILATERAL ADNEXA, supracervical hysterectomy'), 'UTERUS without cervix AND BILATERAL ADNEXA, supracervical hysterectomy');
  assert.equal(houseConnectors('COLUMNAR (CARDIAC-TYPE) MUCOSA WITHOUT INTESTINAL METAPLASIA; no evidence of dysplasia or malignancy'), 'COLUMNAR (CARDIAC-TYPE) MUCOSA without intestinal metaplasia; no evidence of dysplasia or malignancy');
  assert.equal(houseConnectors('VILLOUS BLUNTING WITHOUT INTRAEPITHELIAL LYMPHOCYTOSIS; see comment'), 'VILLOUS BLUNTING without intraepithelial lymphocytosis; see comment');
  assert.equal(houseConnectors('IMPLANTATION-SITE TROPHOBLAST WITHOUT CHORIONIC VILLI'), 'IMPLANTATION-SITE TROPHOBLAST without chorionic villi');
  assert.equal(houseConnectors('HEPATOBLASTOMA, MIXED EPITHELIAL-MESENCHYMAL WITHOUT TERATOID FEATURES'), 'HEPATOBLASTOMA, MIXED EPITHELIAL-MESENCHYMAL without teratoid features');

  // Clause boundaries: punctuation, newline, AND, OR, WITH, with.
  assert.equal(houseConnectors('UTERUS WITHOUT CERVIX\nLEIOMYOMAS'), 'UTERUS without cervix\nLEIOMYOMAS', 'stops at newline');
  assert.equal(houseConnectors('UTERUS WITHOUT CERVIX - LEIOMYOMAS'), 'UTERUS without cervix - LEIOMYOMAS', 'stops at spaced dash');
  assert.equal(houseConnectors('CARCINOMA WITHOUT INVASION OR NECROSIS'), 'CARCINOMA without invasion OR NECROSIS', 'stops at OR');
  assert.equal(houseConnectors('UTERUS WITHOUT CERVIX WITH ADENOMYOSIS'), 'UTERUS without cervix with ADENOMYOSIS', 'stops at WITH');
  assert.equal(houseConnectors('UTERUS WITHOUT CERVIX with ADENOMYOSIS'), 'UTERUS without cervix with ADENOMYOSIS', 'stops at with');
  assert.equal(houseConnectors('ENDOMETRIAL HYPERPLASIA WITHOUT HIGH-GRADE ATYPIA'), 'ENDOMETRIAL HYPERPLASIA without high-grade atypia', 'hyphenated negated word');
  assert.equal(houseConnectors('ENDOMETRIAL HYPERPLASIA WITHOUT A DEFINITE CAPSULE'), 'ENDOMETRIAL HYPERPLASIA without a definite capsule', 'indefinite article A');
  assert.equal(houseConnectors('TUMOUR WITHOUT ANDROGEN EFFECT'), 'TUMOUR without androgen effect', 'AND inside a word is not a boundary');
  assert.equal(houseConnectors('TUMOUR WITHOUT ORBITAL INVASION'), 'TUMOUR without orbital invasion', 'OR inside a word is not a boundary');
  assert.equal(houseConnectors('ENDOMETRIUM WITHOUT WITHDRAWAL CHANGE'), 'ENDOMETRIUM without withdrawal change', 'WITH inside a word is not a boundary');

  // Preserve known uppercase clinical acronyms.
  for (const acr of ['DCIS', 'LCIS', 'LVI', 'PNI', 'CIN', 'VIN', 'AIN', 'HPV', 'MMR', 'HER2', 'ER', 'PR']) {
    assert.equal(houseConnectors(`CARCINOMA WITHOUT ${acr}`), `CARCINOMA without ${acr}`, acr);
  }
  assert.equal(houseConnectors('INVASIVE CARCINOMA WITHOUT DCIS COMPONENT'), 'INVASIVE CARCINOMA without DCIS component');
  assert.equal(houseConnectors('BREAST CARCINOMA WITHOUT HER2 AMPLIFICATION'), 'BREAST CARCINOMA without HER2 amplification');
  assert.equal(houseConnectors('CERVICAL MUCOSA WITHOUT HPV-RELATED CHANGE'), 'CERVICAL MUCOSA without HPV-related change');
  assert.equal(houseConnectors('MUCOSA WITHOUT H. pylori'), 'MUCOSA without H. pylori');

  // Sentence-case lines stay unchanged, and the transform is idempotent.
  const sentence = 'Endometrial hyperplasia without atypia';
  assert.equal(houseConnectors(sentence), sentence, 'sentence-case without line is unchanged');
  const once = houseConnectors('INVASIVE CARCINOMA WITHOUT DCIS COMPONENT');
  assert.equal(houseConnectors(once), once, 'idempotent');
});

test('every template and every option value: no capital "WITH", "WITHOUT", or capital qualifier phrase in the diagnosis', async () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../templates/manifest.json', import.meta.url), 'utf8'));
  const bad = /\bWITH\b|\bWITHOUT\b|\b(CONSISTENT|COMPATIBLE|IN KEEPING) with\b|\bwith AN?\b/;
  let runs = 0;
  for (const t of manifest.templates) {
    const schema = schemaSync(t.id);
    const gen = await import(`../generators/${schema.generator}.js`);
    const check = (patch, how) => {
      let out;
      try {
        const c = createCase(schema, 1);
        c.parts[0].values = { ...c.parts[0].values, ...patch };
        out = generate(schema, gen, c);
      } catch { return; } // a combination the form cannot produce
      runs++;
      assert.doesNotMatch(out.diagnosis, bad, `${t.id} ${how}: ${out.diagnosis}`);
    };
    check({}, 'defaults');
    for (const f of (schema.fields || []).flatMap((x) => (x.fields ? x.fields : [x]))) {
      for (const o of f.options || []) {
        const v = typeof o === 'string' ? o : o.value ?? o.label;
        check({ [f.id]: f.type === 'multiselect' || f.multi ? [v] : v }, `${f.id}=${v}`);
      }
    }
  }
  assert.ok(runs > 2000, `swept ${runs} diagnoses`);
});

test('a typed diagnosis edit prints as typed, and ruleChecks flags typed WITHOUT clauses', async () => {
  const schema = schemaSync('duodenal_biopsy');
  const gen = await import(`../generators/${schema.generator}.js`);
  const c = createCase(schema, 1);
  c.parts[0].values = { ...c.parts[0].values, neoplasia: 'Adenoma, low grade dysplasia' };
  assert.match(generate(schema, gen, c).diagnosis, /TUBULAR ADENOMA with LOW GRADE DYSPLASIA/);
  c.edits = { diagnosis: 'DUODENUM, D2, biopsy - TUBULAR ADENOMA WITH LOW GRADE DYSPLASIA' };
  assert.equal(generate(schema, gen, c).diagnosis, 'DUODENUM, D2, biopsy - TUBULAR ADENOMA WITH LOW GRADE DYSPLASIA');

  const dxSec = SECTIONS.find((s) => s.key === 'diagnosis');
  const typed = 'ENDOMETRIUM, aspirate - ENDOMETRIAL HYPERPLASIA WITHOUT ATYPIA';
  const items = ruleChecks([{ ...dxSec, text: typed }]);
  assert.deepEqual(items.map((i) => [i.kind, i.find, i.replace]), [['house style', 'WITHOUT ATYPIA', 'without atypia']]);
  assert.equal(applyEdit(typed, items[0]), 'ENDOMETRIUM, aspirate - ENDOMETRIAL HYPERPLASIA without atypia');
  assert.equal(safeEdit(items[0].find, items[0].replace).safe, true);
});
