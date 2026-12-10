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
