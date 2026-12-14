/* eslint-env jest */
/**
 * `limit(0)` asks the Data API for no rows. (Until the API fixed it, it returned the default 25 by mistake, and a
 * caller that read rows from a limit(0) request silently depended on that.) So every limit(0) in the client must be a
 * request that does NOT read rows: a facet or count, or a download check. A new one has to be added here on purpose,
 * with the reason.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', 'public', 'js', 'p3');
const ALLOWED = {
  'widget/search/InfluenzaSearch.js': 'host facet counts (reads facet_counts only)',
  'widget/search/IrdSequenceSearch.js': 'host facet counts (reads facet_counts only)',
  'util/DownloadExecutor.js': 'the pre-download check: the server validates the request and returns nothing'
};

function walk(dir, out) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'tests' && e.name !== 'node_modules' && e.name !== 'resources') walk(p, out); }
    else if (/\.(js|html)$/.test(e.name)) out.push(p);
  });
  return out;
}

test('limit(0) appears only where no rows are read', () => {
  const found = {};
  walk(ROOT, []).forEach((f) => {
    const src = fs.readFileSync(f, 'utf8');
    // a literal limit(0) in a query, not a comment about it
    const lines = src.split('\n').filter((l) => /limit\(0[,)]/.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l));
    if (lines.length) found[path.relative(ROOT, f)] = lines.length;
  });
  expect(Object.keys(found).sort()).toEqual(Object.keys(ALLOWED).sort());
});

test('the feature page UniProt lookup reads rows, so it asks for some', () => {
  const src = fs.readFileSync(path.join(ROOT, 'widget', 'FeatureOverview.js'), 'utf8');
  expect(src).toContain('select(uniprotkb_accession)&limit(25)');
  expect(src).not.toMatch(/select\(uniprotkb_accession\)&limit\(0\)/);
});
