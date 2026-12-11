/* eslint-env jest */
/**
 * The header search box. The real GlobalSearch handler runs with Dojo stubbed, the real query builders behind it,
 * and the test reads the URL it navigates to. Terms must reach RQL strictly encoded (RQL_VALUES.md rule A2) and the
 * words the user typed must survive: the old code deleted every apostrophe, so Bird's-foot Trefoil was searched as
 * "Birds" AND "foot" AND "Trefoil" and found nothing, and passed ! and ? through bare, which the API answers with a 400.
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
const util = (name) => loadAmd('util/' + name + '.js', (d) => (d === './rqlValue' ? rqlValue : undefined));
const parsers = { searchToQuery: util('searchToQuery'), searchToQueryWithOr: util('searchToQueryWithOr'),
  searchToQueryWithQuoteOr: util('searchToQueryWithQuoteOr'), searchToQueryWithQuoteAnd: util('searchToQueryWithQuoteAnd') };

const published = [];
const proto = loadAmd('widget/GlobalSearch.js', (d) => {
  if (d === 'dojo/_base/declare') return (bases, props) => props;
  if (d === 'dojo/topic') return { publish: (name, arg) => published.push({ name, href: arg && arg.href }) };
  if (d === 'dojo/keys') return { ENTER: 13 };
  if (d === 'dojo/on') { const on = () => {}; on.emit = () => {}; return on; }
  if (/util\/searchToQuery/.test(d)) return parsers[d.split('/').pop()];
  return {};
});

function search(text, scope, option) {
  published.length = 0;
  const box = (v) => ({ get: () => v });
  const self = Object.assign(Object.create(proto), {
    searchInput: box(text), searchFilter: box(scope || 'everything'), searchOption: box(option || 'option_and'), domNode: {}
  });
  self.onKeypress({ charOrCode: 13 });
  const nav = published.filter((p) => p.name === '/navigate').pop();
  return nav && nav.href;
}

const rql = (href) => href.replace(/^[^?]*\?/, '').replace(/#.*$/, '');

describe('global search', () => {
  test("THE POINT: an apostrophe is kept and encoded, so Bird's-foot Trefoil is searched as written", () => {
    const href = search("Bird's-foot Trefoil");
    expect(href).toBe('/search/?and(keyword(%22Bird%27s-foot%22),keyword(Trefoil))');
  });

  test("Cote d'Ivoire keeps its apostrophe (it was searched as Cote AND dIvoire)", () => {
    expect(search("Cote d'Ivoire")).toBe('/search/?and(keyword(Cote),keyword(d%27Ivoire))');
    expect(search("O'Brien")).toBe('/search/?keyword(O%27Brien)');
  });

  test("a stray apostrophe, or quotes around 'a term', still adds no empty term", () => {
    expect(search("kinase ' protein")).toBe('/search/?and(keyword(kinase),keyword(protein))');
    expect(search("'kinase'")).toBe('/search/?keyword(%27kinase%27)');
  });

  test('THE POINT: ! and ? are encoded (a bare one is a 400 from the API), and * stays a wildcard once encoded', () => {
    expect(search('a*b!c')).toBe('/search/?keyword(a%2Ab%21c)');
    expect(search('who?')).toBe('/search/?keyword(who%3F)');
    expect(search('kinas*')).toBe('/search/?keyword(kinas%2A)');
  });

  test('& and % are encoded', () => {
    expect(search('100% juice')).toBe('/search/?and(keyword(100%25),keyword(juice))');
    expect(search("O'Brien & Sons")).toBe('/search/?and(keyword(O%27Brien),keyword(%26),keyword(Sons))');
  });

  test('every scope and every "match" option builds a query that lints clean', () => {
    const scopes = ['everything', 'genomes', 'genome_features', 'proteins', 'sp_genes', 'protein_features', 'epitope', 'protein_structures',
      'pathways', 'subsystems', 'surveillance', 'serology', 'experiments', 'taxa', 'antibiotics', 'strains'];
    for (const option of ['option_and', 'option_or', 'option_or2', 'option_and2']) {
      for (const scope of scopes) {
        const href = search("Bird's (x) a*b!c who? 100% O'Brien & Sons", scope, option);
        if (!href) continue;
        expect(lint(rql(href))).toEqual([]);
      }
    }
  });

  test('what was always fine is unchanged: ids are quoted, words become keywords, slash still splits', () => {
    expect(search('fig|83332.12.peg.1')).toBe('/search/?keyword(%22fig%7C83332.12.peg.1%22)');
    expect(search('hemagglutinin H5')).toBe('/search/?and(keyword(hemagglutinin),keyword(%22H5%22))');
    expect(search('E. coli K-12')).toBe('/search/?and(keyword(E.),keyword(coli),keyword(%22K-12%22))');
  });

  test('THE POINT: a hyphen between letters or digits stays, and the word is searched as a phrase', () => {
    expect(search('K-12')).toBe('/search/?keyword(%22K-12%22)');
    expect(search('5-HT receptor')).toBe('/search/?and(keyword(%225-HT%22),keyword(receptor))');
    expect(search('"K-12 substr"')).toBe('/search/?keyword(%22K-12%20substr%22)');
  });

  test('a stray or leading hyphen is still dropped', () => {
    expect(search('kinase - protein')).toBe('/search/?and(keyword(kinase),keyword(protein))');
    expect(search('-kinase')).toBe('/search/?keyword(kinase)');
  });

  test('THE POINT: a hyphen between letters or digits stays, and the word is searched as a phrase', () => {
    expect(search('K-12')).toBe('/search/?keyword(%22K-12%22)');
    expect(search('5-HT receptor')).toBe('/search/?and(keyword(%225-HT%22),keyword(receptor))');
    expect(search('"K-12 substr"')).toBe('/search/?keyword(%22K-12%20substr%22)');
  });

  test('a stray or leading hyphen is still dropped', () => {
    expect(search('kinase - protein')).toBe('/search/?and(keyword(kinase),keyword(protein))');
    expect(search('-kinase')).toBe('/search/?keyword(kinase)');
  });

  test('THE POINT: ~ and ^ (Solr operators) and a lone quote no longer make a 400', () => {
    expect(search('coli~phage')).toBe('/search/?and(keyword(coli),keyword(phage))');
    expect(search('coli~')).toBe('/search/?keyword(coli)');
    expect(search('^coli')).toBe('/search/?keyword(coli)');
    expect(search('coli "phage')).toBe('/search/?and(keyword(coli),keyword(phage))');
    expect(search('"kinase protein"')).toBe('/search/?keyword(%22kinase%20protein%22)');
  });

  test('an operator with nothing on one side is dropped; a leading NOT with something after it is kept', () => {
    expect(search('coli OR')).toBe('/search/?keyword(coli)');
    expect(search('coli NOT')).toBe('/search/?keyword(coli)');
    expect(search('OR coli')).toBe('/search/?keyword(coli)');
    expect(search('NOT phage coli')).toBe('/search/?and(not(keyword(phage)),keyword(coli))');
  });

  test('text that is only operators searches nothing', () => {
    expect(search('OR')).toBeUndefined();
    expect(search('NOT')).toBeUndefined();
    expect(search('~ ^')).toBeUndefined();
  });
});
