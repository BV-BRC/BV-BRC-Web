/* eslint-env jest */
const fs = require('fs');
const path = require('path');

/**
 * FilterContainerActionBar's facet refresh, run on the real code with
 * stand-ins for Dojo and the API.
 */

const P3 = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(P3, 'widget/FilterContainerActionBar.js'), 'utf8');

function loadAmd(rel) {
  const src = fs.readFileSync(path.join(P3, rel), 'utf8');
  let exported;
  // eslint-disable-next-line no-new-func
  new Function('define', src)(function (deps, factory) {
    exported = factory.apply(null, deps.map((d) => (d === './rqlValue' ? loadAmd('util/rqlValue.js') : undefined)));
  });
  return exported;
}

const rqlValue = loadAmd('util/rqlValue.js');
const facetQuery = loadAmd('util/facetQuery.js');

function loadPanelProto() {
  global.window = global.window || {};
  window.App = window.App || {};
  let proto;
  // eslint-disable-next-line no-new-func
  new Function('define', SRC)(function (deps, factory) {
    const stubs = deps.map(function (d) {
      if (d === 'dojo/_base/declare') return (bases, props) => props;
      if (d === 'dojo/_base/lang') return { hitch: (obj, fn) => fn.bind(obj) };
      if (d === '../util/facetQuery') return facetQuery;
      if (d === '../util/rqlValue') return rqlValue;
      if (d === 'dojo/on') return () => {};
      return {};
    });
    proto = factory.apply(null, stubs);
  });
  return proto;
}

const proto = loadPanelProto();

/** A panel whose getFacets records requests and answers when told to. */
function makePanel(fields) {
  const pending = [];
  const widgets = {};
  fields.forEach((f) => { widgets[f] = { data: null, set: function (k, v) { this.data = v; } }; });
  const panel = Object.assign(Object.create(proto), {
    query: 'eq(taxon_lineage_ids,11320)',
    facetFields: fields,
    _filter: {},
    _ffWidgets: widgets,
    state: {},
    _clearFacetUnavailable: () => {},
    _set: function (k, v) { this[k] = v; },
    get: function (k) { return this[k]; },
    set: function (k, v) { if (k === 'query') this._setQueryAttr(v); else this[k] = v; },
    keywordSearch: { set: () => {}, domNode: {} },
    _ffValueButtons: {},
    getFacets: function (query, requested) {
      let resolve;
      const p = new Promise((r) => { resolve = r; });
      pending.push({ query: query.substr(1), fields: requested || fields, resolve });
      return p;
    }
  });
  /** Answer a request with one bucket per field, labelled with `tag`. */
  const answer = async (i, tag) => {
    const out = {};
    pending[i].fields.forEach((f) => { out[f] = [{ label: tag, value: tag, count: 1 }]; });
    pending[i].resolve(out);
    await new Promise((r) => { setTimeout(r, 0); });
  };
  return {
    panel, pending, widgets, answer
  };
}

const YEAR = 'eq(collection_year,%222019%22)';

describe('facet refresh after a selection', () => {
  test('THE POINT: the selected category is fetched without its own selection', async () => {
    const {
      panel, pending, widgets, answer
    } = makePanel(['collection_year', 'host_common_name']);
    panel._filter = { collection_year: YEAR };
    panel._refreshAllFacets();
    expect(pending.map((p) => [p.query, p.fields])).toEqual([
      ['and(eq(taxon_lineage_ids,11320),' + YEAR + ')', ['host_common_name']],
      ['eq(taxon_lineage_ids,11320)', ['collection_year']]
    ]);
    await answer(0, 'filtered');
    await answer(1, 'all-years');
    expect(widgets.collection_year.data[0].label).toBe('all-years');
    expect(widgets.host_common_name.data[0].label).toBe('filtered');
  });

  test('a slow response from an earlier click does not overwrite a later one', async () => {
    const { panel, widgets, answer } = makePanel(['collection_year']);
    panel._filter = { collection_year: YEAR };
    panel._refreshAllFacets(['a']);
    panel._refreshAllFacets(['b']);
    await answer(1, 'new');
    await answer(0, 'old');
    expect(widgets.collection_year.data[0].label).toBe('new');
  });

  test('the same refresh twice (click, then the URL catching up) is fetched once', () => {
    const { panel, pending } = makePanel(['collection_year']);
    panel._filter = { collection_year: YEAR };
    panel._refreshAllFacets();
    panel._refreshAllFacets();
    expect(pending).toHaveLength(1);
  });

  test('a failed request can be retried', async () => {
    const { panel, pending } = makePanel(['collection_year']);
    panel._refreshAllFacets();
    pending[0].resolve(new Error('503'));
    await new Promise((r) => { setTimeout(r, 0); });
    panel._refreshAllFacets();
    expect(pending).toHaveLength(2);
  });

  test('unfiltered counts from a new query do not overwrite a filtered round started after them', async () => {
    const { panel, widgets, answer } = makePanel(['host_common_name']);
    panel._setQueryAttr('eq(taxon_lineage_ids,2697049)');
    panel._filter = { collection_year: YEAR };
    panel._refreshAllFacets();
    await answer(1, 'filtered');
    await answer(0, 'unfiltered');
    expect(widgets.host_common_name.data[0].label).toBe('filtered');
  });
});

describe('a tab shown with a stale state, then given its real one', () => {
  // A viewer's tabs are created with the page-load state. The Sequences tab,
  // first shown after a Genomes-tab collection_year filter, built its
  // selections from that filter; the real state (no filter) did not clear
  // them, so the next segment click sent collection_year to genome_sequence.
  test('THE POINT: a state without a filter clears the selections', () => {
    const { panel } = makePanel(['segment']);
    panel._filter = { collection_year: ['eq(collection_year,%222020%22)'] };
    Object.keys(panel._ffWidgets).forEach((k) => { panel._ffWidgets[k].clearSelection = () => {}; });
    panel.state = { search: 'eq(genome_id,*)', hashParams: { view_tab: 'sequences' } };
    panel._refresh();
    expect(panel._filter).toEqual({});
    panel.state = { search: 'eq(genome_id,*)', hashParams: { view_tab: 'sequences', filter: 'false' } };
    panel._filter = { collection_year: ['x'] };
    panel._refresh();
    expect(panel._filter).toEqual({});
  });

  test('no query yet: no facet request, rather than one over the whole collection', () => {
    const { panel, pending } = makePanel(['segment']);
    panel.query = '';
    panel._filter = { collection_year: YEAR };
    panel._refreshAllFacets();
    expect(pending).toEqual([]);
  });
});

/**
 * The facet request reads only the facet counts, but limit(1) still returns one whole record. On genome_sequence that
 * record carries its `sequence`, so the request names one field to keep it small.
 */
describe('getFacets asks for one field, not a whole record', () => {
  function realGetFacets() {
    global.window = global.window || {};
    window.App = window.App || {};
    const urls = [];
    const xhrStub = (url) => { urls.push(url); return { then: () => ({}) }; };
    let p;
    // eslint-disable-next-line no-new-func
    new Function('define', SRC)(function (deps, factory) {
      p = factory.apply(null, deps.map((d) => {
        if (d === 'dojo/_base/declare') return (bases, props) => props;
        if (d === 'dojo/_base/lang') return { hitch: (o, f) => f.bind(o) };
        if (d === 'dojo/request') return xhrStub;
        if (d === '../util/PathJoin') return (...a) => a.join('/');
        if (d === '../util/dateRangeWithinQuery') return (q) => q;
        if (d === '../auth/authHeaders') return () => 'T';
        if (d === '../util/facetQuery') return facetQuery;
        if (d === '../util/rqlValue') return rqlValue;
        return {};
      }));
    });
    return { panel: Object.assign(Object.create(p), { apiServer: 'http://api', dataModel: 'genome_sequence' }), urls };
  }

  test('THE POINT: a select of the first facet field sits before limit(1)', () => {
    const { panel, urls } = realGetFacets();
    panel.getFacets('?eq(genome_id,*)', ['sequence_type', 'sequence_status']);
    expect(urls[0]).toContain('&select(sequence_type)&limit(1)&facet(');
  });

  test('a facet field given as an object is named by its field', () => {
    const { panel, urls } = realGetFacets();
    panel.getFacets('?eq(genome_id,*)', [{ field: 'plasmid' }, 'chromosome']);
    expect(urls[0]).toContain('&select(plasmid)&limit(1)&facet(');
  });
});
