/* eslint-env jest */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const parser = require('rql/parser');

const read = file => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
const declare = (bases, methods) => Object.assign({}, ...bases, methods);
const lang = {
  mixin: Object.assign,
  hitch: (self, callback) => callback.bind(self),
  delegate: promise => ({ then: promise.then.bind(promise) })
};
const join = 'eq(genome_id,*)&genome(';
const taxon = 'eq(taxon_lineage_ids,11320)';
const criterion = (op, column, value) => ({
  op, column, value, type: 'str'
});
const host = (op, value) => criterion(op, 'host_name', value);

function load(file, dependencies = {}, globals = {}) {
  let exported;
  const define = (names, factory) => { exported = factory(...names.map(name => dependencies[name])); };
  // eslint-disable-next-line no-new-func
  new Function('define', 'window', 'dojo', 'BVBRCClient', read(file))(
    define, globals.window, globals.dojo, globals.Client
  );
  return exported;
}

function makeSearch(publish) {
  const rqlValue = load('util/rqlValue.js');
  const base = load('widget/search/SearchBase.js', {
    'dojo/_base/declare': declare,
    'dojo/_base/lang': lang,
    'dojo/topic': { publish },
    'p3/util/rqlValue': rqlValue
  });
  const genome = load('widget/search/GenomeSearch.js', {
    'dojo/_base/declare': declare,
    './SearchBase': base,
    'p3/util/rqlValue': rqlValue
  });
  function withRows(form, rows) {
    return Object.assign({}, form, {
      _Searches: rows.map(condition => ({
        getValues: () => condition
      }))
    });
  }
  return {
    genome: rows => new Proxy(withRows(genome, rows), {
      get: (target, name) => name.endsWith('Node')
        ? { get: () => name === 'pathogenGroupNode' ? '11320' : '' }
        : target[name]
    }),
    shared: rows => withRows(base, rows)
  };
}

describe('Genome Search Additional Criteria', () => {
  const search = makeSearch();

  test('groups consecutive alternatives and skips empty rows', () => {
    const query = search.genome([
      host('AND', ''), host('OR', 'Human'), host('AND', '  '),
      host('OR', 'Non-human'), host('OR', 'Avian'), host('OR', '')
    ]).buildQuery();
    expect(query).toBe(join + taxon + ',or(eq(host_name,%22Human%22),eq(host_name,%22Non-human%22),eq(host_name,%22Avian%22)))');
  });

  test('keeps AND and NOT outside an adjacent OR group', () => {
    const query = search.genome([
      host('AND', 'Human'), host('OR', 'Non-human'), criterion('AND', 'isolation_country', 'USA'),
      criterion('NOT', 'genome_status', 'Deprecated'), host('OR', 'Avian'), host('OR', 'Fish')
    ]).buildQuery();
    expect(query).toBe(join + taxon + ',or(eq(host_name,%22Human%22),eq(host_name,%22Non-human%22)),'
      + 'eq(isolation_country,%22USA%22),ne(genome_status,%22Deprecated%22),or(eq(host_name,%22Avian%22),eq(host_name,%22Fish%22)))');
  });

  test('keeps a strictly encoded multiword row together inside an OR with an exclusion and inclusive bounds', () => {
    const query = search.genome([
      host('AND', "Bird's (farm)&yard"), host('OR', 'Human'),
      criterion('NOT', 'host_name', 'Other place'),
      {
        op: 'AND', column: 'genome_length', type: 'numeric', from: '5', to: ''
      },
      {
        op: 'AND', column: 'genome_length', type: 'numeric', from: '', to: '10'
      }
    ]).buildQuery();
    expect(query).toBe(join + taxon
      + ',or(and(eq(host_name,%22Bird%27s%22),eq(host_name,%22%28farm%29%26yard%22)),eq(host_name,%22Human%22)),'
      + 'ne(host_name,%22Other%20place%22),between(genome_length,5,*),between(genome_length,*,10))');
  });

  test('keeps AND-only and the default shared serialization', () => {
    const rows = [host('AND', 'Human'), host('AND', 'Non-human Mammal')];
    expect(search.genome(rows).buildQuery()).toBe(join + taxon + ',eq(host_name,%22Human%22),and(eq(host_name,%22Non-human%22),eq(host_name,%22Mammal%22)))');
    expect(search.shared([rows[0], host('OR', rows[1].value)]).buildQuery())
      .toBe('eq(host_name,%22Human%22)&or(and(eq(host_name,%22Non-human%22),eq(host_name,%22Mammal%22)))');
  });
});

test('passes the submitted Host name OR through the viewer route into both data requests', async () => {
  const endpoint = 'http://localhost/api';
  const browser = {
    App: { dataAPI: endpoint, dataServiceURL: endpoint },
    history: { pushState: jest.fn() },
    document: {}
  };
  const fetch = jest.fn(async () => ({
    ok: true,
    headers: { get: () => 'items 0-0/2' },
    json: async () => [{}]
  }));
  const clientModule = { exports: {} };
  const sdk = read('../bvbrc_js_client/dist/bvbrc_client.js');
  vm.runInNewContext(sdk, { module: clientModule, exports: clientModule.exports, global: { fetch } });
  const dateQuery = load('util/dateRangeWithinQuery.js');
  const datePattern = load('util/fullCollectionDatePattern.js');
  const dateUrl = load('util/fullCollectionDateUrl.js', {
    './fullCollectionDatePattern': datePattern,
    './rqlValue': load('util/rqlValue.js')
  });
  const client = load('DataAPI.js', { './util/dateRangeWithinQuery': dateQuery }, {
    Client: clientModule.exports
  });
  client.init(endpoint);

  const post = jest.fn(() => Object.assign(Promise.resolve([{}, {}]), {
    ioArgs: { xhr: { getResponseHeader: () => 'items 0-1/2' } }
  }));
  const store = load('store/P3JsonRest.js', {
    'dojo/_base/declare': declare,
    'dojo/_base/lang': lang,
    'dojo/store/util/QueryResults': rows => rows,
    '../util/dateRangeWithinQuery': dateQuery,
    '../util/retryRequest': request => request(),
    '../auth/authHeaders': () => '',
    './cursorPaging': load('store/cursorPaging.js')
  }, { window: browser, dojo: { rawXhrPost: post } });
  const genomeStore = load('store/GenomeJsonRest.js', {
    'dojo/_base/declare': declare,
    './P3JsonRest': store
  });
  genomeStore.descendingPrefix = '-';
  genomeStore.constructor({});
  const english = load('util/QueryToEnglish.js', {
    'rql/parser': parser,
    './fullCollectionDatePattern': datePattern
  });
  const breadcrumb = [];
  const viewer = load('widget/viewer/GenomeList.js', {
    'dojo/_base/declare': declare,
    'dojo/_base/lang': lang,
    'dojo/dom-construct': { empty: () => {}, create: (_tag, props) => breadcrumb.push(props.innerHTML) },
    '../../util/QueryToEnglish': english,
    '../../util/dateRangeWithinQuery': dateQuery,
    '../../util/genomeKingdom': { detect: async () => ({}) },
    '../../util/genomeContextQuery': load('util/genomeContextQuery.js'),
    '../../DataAPI': client
  }, { window: browser });

  // Load the real route registration and URL reader without starting unrelated UI.
  const app = read('app/p3app.js');
  const stateReader = app.slice(app.indexOf('      function getState('), app.indexOf('      function populateState('));
  const registration = app.slice(app.indexOf("      Router.register('/view(/.*)'"), app.indexOf("      Router.register('/outbreaks(/.*)'"));
  const router = load('router.js', {
    'dojo/_base/declare': (bases, methods) => () => declare(bases, methods),
    './util/fullCollectionDateUrl': dateUrl
  }, { window: browser });
  router._routes = [];
  router._routeIndex = {};
  router._started = true;
  router.register = (_pattern, callback) => router._registerRoute(/^\/view(\/.*)$/, callback);
  const documentStub = {
    createElement: () => ({
      set href(url) { this.url = new URL(url, 'http://localhost'); },
      get pathname() { return this.url.pathname; },
      get search() { return this.url.search; },
      get hash() { return this.url.hash; }
    })
  };
  const container = read('widget/GridContainer.js');
  const buildQueryStart = container.indexOf('    buildQuery: function');
  const buildQueryEnd = container.indexOf('    createFilterPanel:', buildQueryStart);
  // eslint-disable-next-line no-new-func
  const grid = new Function('return ({' + container.slice(buildQueryStart, buildQueryEnd) + '});')();
  let results;
  viewer.inherited = () => {};
  viewer._set = (key, value) => { viewer[key] = value; };
  viewer.set = (_key, value) => viewer.onSetQuery('query', '', value);
  viewer.genomes = {
    dataModel: 'genome',
    set: (_key, state) => {
      const query = grid.buildQuery.call({ state });
      results = genomeStore.query(query, { sort: [{ attribute: 'date_inserted', descending: true }] });
    }
  };
  const navigate = state => {
    expect(state.widgetClass).toBe('p3/widget/viewer/GenomeList');
    viewer.state = state;
    viewer.onSetState('state', null, state);
  };
  // eslint-disable-next-line no-new-func
  new Function('document', 'window', 'Router', 'fullCollectionDateUrl', 'rqlHashFilter', '_self', 'console', stateReader + registration)(
    documentStub, browser, router, dateUrl, load('util/rqlHashFilter.js'), { navigate }, { log: () => {} }
  );
  const search = makeSearch((_topic, data) => router.go(data.href));
  await search.genome([host('AND', 'Human'), host('OR', 'Non-human')])
    .onSubmit({ preventDefault: () => {}, stopPropagation: () => {} });

  const expected = join + taxon + ',or(eq(host_name,%22Human%22),eq(host_name,%22Non-human%22)))';
  expect(browser.history.pushState).toHaveBeenCalledWith(expect.any(Object), 'route', '/view/GenomeList/?' + expected + '#view_tab=genomes');
  expect(fetch).toHaveBeenCalledWith(endpoint + '/genome/?' + expected + '&limit(1,0)&select(genome_id)',
    expect.objectContaining({ method: 'GET' }));
  expect(post).toHaveBeenCalledWith(expect.objectContaining({
    url: endpoint + '/genome/',
    postData: expected + '&sort(-date_inserted)'
  }), true);
  expect(breadcrumb.join('')).toMatch(/Human.* OR .*Non-human/);
  await expect(results.total).resolves.toBe(2);
});
