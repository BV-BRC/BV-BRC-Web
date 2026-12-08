/* eslint-env jest */
const fs = require('fs');
const path = require('path');

/**
 * Genome filter-panel fields. annotation_method (LowVan, VIGOR4, GenBank, ...)
 * must be offered as a facet on the genome collection, next to genome quality.
 */
const src = fs.readFileSync(path.join(__dirname, '..', 'AdvancedSearchFields.js'), 'utf8');
let fields;
// eslint-disable-next-line no-new-func
new Function('define', src)(function (deps, factory) { fields = factory(); });

describe('AdvancedSearchFields.genome', () => {
  const genome = fields.genome;
  const facets = genome.filter((f) => f.facet && !f.facet_hidden).map((f) => f.field);

  test('THE POINT: annotation_method is a visible facet, searchable, and listed once', () => {
    const entries = genome.filter((f) => f.field === 'annotation_method');
    expect(entries.length).toBe(1);
    expect(entries[0]).toMatchObject({ type: 'str', facet: true, facet_hidden: false, search: true });
  });

  test('it sits right after genome quality in the filter panel', () => {
    expect(facets.indexOf('annotation_method')).toBe(facets.indexOf('genome_quality') + 1);
  });

  test('it is not added to the other collections (it is a genome field)', () => {
    Object.keys(fields).filter((k) => k !== 'genome').forEach((k) => {
      expect(fields[k].some((f) => f.field === 'annotation_method')).toBe(false);
    });
  });
});
