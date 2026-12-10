/* eslint-env jest */
/**
 * FacetFilter: a click on a facet value builds eq(category,"value"). The value is data (host names, countries,
 * strains), so it can hold ( ) ' & , and must go out quoted and strictly encoded, or a value like
 * "Chilean Bird's-foot Trefoil" matched every record on one request and returned 400 on the next.
 * Runs the real widget source with stand-ins for Dojo (RQL_VALUES.md rules A1 and A2).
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
const emitted = [];

const proto = loadAmd('widget/FacetFilter.js', (d) => {
  if (d === 'dojo/_base/declare') return (bases, props) => props;
  if (d === '../util/rqlValue') return rqlValue;
  if (d === 'dojo/query') return (sel, ctx) => ({ forEach: (cb) => (ctx.nodes || []).forEach(cb) });
  if (d === 'dojo/dom-attr') return { get: (n, k) => n[k] };
  if (d === 'dojo/dom-class') return { add() {}, remove() {} };
  if (d === 'dojo/on') { const on = () => {}; on.emit = (n, name, evt) => emitted.push(evt); return on; }
  return {};
});

function panel(category, values) {
  const self = Object.create(proto);
  self.category = category;
  self.containerNode = { nodes: values.map((v) => ({ rel: v })) };
  self.categoryNode = {};
  self.domNode = {};
  self._set = () => {};
  return self;
}

function click(category, values) {
  const p = panel(category, values);
  p._refreshFilter();
  return p.filter;
}

describe('FacetFilter._refreshFilter', () => {
  test('THE POINT: an apostrophe is %27, never bare', () => {
    const f = click('host_common_name', ["Chilean Bird's-foot Trefoil"]);
    expect(f).toBe('eq(host_common_name,%22Chilean%20Bird%27s-foot%20Trefoil%22)');
    expect(f).not.toContain("'");
  });

  test('parentheses, ampersand, comma and percent in a value are encoded and the value stays quoted', () => {
    const f = click('isolation_country', ['United Kingdom (England, Wales & N. Ireland) 100%']);
    expect(f).toBe('eq(isolation_country,%22United%20Kingdom%20%28England%2C%20Wales%20%26%20N.%20Ireland%29%20100%25%22)');
    expect(lint(f)).toEqual([]);
  });

  test('several selected values are an or() of strictly encoded eq() clauses', () => {
    const f = click('host_common_name', ["Bird's-foot", 'Human']);
    expect(f).toBe('or(eq(host_common_name,%22Bird%27s-foot%22),eq(host_common_name,%22Human%22))');
    expect(lint(f)).toEqual([]);
  });

  test('a plain value is unchanged from before (quoted, spaces as %20)', () => {
    expect(click('genome_status', ['Complete'])).toBe('eq(genome_status,%22Complete%22)');
    expect(click('collection_year', ['2019'])).toBe('eq(collection_year,%222019%22)');
  });

  test('nothing selected is an empty filter', () => {
    expect(click('host_common_name', [])).toBe('');
  });

  test('the update event carries the same filter the panel keeps', () => {
    emitted.length = 0;
    const f = click('host_common_name', ["Bird's-foot"]);
    expect(emitted[emitted.length - 1].filter).toBe(f);
  });
});
