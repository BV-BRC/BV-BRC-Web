/* eslint-env jest */
/**
 * The advanced search forms build RQL from whatever the user types. These tests load each form's source with
 * its Dojo dependencies stubbed, put hostile text in every box, call the form's own buildQuery(), and lint the
 * result against RQL_VALUES.md (lib/rqlLint.js).
 *
 * The text has a space, parentheses, an apostrophe, an ampersand, a comma and a dot. Before the fix several forms
 * passed it through unencoded, so a literal & or , split the query, and a bare ( turned into an unknown operator
 * (a 400, or on some fields a query that matched every record).
 */
const fs = require('fs');
const path = require('path');
const { lint } = require('../../../../../lib/rqlLint');

const TEST = "Enoyl-CoA hydratase (EC 4.2.1.17) it's a&b, c";
const SEARCH_DIR = path.join(__dirname, '..', 'search');
const UTIL_DIR = path.join(__dirname, '..', '..', 'util');

// load an AMD module that has no dependencies we care about
function loadSimple(file) {
  let out;
  // eslint-disable-next-line no-new-func
  new Function('define', fs.readFileSync(file, 'utf8'))(function (deps, factory) { out = factory(); });
  return out;
}
const rqlValue = loadSimple(path.join(UTIL_DIR, 'rqlValue.js'));
const TextInputEncoder = loadSimple(path.join(SEARCH_DIR, 'TextInputEncoder.js'));

const REAL = {
  'p3/util/rqlValue': rqlValue,
  './TextInputEncoder': TextInputEncoder
};

function loadForm(name) {
  const src = fs.readFileSync(path.join(SEARCH_DIR, name + '.js'), 'utf8');
  let proto;
  // eslint-disable-next-line no-new-func
  new Function('define', src)(function (deps, factory) {
    const args = deps.map((d) => {
      if (REAL[d]) return REAL[d];
      if (d === 'dojo/_base/declare') return function declare(bases, props) { return props; };
      return {};
    });
    proto = factory.apply(null, args);
  });
  return proto;
}


// The attach points that are plain text boxes in the form's template. Dropdowns and check boxes can only hold a
// value from their list, so real input never looks like hostile text there.
function textBoxes(name) {
  const html = fs.readFileSync(path.join(SEARCH_DIR, 'templates', name + '.html'), 'utf8');
  const out = new Set();
  for (const tag of html.match(/<[a-z]+\b[^>]*>/gi) || []) {
    if (!/data-dojo-type="dijit\/form\/(Validation)?TextBox"/.test(tag)) continue;
    const m = /data-dojo-attach-point="(\w+)"/.exec(tag);
    if (m && !/(Date|Length|Year|From|To$)/.test(m[1])) out.add(m[1]);
  }
  return out;
}

const FORMS = ['GenomeSearch', 'GenomicFeatureSearch', 'ProteinSearch', 'PathwaySearch', 'SubsystemSearch', 'TaxaSearch',
  'SpecialtyGeneSearch', 'DomainAndMotifSearch', 'ProteinStructureSearch', 'EpitopeSearch', 'SurveillanceSearch',
  'SerologySearch', 'StrainSearch', 'AntibioticSearch', 'GenomicSequenceSearch', 'TranscriptomicExperimentSearch'];

function build(name) {
  const proto = loadForm(name);
  const boxes = textBoxes(name);
  const proxy = new Proxy(Object.create(proto), {
    get(target, prop) {
      if (typeof prop === 'string' && /Node$/.test(prop)) return { get: () => (boxes.has(prop) ? TEST : ''), set: () => {} };
      if (typeof prop === 'string' && /^_build/.test(prop)) return () => [];
      return target[prop];
    }
  });
  const q = proto.buildQuery.call(proxy);
  return Array.isArray(q) ? q.join('&') : String(q);
}

describe('hostile text typed into every box of every search form', () => {
  test.each(FORMS)('%s builds a query with no unknown operator and no broken structure', (name) => {
    const q = build(name);
    const structural = lint(q).filter((f) => f.rule === 'OP' || f.rule === 'SYNTAX');
    expect(structural).toEqual([]);
  });

  // Every free-text box now goes out strictly encoded. The one thing the linter still notes is a typed id box (genome_id,
  // taxon_id, ...) holding several words: an id is encoded but deliberately not quoted, and a real id has no spaces.
  test.each(FORMS)('%s: nothing typed is left bare, unquoted or misencoded (RQL_VALUES.md)', (name) => {
    const left = lint(build(name)).filter((f) => !(f.rule === 'A1' && /_id$/.test(f.field)));
    expect(left).toEqual([]);
  });

  test.each(['AntibioticSearch', 'GenomicSequenceSearch', 'TranscriptomicExperimentSearch'])(
    '%s sends host and country quoted and strictly encoded (nothing left to lint)', (name) => {
      const q = build(name);
      expect(lint(q)).toEqual([]);
      expect(q).toContain('eq(host_name,%22Enoyl-CoA%20hydratase%20%28EC%204.2.1.17%29%20it%27s%20a%26b%2C%20c%22)');
    });

  test('an EC number keeps its dots (sanitizeInput used to turn 3.2.1.1 into 3211)', () => {
    const proto = loadForm('PathwaySearch');
    const proxy = new Proxy(Object.create(proto), {
      get(t, prop) {
        if (prop === 'ecNumberNode') return { get: () => '3.2.1.1' };
        if (typeof prop === 'string' && /Node$/.test(prop)) return { get: () => '' };
        if (typeof prop === 'string' && /^_build/.test(prop)) return () => [];
        return t[prop];
      }
    });
    const q = String(proto.buildQuery.call(proxy));
    expect(q).toContain('eq(ec_number,%223.2.1.1%22)');
    expect(q).not.toContain('3211');
  });

  test('typed id boxes are encoded, so a parenthesis cannot become an operator', () => {
    for (const name of ['GenomicFeatureSearch', 'ProteinSearch', 'PathwaySearch', 'SubsystemSearch', 'SpecialtyGeneSearch']) {
      const q = build(name);
      expect(q).toContain('eq(genome_id,Enoyl-CoA%20hydratase%20%28EC%204.2.1.17%29%20it%27s%20a%26b%2C%20c)');
      expect(q).toContain('eq(patric_id,Enoyl-CoA%20hydratase%20%28EC%204.2.1.17%29%20it%27s%20a%26b%2C%20c)');
    }
  });

  test('a real id still works', () => {
    const proto = loadForm('GenomicFeatureSearch');
    const proxy = new Proxy(Object.create(proto), {
      get(t, prop) {
        if (prop === 'genomeIDNode') return { get: () => ' 83332.12 ' };
        if (prop === 'brcIDNode') return { get: () => 'fig|83332.12.peg.1' };
        if (typeof prop === 'string' && /Node$/.test(prop)) return { get: () => '' };
        if (typeof prop === 'string' && /^_build/.test(prop)) return () => [];
        return t[prop];
      }
    });
    const q = String(proto.buildQuery.call(proxy));
    expect(q).toContain('eq(genome_id,83332.12)');
    expect(q).toContain('eq(patric_id,fig%7C83332.12.peg.1)');
  });
});


// One-sided ranges. The API's gt/lt have their brackets swapped (gt behaves as >=, lt as <=; see PLAN-rql-range-operators.md)
// and are being fixed. A form that means "from X" / "to Y" must say so with between(), which is inclusive before and after the fix.
function buildRange(name, values) {
  const proto = loadForm(name);
  const proxy = new Proxy(Object.create(proto), {
    get(target, prop) {
      if (typeof prop === 'string' && /Node$/.test(prop)) return { get: () => (values[prop] === undefined ? '' : values[prop]), set: () => {} };
      if (typeof prop === 'string' && /^_build/.test(prop)) return () => [];
      return target[prop];
    }
  });
  const q = proto.buildQuery.call(proxy);
  return Array.isArray(q) ? q.join('&') : String(q);
}
const OPEN = /(^|[&,(])(gt|lt|ge|le)\(/;

describe('one-sided ranges are inclusive between(), not gt/lt', () => {
  const YEAR = ['AntibioticSearch', 'GenomicSequenceSearch', 'TranscriptomicExperimentSearch', 'StrainSearch', 'SurveillanceSearch', 'SerologySearch'];
  const LENGTH = ['AntibioticSearch', 'GenomicSequenceSearch', 'TranscriptomicExperimentSearch', 'GenomeSearch', 'GenomicFeatureSearch', 'ProteinSearch'];

  test.each(YEAR)('%s: collection year From / To / both', (name) => {
    expect(buildRange(name, { collectionYearFromNode: '2020' })).toContain('between(collection_year,2020,*)');
    expect(buildRange(name, { collectionYearToNode: '2015' })).toContain('between(collection_year,*,2015)');
    expect(buildRange(name, { collectionYearFromNode: '2015', collectionYearToNode: '2020' })).toContain('between(collection_year,2015,2020)');
  });

  test.each(LENGTH)('%s: genome length From / To / both', (name) => {
    expect(buildRange(name, { genomeLengthFromNode: '4000000' })).toContain('between(genome_length,4000000,*)');
    expect(buildRange(name, { genomeLengthToNode: '4500000' })).toContain('between(genome_length,*,4500000)');
    expect(buildRange(name, { genomeLengthFromNode: '4000000', genomeLengthToNode: '4500000' })).toContain('between(genome_length,4000000,4500000)');
  });

  test.each(['GenomeSearch', 'GenomicFeatureSearch', 'ProteinSearch'])('%s: collection date From / To', (name) => {
    expect(buildRange(name, { collectionDateFromNode: '2020' })).toMatch(/between\(collection_date_dr,[^,()]+,\*\)/);
    expect(buildRange(name, { collectionDateToNode: '2022' })).toMatch(/between\(collection_date_dr,\*,[^,()]+\)/);
  });

  test.each(FORMS)('%s never emits gt/lt/ge/le', (name) => {
    const q = buildRange(name, { genomeLengthFromNode: '1', genomeLengthToNode: '2', collectionYearFromNode: '2015', collectionYearToNode: '2020',
      collectionDateFromNode: '2020', collectionDateToNode: '2022' });
    expect(q).not.toMatch(OPEN);
    const one = buildRange(name, { genomeLengthFromNode: '1', collectionYearFromNode: '2015', collectionDateFromNode: '2020' });
    expect(one).not.toMatch(OPEN);
  });
});

// SFVTSearch builds its filter asynchronously and from multi-selects (arrays), so it gets its own driver.
async function buildSFVT(values) {
  const proto = loadForm('SFVTSearch');
  const ARRAYS = ['geneNode', 'subtypeNode', 'subtypeHNode', 'subtypeNNode', 'sequenceFeatureTypeNode', 'additionalMetadataNode'];
  const proxy = new Proxy(Object.create(proto), {
    get(target, prop) {
      if (prop === 'sfvtSequenceMessage') return { innerHTML: '' };
      if (typeof prop === 'string' && /Node$/.test(prop)) {
        const dflt = ARRAYS.includes(prop) ? [] : '';
        return { get: (k) => (k === 'options' ? [] : (values[prop] === undefined ? dflt : values[prop])), value: '' };
      }
      return target[prop];
    }
  });
  const q = await proto.buildFilter.call(proxy);
  return Array.isArray(q) ? q.join('&') : String(q);
}

describe('SFVTSearch', () => {
  test('values from the multi-selects are quoted and strictly encoded', async () => {
    const q = await buildSFVT({ geneNode: ['HA'], additionalMetadataNode: ["Bird's flu (H5)"], sequenceFeatureTypeNode: ['Receptor binding'] });
    expect(q).toBe("and(eq(gene,%22HA%22),eq(sf_category,%22Receptor%20binding%22),eq(additional_metadata,%22Bird%27s%20flu%20%28H5%29%22))");
    expect(lint(q)).toEqual([]);
  });

  test('several values are an or() of encoded eq() clauses', async () => {
    const q = await buildSFVT({ geneNode: ['HA', 'NA', 'M1 (matrix)'] });
    expect(q).toBe('or(eq(gene,%22HA%22),eq(gene,%22NA%22),eq(gene,%22M1%20%28matrix%29%22))');
    expect(lint(q)).toEqual([]);
  });

  test('the keyword box is cleaned for Solr and encoded', async () => {
    expect(await buildSFVT({ keywordNode: "Bird's [x] kinase (EC 2.7.1.1)" })).toBe('keyword(Bird%27s%20x%20kinase%20%28EC%202.7.1.1%29)');
    expect(await buildSFVT({ keywordNode: '[] ()' })).toBe('');
  });

  test('a clean query stays clean for every combination', async () => {
    const q = await buildSFVT({ keywordNode: "O'Brien & Sons 100%", geneNode: ['HA', 'NA'], subtypeHNode: ['H1', 'H3'], subtypeNNode: ['N1'],
      sequenceFeatureTypeNode: ['A', 'B (x)'], additionalMetadataNode: ["a'b", 'c,d'] });
    expect(lint(q)).toEqual([]);
    expect(q).not.toMatch(/['"!]/);
  });
});

describe('Advanced Search rows (SearchBase)', () => {
  function rows(conditions) {
    const proto = loadForm('SearchBase');
    const self = Object.create(proto);
    self._Searches = {};
    conditions.forEach((c, i) => { self._Searches[i] = { getValues: () => c }; });
    return proto._buildAdvancedQuery.call(self);
  }

  test('"is" keeps its all-the-words meaning, strictly encoded; "is not" is a quoted phrase', () => {
    const out = rows([
      { type: 'str', op: '', column: 'product', value: "Enoyl-CoA (EC 4.2.1.17) it's" },
      { type: 'str', op: 'NOT', column: 'gene', value: "O'Brien & Sons" }
    ]);
    expect(out[0]).toBe('and(eq(product,%22Enoyl-CoA%22),eq(product,%22%28EC%22),eq(product,%224.2.1.17%29%22),eq(product,%22it%27s%22))');
    expect(out[1]).toBe('ne(gene,%22O%27Brien%20%26%20Sons%22)');
    out.forEach((q) => expect(lint(q)).toEqual([]));
  });

  test('a single word is a single eq(), and numeric rows are unchanged', () => {
    expect(rows([{ type: 'str', op: '', column: 'gene', value: 'lacZ' }])).toEqual(['eq(gene,%22lacZ%22)']);
    expect(rows([{ type: 'numeric', column: 'contigs', from: '1', to: '' }])).toEqual(['between(contigs,1,*)']);
  });
});

describe('InfluenzaSearch accessions', () => {
  test('an accession is quoted and strictly encoded, with no hand-made backslash escaping', () => {
    const proto = loadForm('InfluenzaSearch');
    const self = Object.create(proto);
    self._getAccessions = () => ['CY121680', 'AB(1)', "X'Y"];
    const q = proto._buildAccessionQuery.call(self, 'genbank_accessions');
    expect(q).toBe('in(genbank_accessions,(%22CY121680%22,%22AB%281%29%22,%22X%27Y%22))');
    expect(lint(q)).toEqual([]);
  });
});

describe('search boxes query fields that exist', () => {
  // Both of these queried a field their collection does not have, so any text typed into them was a 400 from the API
  // (subsystem has role_name, protein_structure has title). scripts/audit-search-form-fields.js checks every form against the API.
  test('Subsystem Search: the Role box is role_name, the whole role as a quoted value', () => {
    const q = buildRange('SubsystemSearch', { subsystemRoleNode: 'Shikimate kinase I (EC 2.7.1.71)' });
    expect(q).toContain('eq(role_name,%22Shikimate%20kinase%20I%20%28EC%202.7.1.71%29%22)');
    expect(q).not.toContain('subsystem_role');
    expect(lint(q)).toEqual([]);
  });

  test('Protein Structure Search: the Description box searches title, every word', () => {
    const q = buildRange('ProteinStructureSearch', { descriptionNode: 'HIV-1 protease (D25N)' });
    expect(q).toContain('and(eq(title,%22HIV-1%22),eq(title,%22protease%22),eq(title,%22%28D25N%29%22))');
    expect(q).not.toContain('description');
    expect(lint(q)).toEqual([]);
  });
});
