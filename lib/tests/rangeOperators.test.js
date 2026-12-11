/* eslint-env jest */
/**
 * gt/ge/lt/le in client RQL.
 *
 * The Data API's brackets are swapped (gt behaves as >=, ge as >, lt as <=, le as <; PLAN-rql-range-operators.md) and
 * the API is being fixed. A client query that says gt(f,x) and MEANS "at least x" is correct today only because of the
 * swap, and breaks the day it is fixed. between(f,x,*) / between(f,*,x) is inclusive before and after.
 *
 * So the client uses no gt/lt/ge/le for an inclusive bound. The few uses left are listed here with the reason; a new one
 * fails this test. If you mean "at least" write between(f,x,*); if you really mean "strictly greater", add it here with the
 * reason, and know it is wrong until the API fix is deployed.
 */
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const root = path.join(__dirname, '..', '..', 'public', 'js', 'p3');

const ALLOWED = {
  'widget/FeatureOverview.js': { count: 2, why: 'gt(start,..),lt(end,..): a +-5 kb window around a feature; an exact match at the edge is harmless' },
  'widget/GenomeNameSelector.js': { count: 1, why: 'lt(genome_length,limit): a size cap in a type-ahead; the boundary does not matter' },
  'widget/GridContainer.js': { count: 1, why: 'gt(collection_latitude,-91): every real latitude is above it' },
  'widget/TaxonomyTreeGridContainer.js': { count: 2, why: 'gt(genomes,0) means strictly more than zero genomes: wrong today (it includes zero), right after the API fix' },
  'widget/viewer/DataType.js': { count: 2, why: 'lt(completion_date, next year Jan 1): strictly before; wrong at the instant today, right after the API fix (viewer is dormant)' }
};

function listJs(dir, out) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) { if (!/^(tests|node_modules|release)$/.test(ent.name)) listJs(p, out); } else if (ent.name.endsWith('.js')) out.push(p);
  }
  return out;
}

// operator names inside string and template text only: comments and identifiers such as `lt(` in a variable name do not count
function uses(src) {
  let n = 0;
  (function visit(node) {
    if (!node || typeof node.type !== 'string') return;
    const text = node.type === 'Literal' && typeof node.value === 'string' ? node.value
      : node.type === 'TemplateElement' ? node.value.cooked : null;
    if (text) n += (text.match(/(^|[^A-Za-z_])(gt|lt|ge|le)\(/g) || []).length;
    Object.keys(node).forEach((k) => {
      if (k === 'loc') return;
      const c = node[k];
      if (Array.isArray(c)) c.forEach(visit); else if (c && typeof c.type === 'string') visit(c);
    });
  }(acorn.parse(src, { ecmaVersion: 'latest' })));
  return n;
}

const found = {};
for (const f of listJs(root, [])) {
  const n = uses(fs.readFileSync(f, 'utf8'));
  if (n) found[path.relative(root, f)] = n;
}

describe('range operators in client queries', () => {
  test('the scanner counts what it should', () => {
    expect(uses("var q = 'a&gt(x,' + v + ')'; // gt(commented,1)")).toBe(1);
    expect(uses('var q = `between(x,${v},*)`; var lt = 1; var s = "light(";')).toBe(0);
    expect(uses("var q = '&lt(a,1)&ge(b,2)&le(c,3)'")).toBe(3);
  });

  test('no gt/ge/lt/le outside the reviewed list: use between(f,x,*) or between(f,*,x) for an inclusive bound', () => {
    const unexpected = Object.keys(found).filter((f) => !ALLOWED[f]);
    expect(unexpected).toEqual([]);
  });

  test('the reviewed list is current: each file still has exactly that many', () => {
    const counts = {};
    Object.keys(ALLOWED).forEach((f) => { counts[f] = found[f] || 0; });
    const expected = {};
    Object.keys(ALLOWED).forEach((f) => { expected[f] = ALLOWED[f].count; });
    expect(counts).toEqual(expected);
  });
});
