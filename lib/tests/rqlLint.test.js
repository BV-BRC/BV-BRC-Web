/* eslint-env jest */
const { lint } = require('../rqlLint');

const rules = (q) => lint(q).map((f) => f.rule + ':' + f.field);

describe('rqlLint: finds what RQL_VALUES.md forbids in a finished query', () => {
  test('a correctly built query is clean', () => {
    expect(lint('and(eq(genome_id,83332.12),eq(product,%22Enoyl-CoA%20hydratase%20%28EC%204.2.1.17%29%22))&limit(25)')).toEqual([]);
  });
  test('ids, numbers, dates, wildcards and booleans are not values to quote', () => {
    expect(lint('eq(genome_id,83332.12)&eq(taxon_lineage_ids,2)&eq(sequence_id,*)&eq(public,true)&between(genome_length,4000000,4500000)')).toEqual([]);
  });
  test('A1: a multi-word value with no quotes', () => {
    expect(rules('eq(host_name,Homo%20sapiens)')).toEqual(['A1:host_name']);
  });
  test("A2: an apostrophe left bare, quoted or not", () => {
    expect(rules("eq(host_common_name,%22Bird's-foot%22)")).toEqual(['A2:host_common_name']);
    expect(rules("eq(country,Cote%20d'Ivoire)").sort()).toEqual(['A1:country', 'A2:country']);
  });
  test('the strict form of the same value is clean', () => {
    expect(lint('eq(host_common_name,%22Chilean%20Bird%27s-foot%20Trefoil%22)')).toEqual([]);
  });
  test('A2: bare parentheses inside a quoted value become an unknown operator and a bare-paren finding', () => {
    const r = lint('eq(product,%22Enoyl-CoA%20hydratase%20(EC%204.2.1.17)%22)').map((f) => f.rule);
    expect(r).toContain('OP');
  });
  test('in() lists are checked value by value', () => {
    expect(rules('in(segment,(%22M%3B%20medium%22,S%20RNA))')).toEqual(['A1:segment']);
  });
  test('a double-encoded value', () => {
    expect(rules('eq(product,%22a%2520b%22)')).toContain('B:product');
  });
  test('an unknown operator is reported', () => {
    expect(lint('betweeen(genome_length,1,2)').map((f) => f.rule)).toEqual(['OP']);
  });
  test('facet tuples and sort/limit are not treated as values', () => {
    expect(lint('eq(taxon_lineage_ids,2)&limit(1)&facet((field,host_name),(mincount,1),(limit,400))&sort(-date_inserted)&json(nl,map)')).toEqual([]);
  });
  test('& inside a call is an AND separator, not a syntax error (the facet counts send and(a&b,c))', () => {
    expect(lint('and(eq(taxon_lineage_ids,2)&ne(genome_status,Deprecated),eq(host_common_name,%22Bird%27s%22))&limit(1)')).toEqual([]);
  });
  test('keyword() text may be several words; its apostrophe must still be encoded', () => {
    expect(lint('keyword(kinase%20protein)')).toEqual([]);
    expect(rules("keyword(O'Brien%20Sons)")).toEqual(['A2:keyword']);
  });
  test('GenomeGroup(path) is a call, so its argument is not a field value', () => {
    expect(lint('in(genome_id,GenomeGroup(%2Folson%40patricbrc.org%2Fhome%2FGenome%20Groups%2Fa))')).toEqual([]);
  });
});
