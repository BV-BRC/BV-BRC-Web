/* eslint-env jest */
const fs = require('fs');
const path = require('path');

/**
 * APPLY and numeric facets (Collection Year).
 *
 * APPLY called applyRange() on every numeric facet. With no min/max typed it
 * rebuilt the facet's list and emitted an empty filter for the category, which
 * erased the values the user had clicked, so APPLY left the page unfiltered.
 *
 * Runs the real FacetFilter.js with stand-ins for dojo; applyRange is called
 * on an object built from the widget's own prototype.
 */
const src = fs.readFileSync(path.join(__dirname, '..', 'FacetFilter.js'), 'utf8');
const emitted = [];
const props = (function () {
  let exported;
  // eslint-disable-next-line no-new-func
  new Function('define', src)(function (deps, factory) {
    const stub = (d) => {
      if (d === 'dojo/_base/declare') return (bases, p) => p;
      if (d === 'dojo/on') { const on = () => ({ remove() {} }); on.emit = (node, evt, payload) => emitted.push({ evt, payload }); return on; }
      if (d === 'dojo/dom-class') return { toggle() {}, add() {}, remove() {}, contains: () => false };
      if (d === 'dojo/debounce') return (fn) => fn;
      return {};
    };
    exported = factory.apply(null, deps.map(stub));
  });
  return exported;
}());

function makeFacet(min, max, extra) {
  emitted.length = 0;
  const f = Object.create(props);
  Object.assign(f, {
    type: 'numeric',
    category: 'collection_year',
    categoryNode: {},
    domNode: {},
    data: [{ value: '2022' }, { value: '2023' }, { value: '2024' }],
    originalData: null,
    facetRangeMin: { get: () => min },
    facetRangeMax: { get: () => max },
    setCalls: [],
    set(k, v) { this.setCalls.push([k, v]); }
  }, extra || {});
  return f;
}

describe('applyRange', () => {
  test('THE POINT: with nothing typed it does nothing, so clicked values are kept', () => {
    const f = makeFacet('', '');
    f.applyRange();
    expect(emitted).toEqual([]);           // no empty filter that would clear the selection
    expect(f.setCalls).toEqual([]);         // and the list (with its selected values) is not rebuilt
  });

  test('a typed range is committed: between() for both ends', () => {
    const f = makeFacet('2019', '2023');
    f.applyRange();
    expect(emitted.length).toBe(1);
    expect(emitted[0].evt).toBe('UpdateFilterCategory');
    expect(emitted[0].payload.category).toBe('collection_year');
    expect(emitted[0].payload.filter).toBe('between(collection_year,2019,2023)');
  });

  test('one end typed gives an open between(), inclusive before and after the API fixes gt/lt', () => {
    let f = makeFacet('2019', '');
    f.applyRange();
    expect(emitted[0].payload.filter).toBe('between(collection_year,2019,*)');
    f = makeFacet('', '2023');
    f.applyRange();
    expect(emitted[0].payload.filter).toBe('between(collection_year,*,2023)');
  });

  test('a range committed earlier and then cleared is cleared on the next APPLY', () => {
    const min = { v: '2019' };
    const f = makeFacet('', '', { facetRangeMin: { get: () => min.v }, facetRangeMax: { get: () => '' } });
    f.applyRange();
    expect(f._rangeApplied).toBe(true);
    min.v = '';
    emitted.length = 0;
    f.applyRange();
    expect(emitted.length).toBe(1);
    expect(emitted[0].payload.filter).toBe('');   // the committed range is dropped
    expect(f._rangeApplied).toBe(false);
  });

  test('non-numeric facets are not touched', () => {
    const f = makeFacet('', '', { type: 'str' });
    f.applyRange();
    expect(emitted).toEqual([]);
  });
});
