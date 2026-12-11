/* eslint-env jest */
const fs = require('fs');
const path = require('path');

let normalize;
// eslint-disable-next-line no-new-func
new Function('define', fs.readFileSync(path.join(__dirname, '..', 'rqlHashFilter.js'), 'utf8'))((deps, factory) => { normalize = factory(); });

describe('rqlHashFilter', () => {
  test("THE POINT: a bare apostrophe left in a URL fragment by an older link is encoded", () => {
    expect(normalize('eq(host_common_name,%22Chilean%20Bird\'s-foot%20Trefoil%22)')).toBe('eq(host_common_name,%22Chilean%20Bird%27s-foot%20Trefoil%22)');
    expect(normalize("and(eq(isolation_country,%22Cote%20d'Ivoire%22),eq(x,O'Brien))")).toBe('and(eq(isolation_country,%22Cote%20d%27Ivoire%22),eq(x,O%27Brien))');
  });

  test('a link already written with %27 is untouched, and so is everything that is RQL syntax', () => {
    const ok = 'and(eq(a,%22Bird%27s%22),between(genome_length,4000000,*),in(b,(%22x%22,%22y%22)),keyword(a%21b))';
    expect(normalize(ok)).toBe(ok);
    expect(normalize('false')).toBe('false');
  });

  test('non-strings pass through', () => {
    expect(normalize(undefined)).toBeUndefined();
    expect(normalize(null)).toBeNull();
  });

  test('the router applies it to the filter in the fragment and to nothing else', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'p3app.js'), 'utf8');
    expect(src).toMatch(/'\.\.\/util\/rqlHashFilter'/);
    expect(src).toMatch(/hashParams\[tup\[0\]\] = tup\[0\] === 'filter' \? rqlHashFilter\(tup\[1\]\) : tup\[1\]/);
  });
});
