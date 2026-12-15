/* eslint-env jest */
const fs = require('fs');
const path = require('path');

/**
 * dateRangeWithinQuery rewrites between/gt/lt(collection_date_dr, ...) into a
 * Solr DateRange Within query. The bound handling is the point of these tests.
 */
const src = fs.readFileSync(path.join(__dirname, '..', 'dateRangeWithinQuery.js'), 'utf8');
const rqlSrc = fs.readFileSync(path.join(__dirname, '..', 'rqlValue.js'), 'utf8');
let rqlValue;
// eslint-disable-next-line no-new-func
new Function('define', rqlSrc)(function (deps, factory) { rqlValue = factory(); });
let rewrite;
// eslint-disable-next-line no-new-func
new Function('define', src)(function (deps, factory) { rewrite = factory(rqlValue); });

/** The range the rewrite hands to Solr, decoded: "[lower TO upper]". */
function solrRange(q) {
  const m = /keyword\(([^)]*)\)/.exec(q);
  const decoded = decodeURIComponent(m[1]);
  return /\[([^\]]*)\]/.exec(decoded)[1];
}

describe('upper bounds', () => {
  test('THE POINT: the end of a day written with .000 ms closes at .999, so year-only records are inside', () => {
    const q = rewrite('between(collection_date_dr,2023-01-01T00%3A00%3A00.000Z,2024-12-31T23%3A59%3A59.000Z)');
    expect(solrRange(q)).toBe('2023-01-01T00:00:00.000Z TO 2024-12-31T23:59:59.999Z');
  });

  test('the same end of day written with no milliseconds (the form the grid links use) gets the same close', () => {
    const q = rewrite('between(collection_date_dr,2023-01-01T00%3A00%3A00Z,2024-12-31T23%3A59%3A59Z)');
    expect(solrRange(q)).toBe('2023-01-01T00:00:00Z TO 2024-12-31T23:59:59.999Z');
  });

  test('lt() ends at the end of the day too, and gt() has no upper bound', () => {
    expect(solrRange(rewrite('lt(collection_date_dr,2024-12-31T23%3A59%3A59.000Z)'))).toBe('* TO 2024-12-31T23:59:59.999Z');
    expect(solrRange(rewrite('gt(collection_date_dr,2023-01-01T00%3A00%3A00.000Z)'))).toBe('2023-01-01T00:00:00.000Z TO *');
  });

  test('an upper bound that is any other time is left exactly as given', () => {
    const q = rewrite('between(collection_date_dr,2023-06-01T00%3A00%3A00.000Z,2023-06-30T12%3A30%3A00.000Z)');
    expect(solrRange(q)).toBe('2023-06-01T00:00:00.000Z TO 2023-06-30T12:30:00.000Z');
  });

  test('date-only and partial bounds are unchanged (Solr already reads them as whole periods)', () => {
    expect(solrRange(rewrite('between(collection_date_dr,2023,2024)'))).toBe('2023 TO 2024');
    expect(solrRange(rewrite('between(collection_date_dr,2023-03,2023-09-30)'))).toBe('2023-03 TO 2023-09-30');
  });

  test('the LOWER bound is never moved, even if it is 23:59:59', () => {
    const q = rewrite('between(collection_date_dr,2023-12-31T23%3A59%3A59.000Z,2024-01-31T23%3A59%3A59.000Z)');
    expect(solrRange(q)).toBe('2023-12-31T23:59:59.000Z TO 2024-01-31T23:59:59.999Z');
  });
});

describe('what is still rewritten, and what is left alone', () => {
  test('inside a genome() join and next to other clauses', () => {
    const q = rewrite('eq(genome_id,*)&genome(eq(taxon_lineage_ids,1386),between(collection_date_dr,2023-01-01T00%3A00%3A00Z,2024-12-31T23%3A59%3A59Z))');
    expect(q).toMatch(/^eq\(genome_id,\*\)&genome\(eq\(taxon_lineage_ids,1386\),keyword\(/);
    expect(solrRange(q)).toBe('2023-01-01T00:00:00Z TO 2024-12-31T23:59:59.999Z');
  });

  test('other fields and non-date arguments are untouched', () => {
    const plain = 'between(collection_year,2023,2024)&eq(genome_id,1)';
    expect(rewrite(plain)).toBe(plain);
    const junk = 'between(collection_date_dr,2023;DROP,2024)';
    expect(rewrite(junk)).toBe(junk);
  });

  test('non-strings pass through', () => {
    expect(rewrite(undefined)).toBeUndefined();
    expect(rewrite(null)).toBeNull();
  });
});


describe('between() with an open end is the same Within range as gt() / lt()', () => {
  // the forms moved from gt/lt to between(*) so they no longer depend on how the API fixes gt/lt
  test('From only: between(f,x,*) == gt(f,x)', () => {
    const x = '2023-01-01T00%3A00%3A00Z';
    expect(rewrite('between(collection_date_dr,' + x + ',*)')).toBe(rewrite('gt(collection_date_dr,' + x + ')'));
    expect(solrRange(rewrite('between(collection_date_dr,' + x + ',*)'))).toBe('2023-01-01T00:00:00Z TO *');
  });
  test('To only: between(f,*,y) == lt(f,y), including the end-of-day close', () => {
    const y = '2024-12-31T23%3A59%3A59Z';
    expect(rewrite('between(collection_date_dr,*,' + y + ')')).toBe(rewrite('lt(collection_date_dr,' + y + ')'));
    expect(solrRange(rewrite('between(collection_date_dr,*,' + y + ')'))).toBe('* TO 2024-12-31T23:59:59.999Z');
  });

  test('THE POINT: the keyword text is strictly encoded, so an open end is %2A and no ( ) \' ! * goes out bare', () => {
    const q = rewrite('gt(collection_date_dr,2023-01-01T00%3A00%3A00.000Z)');
    const text = /^keyword\((.*)\)$/.exec(q)[1];
    expect(text).toContain('%2A');
    expect(/[()'!*]/.test(text)).toBe(false);
  });
});
