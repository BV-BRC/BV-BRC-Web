/* eslint-env jest */
/**
 * A ratchet on how the client builds RQL (p3_api/Docs/RQL_VALUES.md).
 *
 * lib/rqlSites.js finds every place client code puts a non-literal value into an RQL expression.
 * Sites that already did not meet the rules when this test was added are listed in
 * rqlSites.baseline.json; that list may only shrink. A NEW site that is not quoted and strictly
 * encoded fails here.
 *
 * To fix a failure: build the value with rqlValue (public/js/p3/util/rqlValue.js):
 *     'eq(product,' + rqlValue(name) + ')'        and   'in(segment,' + rqlValue.list(names) + ')'
 * not encodeURIComponent, not sanitizeInput. Ids, numbers and closed vocabularies are accepted as they are.
 *
 * To record that sites were FIXED, run:  node scripts/audit-rql-values.js --update-baseline
 * Never run it to make a new site pass.
 */
const path = require('path');
const { scan, scanSource, siteKey } = require('../rqlSites');

const baseline = require('./rqlSites.baseline.json');
const root = path.join(__dirname, '..', '..');
const result = scan(root);
const needsWork = result.sites.filter((s) => s.grade === 'flag' || s.grade === 'review');

function counts(sites) {
  const c = {};
  for (const s of sites) c[siteKey(s)] = (c[siteKey(s)] || 0) + 1;
  return c;
}

describe('the scanner itself (so a pass means something)', () => {
  const grade = (src) => scanSource(src, 'x.js').sites.map((s) => [s.op, s.field, s.grade]);

  test('free text, unquoted, plain encodeURIComponent is flagged', () => {
    expect(grade("var q = 'eq(product,' + encodeURIComponent(name) + ')';")).toEqual([['eq', 'product', 'flag']]);
  });
  test('the same through a template literal', () => {
    expect(grade('var q = `eq(host_name,${encodeURIComponent(h)})`;')).toEqual([['eq', 'host_name', 'flag']]);
  });
  test('rqlValue is accepted', () => {
    expect(grade("var q = 'eq(product,' + rqlValue(name) + ')';")).toEqual([['eq', 'product', 'ok']]);
  });
  test('an id field needs no quoting', () => {
    expect(grade("var q = 'in(genome_id,(' + ids.join(',') + '))';")).toEqual([['in', 'genome_id', 'ok-id']]);
  });
  test('a field name held in a variable cannot be graded and is marked for review', () => {
    expect(grade("var q = 'eq(' + field + ',' + encodeURIComponent(v) + ')';")[0][2]).toBe('review');
  });
  test('an operator computed from a condition is still seen', () => {
    expect(grade("var q = `${neg ? 'ne' : 'eq'}(${col},${encodeURIComponent(v)})`;").length).toBe(1);
  });
  test('quotes written inside the encoder call count as quoting but not as strict encoding', () => {
    const s = scanSource("var q = 'eq(product,' + encodeURIComponent('\"' + label + '\"') + ')';", 'x.js').sites[0];
    expect(s.quoted).toBe(true);
    expect(s.grade).toBe('flag');
  });
  test('a variable assigned only from rqlValue is graded strict, one step deep', () => {
    expect(grade("var kw = rqlValue.keyword(t); var q = 'keyword(' + kw + ')';")).toEqual([['keyword', '', 'ok']]);
    expect(grade("var a = rqlValue(x); var q = 'in(product,(' + a.join(',') + '))';")[0][2]).toBe('ok');
    expect(grade("var l = ids.map(rqlValue.encode); var q = 'in(' + f + ',(' + l[0] + '))';")[0][2]).toBe('ok');
  });
  test('but not when any assignment to it is something else', () => {
    expect(grade("var kw = rqlValue.keyword(t); kw = raw; var q = 'keyword(' + kw + ')';")[0][2]).toBe('review');
    expect(grade("var kw = raw; var q = 'keyword(' + kw + ')';")[0][2]).toBe('review');
  });
  test('an empty string start does not spoil it', () => {
    expect(grade("var v = ''; v = rqlValue(t); var q = 'eq(product,' + v + ')';")[0][2]).toBe('ok');
  });
  test('a site a human reviewed is accepted only with a reason, on its line or the line above', () => {
    expect(grade("// rql-reviewed: a constant\nvar q = 'eq(product,' + c + ')';")[0][2]).toBe('ok-reviewed');
    expect(grade("var q = 'eq(product,' + c + ')'; // rql-reviewed: a constant")[0][2]).toBe('ok-reviewed');
    expect(grade("// rql-reviewed:\nvar q = 'eq(product,' + c + ')';")[0][2]).toBe('review');
    expect(grade("var q = 'eq(product,' + c + ')';\n\n// rql-reviewed: too far away")[0][2]).toBe('review');
  });
  test('a misspelt operator is reported', () => {
    expect(scanSource('var q = `betweeen(genome_length,${a},${b})`;', 'x.js').unknownOperators.map((u) => u.operator)).toEqual(['betweeen']);
  });
  test('a real operator is not', () => {
    expect(scanSource('var q = `between(genome_length,${a},${b})`;', 'x.js').unknownOperators).toEqual([]);
  });
});

describe('the client code', () => {
  test('every client file parses', () => {
    expect(result.parseErrors).toEqual([]);
  });

  test('no operator name the API does not know (this is how `betweeen(` was found)', () => {
    const seen = {};
    for (const u of result.unknownOperators) seen[u.file + ' | ' + u.operator] = (seen[u.file + ' | ' + u.operator] || 0) + 1;
    expect(seen).toEqual(baseline.unknownOperators);
  });

  test('no new site builds RQL from a value that is not quoted and strictly encoded', () => {
    const now = counts(needsWork);
    const added = Object.keys(now).filter((k) => (now[k] || 0) > (baseline.sites[k] || 0));
    expect(added).toEqual([]);
  });

  test('sites that were fixed are removed from the baseline (node scripts/audit-rql-values.js --update-baseline)', () => {
    const now = counts(needsWork);
    const gone = Object.keys(baseline.sites).filter((k) => (now[k] || 0) < baseline.sites[k]);
    expect(gone).toEqual([]);
  });
});
