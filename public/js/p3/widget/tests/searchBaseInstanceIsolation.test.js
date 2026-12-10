/* eslint-env jest */

'use strict';

const fs = require('fs');
const path = require('path');

function loadSearchBase() {
  const createRow = jest.fn(({ index }) => {
    const condition = {
      op: 'AND', column: 'host_name', type: 'str', value: ''
    };
    return { index, condition, getValues: () => condition };
  });
  const dependencies = {
    'dojo/_base/declare': (_bases, methods) => {
      function SearchForm() {
        if (Object.hasOwn(methods, 'constructor')) methods.constructor.call(this);
        this.postCreate();
      }
      SearchForm.prototype = Object.assign(Object.create({ inherited() {} }), methods);
      return SearchForm;
    },
    'dojo/_base/lang': { hitch: (scope, method) => scope[method].bind(scope) },
    'dojo/on': () => {},
    'dojo/dom-construct': { place: () => {} },
    './TextInputEncoder': encodeURIComponent,
    '../AdvancedSearchFields': { genome: [{ field: 'host_name', type: 'str', search: true }] },
    '../AdvancedSearchRowForm': createRow
  };
  const source = fs.readFileSync(path.join(__dirname, '../search/SearchBase.js'), 'utf8');
  let SearchBase;
  // eslint-disable-next-line no-new-func
  new Function('define', source)((names, factory) => {
    SearchBase = factory(...names.map(name => dependencies[name]));
  });
  SearchBase.prototype.dataKey = 'genome';
  return { SearchBase, createRow };
}

test('new search forms start with their own criteria and row index', () => {
  const { SearchBase, createRow } = loadSearchBase();
  const first = new SearchBase();
  createRow.mock.results[0].value.condition.value = 'Human';
  first.createAdvancedSearchRow();
  createRow.mock.results[1].value.condition.value = 'Non-human';

  const second = new SearchBase();
  createRow.mock.results[2].value.condition.value = 'Fixture';

  expect(second.buildQuery()).toBe('eq(host_name,Fixture)');
  expect(first.buildQuery()).toBe('eq(host_name,Human)&eq(host_name,Non-human)');

  second.createAdvancedSearchRow();
  expect(createRow.mock.calls.map(([options]) => options.index)).toEqual([0, 1, 0, 1]);
  expect(first.buildQuery()).toBe('eq(host_name,Human)&eq(host_name,Non-human)');
});
