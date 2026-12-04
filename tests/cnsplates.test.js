// Family reference plates - data integrity and geometry.
//
// The geometry tests are the same two the pathway chart carries, and for the same reason: a drawing
// that overlaps itself or spills outside its box is unreadable, and neither shows up in a unit test
// of the data alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import cnsPlates, {
  plateFor,
  plateSupported,
  plateSelection,
  plateChart,
  plateEntries,
  plateEntityFields,
  plateDiscriminatorStates,
  plateApplyEntity,
  PLATE_FAMILIES,
} from '../src/cnsplates.js';
import { proposedGrade } from '../generators/cns_layers.js';
import { loadAll } from '../src/registry.js';

const registry = await loadAll();

test('every plate family is a real dxFamily option', async () => {
  const f = registry.cns_tumour.schema.fields.find((x) => x.id === 'dxFamily');
  for (const fam of PLATE_FAMILIES) {
    assert.ok(f.options.includes(fam), `${fam} is an option on dxFamily`);
  }
});

test('a plate is offered only for a family that has one', () => {
  assert.equal(plateSupported({ dxFamily: 'Paediatric-type diffuse low-grade gliomas' }), true);
  assert.equal(plateSupported({ dxFamily: 'Adult-type diffuse gliomas' }), true);
  // A family that genuinely has no plate, so the negative case is still covered.
  assert.equal(plateSupported({ dxFamily: 'Germ cell tumours' }), false);
  assert.equal(plateSupported({}), false);
  assert.equal(plateSupported(undefined), false);
  assert.equal(plateFor('Nonsense'), null);
});

test('the paediatric low-grade plate carries all four WHO entities', () => {
  const p = plateFor('Paediatric-type diffuse low-grade gliomas');
  const names = p.rails.flatMap((r) => r.nodes.map((n) => n.label));
  assert.equal(names.length, 4);
  for (const want of ['Angiocentric glioma', 'Diffuse astrocytoma, MYB- or MYBL1-altered',
    'Polymorphous low-grade neuroepithelial tumour of the young',
    'Diffuse low-grade glioma, MAPK pathway-altered']) {
    assert.ok(names.includes(want), `plate carries ${want}`);
  }
  // Three are grade 1. The MAPK-altered diffuse glioma has no assigned CNS WHO grade, and an
  // earlier build of this plate wrongly gave it grade 1 by reading across from its neighbours.
  const grades = Object.fromEntries(p.rails.flatMap((r) => r.nodes).map((n) => [n.label, n.grade]));
  assert.equal(grades['Angiocentric glioma'], 'CNS WHO grade 1');
  assert.equal(grades['Diffuse astrocytoma, MYB- or MYBL1-altered'], 'CNS WHO grade 1');
  assert.equal(grades['Polymorphous low-grade neuroepithelial tumour of the young'], 'CNS WHO grade 1');
  assert.equal(grades['Diffuse low-grade glioma, MAPK pathway-altered'], 'No CNS WHO grade assigned');
});

test('the plate entity list matches the schema picklist', () => {
  for (const fam of PLATE_FAMILIES) {
    const plate = plateFor(fam);
    const f = registry.cns_tumour.schema.fields.find((x) => x.id === plate.entityField);
    const names = plate.rails.flatMap((r) => r.nodes.map((n) => n.label));
    const options = f.options.filter((o) => !/^Other entity/.test(o));
    for (const o of options) {
      assert.ok(names.some((n) => n === o), `${plate.entityField} option "${o}" appears on the plate`);
    }
    assert.equal(names.length, options.length, `no ${fam} entity is missing from the picklist`);
  }
});

test('the paediatric high-grade plate carries all four WHO entities and their grades', () => {
  const p = plateFor('Paediatric-type diffuse high-grade gliomas');
  const nodes = p.rails.flatMap((r) => r.nodes);
  assert.equal(nodes.length, 4);
  const grades = Object.fromEntries(nodes.map((n) => [n.label, n.grade]));
  // Three are grade 4 by definition. Infant-type hemispheric glioma is assigned no WHO grade at
  // all, which is the point of the plate saying so rather than inferring one from the histology.
  assert.equal(grades['Diffuse midline glioma, H3 K27-altered'], 'CNS WHO grade 4');
  assert.equal(grades['Diffuse hemispheric glioma, H3 G34-mutant'], 'CNS WHO grade 4');
  assert.equal(grades['Diffuse paediatric-type high-grade glioma, H3-wildtype and IDH-wildtype'], 'CNS WHO grade 4');
  assert.equal(grades['Infant-type hemispheric glioma'], 'No CNS WHO grade assigned');
});

/**
 * The embryonal family is where reading a grade across from a neighbour does the most damage. The
 * WHO CNS5 summary review says these tumours "are all grade 4"; the ICCR integrated diagnosis
 * dataset gives three of the six as "n/a", meaning no grade in the tumour definition. Building the
 * plate found FIXED_GRADE printing grade 4 on the BCOR tumour, and CRINET and the NEC/NOS bucket
 * demanding a grade neither carries. These assertions hold the per-entity reading in place.
 */
test('the embryonal plate grades three entities and leaves three ungraded', () => {
  const p = plateFor('Other CNS embryonal tumours');
  const nodes = p.rails.flatMap((r) => r.nodes);
  assert.equal(nodes.length, 6);
  const grades = Object.fromEntries(nodes.map((n) => [n.label, n.grade]));
  assert.equal(grades['Atypical teratoid/rhabdoid tumour'], 'CNS WHO grade 4');
  assert.equal(grades['Embryonal tumour with multilayered rosettes'], 'CNS WHO grade 4');
  assert.equal(grades['CNS neuroblastoma, FOXR2-activated'], 'CNS WHO grade 4');
  assert.equal(grades['Cribriform neuroepithelial tumour'], 'No CNS WHO grade assigned');
  assert.equal(grades['CNS tumour with BCOR internal tandem duplication'], 'No CNS WHO grade assigned');
  assert.equal(grades['CNS embryonal tumour'], 'No CNS WHO grade assigned');
});

/**
 * Medulloblastoma is the only family CNS5 classifies twice over, and the schema models that as two
 * separate `dxFamily` options with a field each. Two plates therefore cover it, each naming its own
 * entity field, and each gate tells the reader the other axis is still outstanding. A later edit that
 * merged them into one plate, or dropped the cross-reference, would misrepresent the integrated
 * diagnosis as a single choice - so both halves of the arrangement are asserted.
 */
test('the medulloblastoma pair is two plates over two fields, each pointing at the other', () => {
  const mol = plateFor('Medulloblastomas, molecularly defined');
  const hist = plateFor('Medulloblastomas, histologically defined');
  assert.equal(mol.entityField, 'dxMedMol');
  assert.equal(hist.entityField, 'dxMedHist');
  for (const p of [mol, hist]) {
    const gate = p.gate.nodes.map((n) => `${n.label} ${n.detail}`).join(' ');
    assert.match(gate, /integrated diagnosis/i);
    assert.match(gate, /other family selection on the form/i);
  }
});

/**
 * Every medulloblastoma is grade 4, whichever group and whichever type. In the ICCR dataset the grade
 * cell for WNT-activated and for non-WNT/non-SHH carries a dagger - "described in the section or
 * chapter but not in the definition" - which is NOT the "n/a" that sent three embryonal entities into
 * UNGRADED. The grade exists and prints. This asserts no plate node quietly acquires the ungraded
 * wording on the strength of that footnote.
 */
test('every medulloblastoma node carries grade 4', () => {
  for (const fam of ['Medulloblastomas, molecularly defined', 'Medulloblastomas, histologically defined']) {
    const nodes = plateFor(fam).rails.flatMap((r) => r.nodes);
    assert.equal(nodes.length, 4);
    for (const n of nodes) assert.equal(n.grade, 'CNS WHO grade 4', `${n.label} must be grade 4`);
  }
});

/**
 * The molecular fork is YAP1 so that WNT and both SHH entities sit on the expressed rail and the
 * non-WNT/non-SHH entity sits alone on the other. That shape is the teaching point: the three-marker
 * panel resolves three groups and cannot separate group 3 from group 4, so the lone rail is where
 * immunohistochemistry stops. A fork that split SHH-wildtype from SHH-mutant would imply a stain
 * makes that call, when only sequencing does.
 */
test('the molecular plate forks on YAP1 and keeps both SHH entities together', () => {
  const p = plateFor('Medulloblastomas, molecularly defined');
  assert.match(p.fork.label, /YAP1/);
  const pos = p.rails.find((r) => r.key === 'yap1pos');
  assert.deepEqual(pos.nodes.map((n) => n.label), [
    'Medulloblastoma, WNT-activated',
    'Medulloblastoma, SHH-activated and TP53-wildtype',
    'Medulloblastoma, SHH-activated and TP53-mutant']);
  const neg = p.rails.find((r) => r.key === 'yap1neg');
  assert.deepEqual(neg.nodes.map((n) => n.label), ['Medulloblastoma, non-WNT/non-SHH']);
});

/**
 * Two facts the plate exists to carry. GAB1 and YAP1 both fade in the nodular regions of
 * desmoplastic/nodular tumours and MBEN, which is the histology most likely to be SHH - so the two
 * stains that call SHH fail together and fail where they are most needed. And a TP53 mutation defines
 * an entity only within SHH, where 56 per cent are germline; the same mutation in a WNT tumour
 * carries neither implication. Both are exactly the read-across error the earlier plates caught, so
 * they are pinned here rather than left in prose.
 */
test('the medulloblastoma plates carry the surrogate and TP53 cautions', () => {
  const mol = plateFor('Medulloblastomas, molecularly defined');
  const disc = Object.fromEntries(mol.discriminators);
  assert.match(disc['GAB1'], /nodular/i);
  assert.match(disc['YAP1'], /nodular/i);
  assert.match(disc['p53'], /not a substitute for sequencing/i);
  const shhmut = mol.rails.flatMap((r) => r.nodes)
    .find((n) => n.label === 'Medulloblastoma, SHH-activated and TP53-mutant');
  assert.match(shhmut.note, /germline/i);
  const wnt = mol.rails.flatMap((r) => r.nodes).find((n) => n.label === 'Medulloblastoma, WNT-activated');
  assert.match(wnt.note, /neither the prognostic weight nor the germline risk/i);
  const hist = plateFor('Medulloblastomas, histologically defined');
  assert.match(hist.fork.label, /reticulin/i);
  assert.match(Object.fromEntries(hist.discriminators)['Reticulin'], /perinodular/i);
});

/**
 * The fork is SMARCB1 status specifically so that ATRT and cribriform neuroepithelial tumour land on
 * the same rail: both lose SMARCB1, CRINET clusters inside the ATRT-TYR methylation subgroup, and
 * the separation is the absent rhabdoid cells rather than any of that. Splitting them across the
 * fork would teach the wrong thing, so the pairing is asserted rather than left to a later edit.
 */
test('the embryonal plate forks on SMARCB1 and pairs ATRT with CRINET', () => {
  const p = plateFor('Other CNS embryonal tumours');
  assert.match(p.fork.label, /SMARCB1/);
  const lost = p.rails.find((r) => r.key === 'smarcb1lost');
  assert.deepEqual(lost.nodes.map((n) => n.label), [
    'Atypical teratoid/rhabdoid tumour',
    'Cribriform neuroepithelial tumour']);
});

/**
 * The plate states a grade and the generator proposes one. They are written in different files from
 * different sources, so they can drift: the H3-wildtype entity was absent from FIXED_GRADE and the
 * form raised "CNS WHO grade is required" against an entity WHO grades 4. This ties them together.
 */
test('a plate grade agrees with the grade the generator proposes', () => {
  for (const fam of PLATE_FAMILIES) {
    const plate = plateFor(fam);
    for (const n of plate.rails.flatMap((r) => r.nodes)) {
      const v = { dxFamily: fam, [plate.entityField]: n.label };
      const proposed = proposedGrade(v, n.label);
      const m = /^CNS WHO grade (\d)$/.exec(n.grade);
      const span = (n.grade.match(/\d/g) || []).map(Number);
      if (m) {
        assert.equal(proposed, Number(m[1]), `${n.label}: plate says ${n.grade}, generator says ${proposed}`);
      } else if (span.length > 1) {
        // Adult-type diffuse glioma brought the first entities whose grade is read off the
        // findings rather than fixed by the entity, so a node may state a span. The two ends are
        // what can drift: the generator must open at the bottom of the declared span with nothing
        // recorded, and reach the top of it on a grade-defining feature.
        assert.equal(proposed, Math.min(...span),
          `${n.label}: plate opens at ${Math.min(...span)}, generator proposes ${proposed}`);
        const top = proposedGrade({ ...v, features: ['Microvascular proliferation'] }, n.label);
        assert.equal(top, Math.max(...span),
          `${n.label}: plate tops out at ${Math.max(...span)}, generator reaches ${top}`);
      } else {
        assert.equal(proposed, null, `${n.label} carries no WHO grade, so the generator must propose none`);
      }
    }
  }
});

/**
 * Adult-type diffuse glioma is the first family whose entities do not carry a grade in the name, so
 * the grade strings are asserted verbatim. Getting these wrong is not cosmetic: CNS5 retired
 * "anaplastic astrocytoma" and "secondary glioblastoma" precisely so that a grade 3 or grade 4
 * IDH-mutant tumour is reported as astrocytoma, IDH-mutant at that grade, and a plate that printed a
 * single fixed grade here would reintroduce the thing the classification removed.
 */
test('the adult plate carries three entities, two of them with a grade span', () => {
  const p = plateFor('Adult-type diffuse gliomas');
  const nodes = p.rails.flatMap((r) => r.nodes);
  assert.equal(nodes.length, 3);
  const grades = Object.fromEntries(nodes.map((n) => [n.label, n.grade]));
  assert.equal(grades['Astrocytoma, IDH-mutant'], 'CNS WHO grade 2, 3 or 4');
  assert.equal(grades['Oligodendroglioma, IDH-mutant and 1p/19q-codeleted'], 'CNS WHO grade 2 or 3');
  assert.equal(grades['Glioblastoma, IDH-wildtype'], 'CNS WHO grade 4');
});

/**
 * The fork is IDH rather than 1p/19q so that both IDH-mutant entities sit on one rail and are
 * separated inside it. Forking on 1p/19q would draw astrocytoma and oligodendroglioma as sibling
 * branches of equal standing, when the actual algorithm settles IDH first and only then asks about
 * codeletion - and would leave no rail for the wildtype entity that the same first question decides.
 */
test('the adult plate forks on IDH and keeps both IDH-mutant entities together', () => {
  const p = plateFor('Adult-type diffuse gliomas');
  assert.match(p.fork.label, /IDH/);
  const mut = p.rails.find((r) => r.key === 'idhmut');
  assert.deepEqual(mut.nodes.map((n) => n.label), [
    'Astrocytoma, IDH-mutant',
    'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted']);
  const wt = p.rails.find((r) => r.key === 'idhwt');
  assert.deepEqual(wt.nodes.map((n) => n.label), ['Glioblastoma, IDH-wildtype']);
});

/**
 * The read-across error this family invites. CDKN2A/B homozygous deletion makes an IDH-mutant
 * ASTROCYTOMA grade 4 irrespective of the histology, and cIMPACT-NOW update 12 declines to give it
 * the same force in oligodendroglioma: it is not an independent grade 3 criterion there and does not
 * reach grade 4, because outcomes "do not justify a CNS WHO grade 4 designation". One fact, opposite
 * consequences in two entities on the same rail, so both the panel text and the generator are pinned.
 */
test('CDKN2A/B is grade 4 in astrocytoma and not in oligodendroglioma', () => {
  const p = plateFor('Adult-type diffuse gliomas');
  const nodes = Object.fromEntries(p.rails.flatMap((r) => r.nodes).map((n) => [n.label, n]));
  assert.match(nodes['Astrocytoma, IDH-mutant'].note, /grade 4 whatever the histology/i);
  assert.match(nodes['Oligodendroglioma, IDH-mutant and 1p/19q-codeleted'].note,
    /not an independent grade 3 criterion and does not make the tumour grade 4/i);
  assert.match(Object.fromEntries(p.discriminators)['CDKN2A/B'], /not a grade 4 criterion/i);

  const del = { cdkn2a: 'Homozygous deletion detected' };
  const astro = 'Astrocytoma, IDH-mutant';
  const oligo = 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted';
  const fam = 'Adult-type diffuse gliomas';
  assert.equal(proposedGrade({ dxFamily: fam, dxAdult: astro, ...del }, astro), 4);
  assert.equal(proposedGrade({ dxFamily: fam, dxAdult: oligo, ...del }, oligo), 2);
  // Update 12's pragmatic mitotic cut-off for oligodendroglioma is six, not the astrocytoma three.
  assert.equal(proposedGrade({ dxFamily: fam, dxAdult: oligo, mitoses: '5' }, oligo), 2);
  assert.equal(proposedGrade({ dxFamily: fam, dxAdult: oligo, mitoses: '6' }, oligo), 3);
  assert.equal(proposedGrade({ dxFamily: fam, dxAdult: astro, mitoses: '3' }, astro), 3);
});

/**
 * A negative IDH1 R132H stain does not put the case on the wildtype rail: the antibody sees only the
 * canonical mutation, so non-canonical IDH1 and every IDH2 mutation are invisible to it. The plate
 * forks on IDH status, which makes this the one caution it cannot omit.
 */
test('the adult plate warns that R132H immunohistochemistry is not IDH status', () => {
  const disc = Object.fromEntries(plateFor('Adult-type diffuse gliomas').discriminators);
  assert.match(disc['IDH1 R132H'], /canonical/i);
  assert.match(disc['IDH1 R132H'], /IDH2/);
  assert.match(disc['ATRX'], /retained/i);
  assert.match(disc['1p/19q'], /whole-arm|partial/i);
});

test('every node and figure carries a source with a real URL', () => {
  for (const fam of PLATE_FAMILIES) {
    const p = plateFor(fam);
    for (const n of [...p.gate.nodes, ...p.rails.flatMap((r) => r.nodes)]) {
      assert.ok(n.source && /^https:\/\//.test(n.source.url), `${n.label} has a source URL`);
    }
    for (const fig of p.figures) {
      assert.match(fig.url, /^https:\/\//, `figure "${fig.label}" links out`);
      assert.ok(fig.cite && fig.cite.length > 4, `figure "${fig.label}" is credited`);
    }
    assert.ok(p.sources.length >= 2, 'the plate foot cites more than one source');
  }
});

// No figure is reproduced, so nothing in this module may point at an image file. This is the test
// that fails if someone later drops a downloaded journal figure into assets/.
test('a plate links to figures and never embeds one', () => {
  for (const fam of PLATE_FAMILIES) {
    const p = plateFor(fam);
    const json = JSON.stringify(p);
    assert.ok(!/\.(png|jpe?g|gif|webp|svg|tiff?)\b/i.test(json), `${fam} embeds no image file`);
    for (const fig of p.figures) {
      assert.ok(!/\/bin\/|\.pdf$/i.test(fig.url), `figure "${fig.label}" links to a page, not a binary`);
    }
  }
});

test('the plate geometry stays inside its box and nothing overlaps', () => {
  for (const fam of PLATE_FAMILIES) {
    const chart = plateChart(plateFor(fam));
    const boxes = [
      ...chart.gate.nodes,
      chart.fork,
      ...chart.rails,
      ...chart.rails.flatMap((r) => r.nodes),
    ];
    for (const b of boxes) {
      assert.ok(b.x >= 0 && b.y >= 0, 'no box starts off the canvas');
      assert.ok(b.x + b.w <= chart.width, `a box stays inside ${chart.width}px`);
      assert.ok(b.y + b.h <= chart.height, `a box stays inside ${chart.height}px`);
      assert.ok(b.w > 60 && b.h > 20, 'no box is degenerate');
    }
    // Siblings must not collide. Rails may contain their own nodes, so compare peers only.
    const peers = [chart.gate.nodes, chart.rails, ...chart.rails.map((r) => r.nodes)];
    for (const group of peers) {
      for (let i = 0; i < group.length; i += 1) {
        for (let j = i + 1; j < group.length; j += 1) {
          const a = group[i];
          const b = group[j];
          const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
          assert.ok(apart, `${a.key || a.label} overlaps ${b.key || b.label}`);
        }
      }
    }
  }
});

test('plateChart tolerates no plate, and entries read in order', () => {
  assert.equal(plateChart(null), null);
  assert.deepEqual(plateEntries(null), []);
  const chart = plateChart(plateFor('Paediatric-type diffuse low-grade gliomas'));
  const keys = plateEntries(chart).map((e) => e.key);
  assert.deepEqual(keys, ['g1', 'g2', 'g3', 'g4', 'ang', 'mybast', 'plnty', 'mapkdlg']);
  assert.equal(new Set(keys).size, keys.length, 'keys are unique');
});

test('the plate prints nothing - it is panel-only', () => {
  const { schema, generator } = registry.cns_tumour;
  const v = { ...schema.example.parts[0].values, dxFamily: 'Paediatric-type diffuse low-grade gliomas' };
  const out = generator.generate ? generator.generate(v) : null;
  const text = typeof out === 'string' ? out : JSON.stringify(out || '');
  for (const banned of [/polymorphous/i, /MYBL1/, /angiocentric/i, /CD34 diffuse/i]) {
    assert.ok(!banned.test(text), `${banned} is panel text and must not print`);
  }
});

/**
 * Every entity picklist in the CNS schema carries a default, so a value in dxPaedHigh is present on
 * a paediatric-LOW case that nobody touched. A plate that tried the entity fields in turn would
 * mark an entity from the wrong family, which is how the first build of this panel wrongly claimed
 * an entity was "recorded on this case".
 */
test('plate selection reads only its own family field', () => {
  const values = {
    dxFamily: 'Paediatric-type diffuse low-grade gliomas',
    dxPaedLow: 'Angiocentric glioma',
    dxPaedHigh: 'Diffuse midline glioma, H3 K27-altered',
    dxGlioneuronal: 'Ganglioglioma',
  };
  assert.equal(plateSelection(values), 'Angiocentric glioma');

  // Same defaults, no entity chosen in this family: nothing is marked rather than another
  // family's default being borrowed.
  assert.equal(plateSelection({ ...values, dxPaedLow: '' }), '');
});

test('plate selection is empty off-family and on no case', () => {
  assert.equal(plateSelection({ dxFamily: 'Germ cell tumours', dxPaedLow: 'Angiocentric glioma' }), '');
  assert.equal(plateSelection({}), '');
  assert.equal(plateSelection(null), '');
});

test('every plate names an entity field that exists in the schema', () => {
  const { schema } = registry.cns_tumour;
  const ids = new Set(schema.fields.map((f) => f.id));
  for (const family of PLATE_FAMILIES) {
    const plate = plateFor(family);
    assert.ok(plate.entityField, `${family} names no entity field`);
    assert.ok(ids.has(plate.entityField), `${plate.entityField} is not a field in cns_tumour`);
    const field = schema.fields.find((f) => f.id === plate.entityField);
    assert.equal(field.showIf?.is, family, `${plate.entityField} is not the picklist shown for ${family}`);
  }
});

// ---------- Phase 4 interactive helpers ----------

test('plateEntityFields returns entityField first, grade, and family-appropriate schema fields for all 6 plates', () => {
  const { schema } = registry.cns_tumour;
  const expectedByFamily = {
    'Paediatric-type diffuse low-grade gliomas': ['dxPaedLow', 'brafFusion', 'braf', 'mapkOther', 'methylation', 'methFamily', 'methClass', 'ihc', 'grade'],
    'Paediatric-type diffuse high-grade gliomas': ['dxPaedHigh', 'site', 'h3k27me3', 'h3g34w', 'h3seq', 'ezhip', 'methylation', 'methFamily', 'methClass', 'mmr', 'grade'],
    'Medulloblastomas, molecularly defined': ['dxMedMol', 'ihc', 'ihcOther', 'p53', 'mycn', 'methylation', 'methFamily', 'methClass', 'grade'],
    'Medulloblastomas, histologically defined': ['dxMedHist', 'ihc', 'ihcOther', 'p53', 'mycn', 'methylation', 'methFamily', 'methClass', 'grade'],
    'Other CNS embryonal tumours': ['dxEmbryonal', 'ihc', 'ihcOther', 'methylation', 'methFamily', 'methClass', 'grade'],
    'Adult-type diffuse gliomas': ['dxAdult', 'idh1R132H', 'idhSeq', 'atrx', 'p53', 'codel', 'cdkn2a', 'tert', 'egfr', 'chr710', 'grade'],
  };

  for (const fam of PLATE_FAMILIES) {
    const plate = plateFor(fam);
    const firstEntity = plate.rails[0].nodes[0].label;
    const fields = plateEntityFields(plate, firstEntity, schema);
    const ids = fields.map((f) => f.id);

    assert.equal(ids[0], plate.entityField, `${fam} starts with ${plate.entityField}`);
    assert.equal(new Set(ids).size, ids.length, `${fam} fields are deduplicated`);
    for (const f of fields) {
      assert.ok(schema.fields.includes(f), `${fam}: returned object ${f.id} comes from schema.fields`);
    }
    for (const want of expectedByFamily[fam]) {
      assert.ok(ids.includes(want), `${fam} includes ${want}`);
    }
  }

  // Entity-specific additions on Paed HGG surface ATRX/p53 for G34-mutant and mapkOther for infant-type.
  const paedHigh = plateFor('Paediatric-type diffuse high-grade gliomas');
  const g34Ids = plateEntityFields(paedHigh, 'Diffuse hemispheric glioma, H3 G34-mutant', schema).map((f) => f.id);
  assert.ok(g34Ids.includes('atrx') && g34Ids.includes('p53'), 'G34-mutant includes ATRX and p53');
  const infantIds = plateEntityFields(paedHigh, 'Infant-type hemispheric glioma', schema).map((f) => f.id);
  assert.ok(infantIds.includes('mapkOther'), 'Infant-type hemispheric glioma includes mapkOther');
});

test('plateEntityFields degrades safely on cns_biopsy and empty/null inputs', () => {
  const biopsy = registry.cns_biopsy.schema;
  for (const fam of PLATE_FAMILIES) {
    const plate = plateFor(fam);
    const fields = plateEntityFields(plate, plate.rails[0].nodes[0].label, biopsy);
    const ids = fields.map((f) => f.id);
    assert.ok(!ids.includes(plate.entityField), `${fam} omits absent dx* field on cns_biopsy`);
    assert.ok(ids.includes('grade'), `${fam} retains shared grade field on cns_biopsy`);
    assert.equal(new Set(ids).size, ids.length, `${fam} biopsy fields are deduplicated`);
    for (const f of fields) {
      assert.ok(biopsy.fields.includes(f), `${fam}: ${f.id} is a real cns_biopsy field`);
    }
  }

  const plate = plateFor('Paediatric-type diffuse low-grade gliomas');
  assert.deepEqual(plateEntityFields(null, 'Angiocentric glioma', registry.cns_tumour.schema), []);
  assert.deepEqual(plateEntityFields(plate, 'Angiocentric glioma', null), []);
  assert.deepEqual(plateEntityFields(plate, 'Angiocentric glioma', { fields: [] }), []);
});

test('plateDiscriminatorStates stays pending on empty, default, Not performed, Cannot be determined, and pending values', () => {
  const unrecorded = {
    idh1R132H: 'Not performed',
    idhSeq: 'Cannot be determined',
    atrx: 'Not performed',
    p53: 'Not performed',
    codel: 'Not performed',
    cdkn2a: 'Cannot be determined',
    tert: 'Not performed',
    egfr: 'Not performed',
    chr710: 'Not performed',
    braf: 'Not performed',
    brafFusion: 'Cannot be determined',
    mapkOther: '',
    h3k27me3: 'Not performed',
    h3g34w: 'Cannot be determined',
    h3seq: 'Not performed',
    ezhip: 'Not performed',
    mycn: 'Not performed',
    methylation: 'Sent, result pending',
    methClass: 'stale class ignored while pending',
    ihc: [],
    ihcOther: 'LIN28A pending; BRG1 not performed; BCOR cannot be determined',
    molOthers: 'C19MC not tested',
  };

  for (const fam of PLATE_FAMILIES) {
    const plate = plateFor(fam);
    for (const v of [{}, null, unrecorded]) {
      const states = plateDiscriminatorStates(plate, v);
      assert.equal(states.length, plate.discriminators.length);
      for (const s of states) {
        assert.equal(s.state, 'pending', `${fam} / ${s.label} must stay pending`);
        assert.equal(s.value, '', `${fam} / ${s.label} value must be empty when pending`);
        assert.ok(s.label && s.why, 'label and why are preserved');
      }
    }
  }

  // OLIG2 alone must not mark the co-expression discriminator on the embryonal plate as recorded.
  const embStates = plateDiscriminatorStates(plateFor('Other CNS embryonal tumours'), { ihc: ['OLIG2 positive'] });
  const coexp = embStates.find((s) => s.label === 'OLIG2 with synaptophysin');
  assert.equal(coexp.state, 'pending');
  assert.equal(coexp.value, '');

  assert.deepEqual(plateDiscriminatorStates(null, {}), []);
});

test('plateDiscriminatorStates flips Paed LGG discriminators for BRAF/MAPK, methylation, MYB, and IHC', () => {
  const plate = plateFor('Paediatric-type diffuse low-grade gliomas');
  const states = Object.fromEntries(plateDiscriminatorStates(plate, {
    braf: 'Detected',
    methylation: 'Reported',
    methClass: 'PLNTY',
    ihc: ['CD34 positive', 'OLIG2 positive'],
    features: ['Microcalcification'],
  }).map((s) => [s.label, s]));

  assert.equal(states['BRAF / MAPK'].state, 'recorded');
  assert.match(states['BRAF / MAPK'].value, /BRAF V600E.*Detected/i);
  assert.equal(states['Methylation profiling'].state, 'recorded');
  assert.equal(states['Methylation profiling'].value, 'PLNTY');
  assert.equal(states['CD34'].state, 'recorded');
  assert.equal(states['CD34'].value, 'CD34 positive');
  assert.equal(states['OLIG2'].state, 'recorded');
  assert.equal(states['Calcification'].state, 'recorded');
  assert.equal(states['EMA'].state, 'pending');
  assert.equal(states['MYB / MYBL1'].state, 'pending');

  const fusionStates = Object.fromEntries(plateDiscriminatorStates(plate, {
    brafFusion: 'KIAA1549::BRAF fusion detected',
    molOthers: 'MYB::QKI fusion detected',
  }).map((s) => [s.label, s]));
  assert.equal(fusionStates['BRAF / MAPK'].state, 'recorded');
  assert.match(fusionStates['BRAF / MAPK'].value, /KIAA1549::BRAF/);
  assert.equal(fusionStates['MYB / MYBL1'].state, 'recorded');
  assert.match(fusionStates['MYB / MYBL1'].value, /MYB::QKI/);
});

test('plateDiscriminatorStates flips Paed HGG discriminators for H3 K27me3, H3 G34W, H3 seq, EZHIP, and fusion panel', () => {
  const plate = plateFor('Paediatric-type diffuse high-grade gliomas');
  const states = Object.fromEntries(plateDiscriminatorStates(plate, {
    h3k27me3: 'Loss of nuclear expression',
    h3g34w: 'Negative',
    ihc: ['OLIG2 negative'],
    atrx: 'Loss of nuclear expression',
    p53: 'Abnormal (mutated pattern)',
    mapkOther: 'NTRK2 fusion detected',
    methylation: 'Reported',
    methFamily: 'Diffuse paediatric-type high-grade glioma',
  }).map((s) => [s.label, s]));

  assert.equal(states['H3 K27me3'].state, 'recorded');
  assert.equal(states['H3 K27me3'].value, 'Loss of nuclear expression');
  assert.equal(states['H3 G34'].state, 'recorded');
  assert.match(states['H3 G34'].value, /H3 G34W.*Negative/);
  assert.equal(states['OLIG2'].state, 'recorded');
  assert.equal(states['OLIG2'].value, 'OLIG2 negative');
  assert.equal(states['ATRX and p53'].state, 'recorded');
  assert.match(states['ATRX and p53'].value, /ATRX.*p53/i);
  assert.equal(states['Fusion panel'].state, 'recorded');
  assert.match(states['Fusion panel'].value, /NTRK2 fusion/);
  assert.equal(states['Methylation profiling'].state, 'recorded');
  assert.match(states['Methylation profiling'].value, /paediatric-type high-grade glioma/i);

  // H3 G34R/V sequencing records H3 G34 without falsely marking H3 K27me3.
  const g34Only = Object.fromEntries(plateDiscriminatorStates(plate, {
    h3seq: 'H3 G34R/V detected',
  }).map((s) => [s.label, s]));
  assert.equal(g34Only['H3 G34'].state, 'recorded');
  assert.equal(g34Only['H3 G34'].value, 'H3 G34R/V detected');
  assert.equal(g34Only['H3 K27me3'].state, 'pending');

  // EZHIP overexpression flags the K27-altered pathway; negative EZHIP does not claim K27me3 status.
  const ezPos = Object.fromEntries(plateDiscriminatorStates(plate, {
    ezhip: 'Overexpressed (strong diffuse nuclear staining)',
  }).map((s) => [s.label, s]));
  assert.equal(ezPos['H3 K27me3'].state, 'recorded');
  assert.match(ezPos['H3 K27me3'].value, /EZHIP/i);
  const ezNeg = Object.fromEntries(plateDiscriminatorStates(plate, { ezhip: 'Negative' }).map((s) => [s.label, s]));
  assert.equal(ezNeg['H3 K27me3'].state, 'pending');
});

test('plateDiscriminatorStates flips Embryonal discriminators for INI1 and LIN28A in ihcOther and ihc', () => {
  const plate = plateFor('Other CNS embryonal tumours');
  const fromText = Object.fromEntries(plateDiscriminatorStates(plate, {
    ihcOther: 'INI1 lost; LIN28A strongly positive; BRG1 retained; BCOR strong diffuse nuclear',
  }).map((s) => [s.label, s]));

  assert.equal(fromText['SMARCB1 / INI1'].state, 'recorded');
  assert.equal(fromText['SMARCB1 / INI1'].value, 'INI1 lost');
  assert.equal(fromText['LIN28A'].state, 'recorded');
  assert.equal(fromText['LIN28A'].value, 'LIN28A strongly positive');
  assert.equal(fromText['SMARCA4 / BRG1'].state, 'recorded');
  assert.equal(fromText['SMARCA4 / BRG1'].value, 'BRG1 retained');
  assert.equal(fromText['BCOR'].state, 'recorded');
  assert.equal(fromText['BCOR'].value, 'BCOR strong diffuse nuclear');
  assert.equal(fromText['OLIG2 with synaptophysin'].state, 'pending');
  assert.equal(fromText['Methylation profiling'].state, 'pending');

  const fromArr = Object.fromEntries(plateDiscriminatorStates(plate, {
    ihc: ['INI1 retained', 'OLIG2 positive', 'Synaptophysin positive'],
    methylation: 'Reported',
    methClass: 'CNS neuroblastoma, FOXR2-activated',
  }).map((s) => [s.label, s]));
  assert.equal(fromArr['SMARCB1 / INI1'].state, 'recorded');
  assert.equal(fromArr['SMARCB1 / INI1'].value, 'INI1 retained');
  assert.equal(fromArr['OLIG2 with synaptophysin'].state, 'recorded');
  assert.match(fromArr['OLIG2 with synaptophysin'].value, /OLIG2 positive.*Synaptophysin positive/);
  assert.equal(fromArr['Methylation profiling'].state, 'recorded');
  assert.match(fromArr['Methylation profiling'].value, /FOXR2/);
});

test('plateDiscriminatorStates flips Medulloblastoma discriminators for p53, MYCN, methylation, surrogates, and reticulin', () => {
  const mol = plateFor('Medulloblastomas, molecularly defined');
  const states = Object.fromEntries(plateDiscriminatorStates(mol, {
    p53: 'Abnormal (mutated pattern)',
    mycn: 'Amplified',
    methylation: 'Reported',
    methClass: 'Medulloblastoma, SHH-activated',
    ihcOther: 'beta-catenin cytoplasmic only; YAP1 positive; GAB1 diffuse cytoplasmic',
  }).map((s) => [s.label, s]));

  assert.equal(states['p53'].state, 'recorded');
  assert.equal(states['p53'].value, 'Abnormal (mutated pattern)');
  assert.equal(states['MYC / MYCN'].state, 'recorded');
  assert.equal(states['MYC / MYCN'].value, 'MYCN: Amplified');
  assert.equal(states['Methylation profiling'].state, 'recorded');
  assert.equal(states['Methylation profiling'].value, 'Medulloblastoma, SHH-activated');
  assert.equal(states['β-catenin'].state, 'recorded');
  assert.match(states['β-catenin'].value, /beta-catenin/i);
  assert.equal(states['YAP1'].state, 'recorded');
  assert.equal(states['YAP1'].value, 'YAP1 positive');
  assert.equal(states['GAB1'].state, 'recorded');
  assert.equal(states['GAB1'].value, 'GAB1 diffuse cytoplasmic');
  assert.equal(states['Filamin A'].state, 'pending');

  // Ependymal YAP1 fusion must not masquerade as medulloblastoma YAP1 IHC.
  const ependymalLeak = Object.fromEntries(plateDiscriminatorStates(mol, {
    yap1: 'YAP1::MAMLD1 fusion detected',
  }).map((s) => [s.label, s]));
  assert.equal(ependymalLeak['YAP1'].state, 'pending');

  const hist = plateFor('Medulloblastomas, histologically defined');
  const histStates = Object.fromEntries(plateDiscriminatorStates(hist, {
    ihcOther: 'Reticulin highlights perinodular desmoplasia',
  }).map((s) => [s.label, s]));
  assert.equal(histStates['Reticulin'].state, 'recorded');
  assert.match(histStates['Reticulin'].value, /Reticulin/i);
  assert.equal(histStates['Extent of nodularity'].state, 'pending');
});

test('plateDiscriminatorStates flips Adult diffuse glioma discriminators and matches molOther text', () => {
  const adult = plateFor('Adult-type diffuse gliomas');
  const states = Object.fromEntries(plateDiscriminatorStates(adult, {
    idh1R132H: 'Negative',
    idhSeq: 'Mutation detected (specify)',
    idhSeqDetail: 'IDH1 p.R132C',
    atrx: 'Loss of nuclear expression',
    p53: 'Abnormal, overexpression in over 90% of nuclei',
    codel: 'No deletion detected',
    cdkn2a: 'Homozygous deletion detected',
    tert: 'Mutation detected (specify)',
    tertDetail: 'C228T',
    egfr: 'Amplified',
    chr710: 'Combined gain of chromosome 7 and loss of chromosome 10',
  }).map((s) => [s.label, s]));

  for (const k of ['IDH1 R132H', 'ATRX', 'p53', '1p/19q', 'CDKN2A/B', 'TERT, EGFR, +7/-10']) {
    assert.equal(states[k].state, 'recorded', `${k} is recorded`);
    assert.ok(states[k].value.length > 0, `${k} carries a readable snippet`);
  }
  assert.match(states['IDH1 R132H'].value, /R132H: Negative; Seq: IDH1 p\.R132C/);
  assert.match(states['TERT, EGFR, +7/-10'].value, /TERT: C228T; EGFR: Amplified/);

  // Singular molOther text and custom biomarker discriminator labels (EZHIP, C19MC, FOXR2, FGFR, NTRK).
  const customPlate = {
    discriminators: [
      ['EZHIP', 'EZHIP overexpression'],
      ['C19MC', '19q13.42 amplification'],
      ['FOXR2', 'FOXR2 activation'],
      ['FGFR', 'FGFR1/2/3 alteration'],
      ['NTRK', 'NTRK1/2/3 fusion'],
    ],
  };
  const custom = Object.fromEntries(plateDiscriminatorStates(customPlate, {
    ezhip: 'Overexpressed (strong diffuse nuclear staining)',
    molOther: 'C19MC amplified; FOXR2 rearrangement detected',
    mapkOther: 'FGFR2::CTNNA3 fusion; NTRK1 fusion',
  }).map((s) => [s.label, s]));
  for (const k of ['EZHIP', 'C19MC', 'FOXR2', 'FGFR', 'NTRK']) {
    assert.equal(custom[k].state, 'recorded', `${k} matches recorded value`);
    assert.ok(custom[k].value.length > 0);
  }
});

test('plateApplyEntity resolves valid entities to canonical cns_tumour options and returns null for gates or invalid labels', () => {
  const { schema } = registry.cns_tumour;
  const defaults = schema.example.parts[0].values;

  for (const fam of PLATE_FAMILIES) {
    const plate = plateFor(fam);
    for (const node of plate.rails.flatMap((r) => r.nodes)) {
      const patch = plateApplyEntity(plate, node.label, schema);
      assert.ok(patch, `${fam} / ${node.label} resolves to a patch`);
      assert.equal(patch[plate.entityField], node.label);
      assert.equal(patch.dxFamily, fam);
      assert.equal(plateSelection({ ...defaults, ...patch }), node.label);
    }
    for (const gate of plate.gate.nodes) {
      assert.equal(plateApplyEntity(plate, gate.label, schema), null, `gate "${gate.label}" returns null`);
    }
  }

  // Case, dash, and slash-spacing tolerant lookup returns exact canonical option.
  const paedHigh = plateFor('Paediatric-type diffuse high-grade gliomas');
  assert.deepEqual(
    plateApplyEntity(paedHigh, 'diffuse midline glioma, h3 k27\u2013altered', schema),
    { dxFamily: paedHigh.family, dxPaedHigh: 'Diffuse midline glioma, H3 K27-altered' },
  );
  const paedLow = plateFor('Paediatric-type diffuse low-grade gliomas');
  assert.deepEqual(
    plateApplyEntity(paedLow, 'Diffuse astrocytoma, MYB\u2014 or MYBL1\u2014altered', schema),
    { dxFamily: paedLow.family, dxPaedLow: 'Diffuse astrocytoma, MYB- or MYBL1-altered' },
  );
  const medHist = plateFor('Medulloblastomas, histologically defined');
  assert.deepEqual(
    plateApplyEntity(medHist, 'medulloblastoma, large cell/anaplastic', schema),
    { dxFamily: medHist.family, dxMedHist: 'Medulloblastoma, large cell / anaplastic' },
  );

  // Invalid labels, cross-family labels, and schemas without plate.entityField return null.
  assert.equal(plateApplyEntity(paedLow, 'Not a real entity', schema), null);
  assert.equal(plateApplyEntity(paedLow, 'Glioblastoma, IDH-wildtype', schema), null);
  assert.equal(plateApplyEntity(paedLow, '', schema), null);
  assert.equal(plateApplyEntity(null, 'Angiocentric glioma', schema), null);
  assert.equal(plateApplyEntity(paedLow, 'Angiocentric glioma', null), null);
  assert.equal(plateApplyEntity(paedLow, 'Angiocentric glioma', registry.cns_biopsy.schema), null);
});

test('default export includes all existing and interactive Phase 4 functions', () => {
  for (const name of [
    'plateFor',
    'plateSupported',
    'plateSelection',
    'plateChart',
    'plateEntries',
    'plateEntityFields',
    'plateDiscriminatorStates',
    'plateApplyEntity',
    'PLATE_FAMILIES',
  ]) {
    assert.ok(cnsPlates[name] !== undefined, `default export includes ${name}`);
  }
});
