/* eslint-env jest */
/**
 * The type-ahead selectors (GenomeNameSelector, StructureIdSelector, TaxIDSelector, UserSelector) search with a wildcard or a
 * regular expression built from what a person is typing. These tests run each widget's real source with Dojo stubbed, type into
 * it, and read the query it hands to its store (RQL_VALUES.md rules A2 and A5).
 */
const fs = require('fs');
const path = require('path');
const { lint } = require('../../../../../lib/rqlLint');

const P3 = path.join(__dirname, '..', '..');

function loadAmd(rel, stub) {
  const src = fs.readFileSync(path.join(P3, rel), 'utf8');
  let out;
  // eslint-disable-next-line no-new-func
  new Function('define', src)(function (deps, factory) { out = factory.apply(null, deps.map(stub || (() => undefined))); });
  return out;
}

const rqlValue = loadAmd('util/rqlValue.js');
const selectorQuery = loadAmd('util/selectorQuery.js', (d) => (d === './rqlValue' ? rqlValue : undefined));

const sent = [];

function widget(name, overrides) {
  global.window = global.window || {};
  window.App = Object.assign(window.App || {}, { dataServiceURL: 'http://api', accountURL: 'http://user' });
  const proto = loadAmd('widget/' + name + '.js', (d) => {
    if (d === 'dojo/_base/declare') return (bases, props) => props;
    if (d === 'dojo/_base/lang') return { hitch: (o, f) => f.bind(o) };
    if (d === 'dojo/store/JsonRest') {
      return function Store(opts) { Object.assign(this, opts); this.query = (q) => { sent.push(q); return ['result']; }; };
    }
    if (d === '../util/PathJoin') return (...a) => a.join('/');
    if (d === '../auth/authHeaders') return () => 'TOKEN';
    if (d === '../util/selectorQuery') return selectorQuery;
    // GenomeNameSelector marks the box while a search is out.
    if (d === 'dojo/dom-class') return { add: () => {}, remove: () => {} };
    if (d === 'dojo/when') return (v, done) => (done ? done(v) : v);
    return {};
  });
  const self = Object.create(proto);
  Object.assign(self, overrides || {});
  proto.constructor.call(self);
  return self;
}

// what the widget hands to its store when `typed` arrives from dijit (after queryExpr has wrapped it)
function type(w, attr, typed) {
  sent.length = 0;
  const result = w.store.query({ [attr]: typed }, {});
  return { q: sent[0], result };
}

describe('GenomeNameSelector (the Target Genome box in the job forms)', () => {
  const w = () => widget('GenomeNameSelector', { ncbiHost: false });

  test('a name: the words are joined, as it always was, and the id is searched too', () => {
    const { q } = type(w(), 'genome_name', '*Escherichia coli*');
    expect(q.startsWith('?or(eq(genome_name,%2AEscherichiacoli%2A),eq(genome_id,%2AEscherichiacoli%2A))')).toBe(true);
  });

  test('THE POINT: "E. coli" works (it was *E.coli*, which matches nothing)', () => {
    expect(type(w(), 'genome_name', '*E. coli*').q).toContain('eq(genome_name,%2AEcoli%2A)');
  });

  test('a genome id typed keeps its dot for the id field (83332.12)', () => {
    const { q } = type(w(), 'genome_name', '*83332.12*');
    expect(q).toContain('eq(genome_name,%2A8333212%2A)');
    expect(q).toContain('eq(genome_id,%2A83332.12%2A)');
  });

  test("( ) ' & , % never reach the query bare, and the clause lints clean", () => {
    const { q } = type(w(), 'genome_name', "*(x) O'Brien & Sons, 100%*");
    const rql = q.slice(1).replace(/&select\(.*$/, '');
    expect(lint(rql)).toEqual([]);
    expect(rql).not.toMatch(/['" &%](?![0-9A-F]{2})/);
  });

  test('nothing searchable sends no query', () => {
    expect(type(w(), 'genome_name', '**').result).toEqual([]);
    expect(type(w(), 'genome_name', '').result).toEqual([]);
  });
});

describe('StructureIdSelector (pdb_id)', () => {
  const w = () => widget('StructureIdSelector');

  test('an upper-case prefix, as before, encoded', () => {
    expect(type(w(), 'pdb_id', '1ab*').q.startsWith('?eq(pdb_id,1AB%2A)')).toBe(true);
    expect(type(w(), 'pdb_id', 'af-a0*').q.startsWith('?eq(pdb_id,AF-A0%2A)')).toBe(true);
  });

  test("THE POINT: white space, ( ) ' & typed are removed or encoded (they went in as typed)", () => {
    expect(type(w(), 'pdb_id', "1 a(b)'&*").q.startsWith('?eq(pdb_id,1A%28B%29%27%26%2A)')).toBe(true);
  });

  test('nothing but wildcards or spaces sends no query', () => {
    expect(type(w(), 'pdb_id', '* ').result).toEqual([]);
  });
});

describe('TaxIDSelector (taxon_id)', () => {
  const w = () => widget('TaxIDSelector');

  test('an id is sent as it always was', () => {
    expect(type(w(), 'taxon_id', '562').q.startsWith('?eq(taxon_id,562)')).toBe(true);
  });

  test('THE POINT: text that is not an id is encoded, so it finds nothing instead of breaking the query', () => {
    const q = type(w(), 'taxon_id', "5)&x'").q;
    expect(q.startsWith('?eq(taxon_id,5%29%26x%27)')).toBe(true);
  });

  test('empty sends no query', () => {
    expect(type(w(), 'taxon_id', '  ').result).toEqual([]);
  });
});

describe('UserSelector (a regular expression on the user service)', () => {
  const w = () => widget('UserSelector');
  const OR = (v) => '?or(eq(id,' + v + '),eq(first_name,' + v + '),eq(last_name,' + v + '))';

  test('a prefix search is what it always was', () => {
    expect(type(w(), 'id', 're:%5eMac').q.startsWith(OR('re:%5EMac'))).toBe(true);
  });

  test('THE POINT: a ( or [ typed is literal; unescaped it is a regular-expression error (500 from the user service)', () => {
    expect(type(w(), 'id', 're:%5eo(').q.startsWith(OR('re:%5Eo%5C%28'))).toBe(true);
    expect(type(w(), 'id', 're:%5e[x]').q.startsWith(OR('re:%5E%5C%5Bx%5C%5D'))).toBe(true);
  });

  test("an apostrophe and ampersand are encoded; a typed . is a literal dot, not 'any character'", () => {
    expect(type(w(), 'id', "re:%5eO'Brien").q.startsWith(OR('re:%5EO%27Brien'))).toBe(true);
    expect(type(w(), 'id', 're:%5eo.k').q.startsWith(OR('re:%5Eo%5C.k'))).toBe(true);
  });

  test('one typed character is still too short to search (the existing guard)', () => {
    expect(type(w(), 'id', 're:%5eM').result).toBeUndefined();
  });
});
