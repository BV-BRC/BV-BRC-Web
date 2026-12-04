/* eslint-env jest */
const fs = require('fs');
const path = require('path');

/**
 * Genome table columns offered in Select Columns (and so in the download wizard's
 * column list, which is built from the grid's columns). annotation_method
 * (LowVan, VIGOR4, GenBank, ...) must be one of them, hidden until chosen.
 */
const src = fs.readFileSync(path.join(__dirname, '..', 'ColumnsGenome.js'), 'utf8');
let columns;
// eslint-disable-next-line no-new-func
new Function('define', src)(function (deps, factory) {
  columns = factory.apply(null, deps.map(() => ({ dateOnly: () => '', date: () => '', stringify: () => '' })));
});

describe('ColumnsGenome', () => {
  test('THE POINT: annotation_method is a column, hidden by default, in the Annotation group', () => {
    expect(columns.annotation_method).toMatchObject({
      label: 'Annotation Method',
      field: 'annotation_method',
      hidden: true,
      group: 'Annotation Statistics'
    });
  });

  test('no field is offered as a column twice (some older columns use name instead of field)', () => {
    const fields = Object.keys(columns).map((k) => columns[k].field).filter(Boolean);
    expect(fields.length).toBe(new Set(fields).size);
  });
});
