/* eslint-env jest */
const fs = require('fs');
const path = require('path');

function loadAmd(rel) {
  const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  let exported;
  // eslint-disable-next-line no-new-func
  new Function('define', src)(function (deps, factory) {
    exported = factory.apply(null, deps.map((d) => (d === './rqlValue' ? loadAmd('rqlValue.js') : undefined)));
  });
  return exported;
}

const F = loadAmd('facetQuery.js');

const YEAR = 'or(eq(collection_year,%222019%22),eq(collection_year,%222020%22))';
const HOST = 'eq(host_common_name,%22Human%22)';
const FIELDS = ['collection_year', 'host_common_name', { field: 'isolation_country' }];

describe('buildFilter', () => {
  test('categories and keywords are ANDed; nothing selected is empty', () => {
    expect(F.buildFilter({}, [])).toBe('');
    expect(F.buildFilter({ collection_year: YEAR }, [])).toBe(YEAR);
    expect(F.buildFilter({ collection_year: YEAR, host_common_name: HOST }, ['flu']))
      .toBe('and(' + YEAR + ',' + HOST + ',keyword(flu))');
  });

  test('an array of clauses (URL or Advanced Search) is alternatives, with or without keywords', () => {
    // The old builder ANDed them whenever a keyword was present: and(eq(a),eq(b),keyword(k)).
    const both = ['eq(collection_year,2019)', 'eq(collection_year,2020)'];
    expect(F.buildFilter({ collection_year: both }, ['flu']))
      .toBe('and(or(eq(collection_year,2019),eq(collection_year,2020)),keyword(flu))');
    expect(F.buildFilter({ collection_year: ['eq(collection_year,2019)'] }, [])).toBe('eq(collection_year,2019)');
  });

  test('empty keywords and cleared categories add nothing', () => {
    // Clearing the keyword box leaves [''], which once produced and(...,false).
    expect(F.buildFilter({ collection_year: YEAR, host_common_name: '', country: [] }, [''])).toBe(YEAR);
  });

  test('keyword parentheses are escaped', () => {
    expect(F.keywordClause('a(b)')).toBe('keyword(a%28b%29)');
  });

  test('a keyword with no letter or digit is dropped, so a stray & cannot break the whole search', () => {
    expect(F.buildFilter({}, ['Bird', '&', '(x)', '-', 'co'])).toBe('and(keyword(Bird),keyword(%28x%29),keyword(co))');
    expect(F.buildFilter({}, ['&'])).toBe('');
    expect(F.buildFilter({}, ['\u682a\u5f0f'])).toBe('keyword(%E6%A0%AA%E5%BC%8F)');
  });

  test("THE POINT: an apostrophe, ! and * are encoded too (encodeURIComponent leaves them bare)", () => {
    expect(F.keywordClause("O'Brien")).toBe('keyword(O%27Brien)');
    expect(F.keywordClause('a!b*c')).toBe('keyword(a%21b%2Ac)');
    expect(F.keywordClause('a&b 100%')).toBe('keyword(a%26b%20100%25)');
  });
});

describe('facetRequests', () => {
  test('nothing selected: one request for every category', () => {
    expect(F.facetRequests('?eq(taxon_lineage_ids,11320)', {}, [], FIELDS))
      .toEqual([{ query: 'eq(taxon_lineage_ids,11320)', fields: FIELDS }]);
  });

  test('THE POINT: a selected category is counted without its own selection', () => {
    // With it applied, Collection Year listed only the year already picked,
    // so a second year could not be added.
    const reqs = F.facetRequests('eq(taxon_lineage_ids,11320)', { collection_year: YEAR }, [], FIELDS);
    expect(reqs).toEqual([
      { query: 'and(eq(taxon_lineage_ids,11320),' + YEAR + ')', fields: ['host_common_name', { field: 'isolation_country' }] },
      { query: 'eq(taxon_lineage_ids,11320)', fields: ['collection_year'] }
    ]);
  });

  test('each selected category keeps the others\' selections and the keywords', () => {
    const reqs = F.facetRequests('q', { collection_year: YEAR, host_common_name: HOST }, ['flu'], FIELDS);
    expect(reqs).toEqual([
      { query: 'and(q,and(' + YEAR + ',' + HOST + ',keyword(flu)))', fields: [{ field: 'isolation_country' }] },
      { query: 'and(q,and(' + HOST + ',keyword(flu)))', fields: ['collection_year'] },
      { query: 'and(q,and(' + YEAR + ',keyword(flu)))', fields: ['host_common_name'] }
    ]);
  });

  test('a filter on a field with no facet (Advanced Search) applies to every request', () => {
    const reqs = F.facetRequests('q', { genome_length: ['between(genome_length,1,2)'] }, [], ['collection_year']);
    expect(reqs).toEqual([{ query: 'and(q,between(genome_length,1,2))', fields: ['collection_year'] }]);
  });

  test('every category selected: no shared request', () => {
    const reqs = F.facetRequests('q', { collection_year: YEAR }, [], ['collection_year']);
    expect(reqs).toEqual([{ query: 'q', fields: ['collection_year'] }]);
  });

describe('keywordClause: what the keyword box may send', () => {
  const k = (v) => F.keywordClause(v);

  test('THE POINT: text the API would reject with a 400 is cleaned, not sent', () => {
    expect(decodeURIComponent(k('[x] a:b coli~'))).toBe('keyword(x a b coli)');
    expect(decodeURIComponent(k('coli AND'))).toBe('keyword(coli)');
    expect(decodeURIComponent(k('OR'))).toBe('');
    expect(decodeURIComponent(k('kinase (EC'))).toBe('keyword(kinase EC)');
  });

  test('a leading minus does not turn into an exclusion of everything', () => {
    expect(decodeURIComponent(k('-coli'))).toBe('keyword(coli)');
  });

  test('wildcards keep working: * and ? go out as %2A and %3F', () => {
    expect(k('esch*')).toBe('keyword(esch%2A)');
    expect(k('*coli')).toBe('keyword(%2Acoli)');
    expect(k('c?li')).toBe('keyword(c%3Fli)');
  });

  test('a quoted phrase is kept; an unbalanced quote is not', () => {
    expect(decodeURIComponent(k('"E. coli"'))).toBe('keyword("E. coli")');
    expect(decodeURIComponent(k('"E. coli'))).toBe('keyword(E. coli)');
  });

  test('nothing left means no clause at all, so the filter never contains keyword()', () => {
    expect(k('')).toBe('');
    expect(F.buildFilter({}, ['[]', '~'])).toBe('');
    expect(F.buildFilter({}, ['[]', 'coli'])).toBe('keyword(coli)');
  });
});
});
