/* eslint-env jest */
/**
 * util/searchToQuery*.js turn the search-box text into RQL. The text is user data, so every term goes out strictly
 * encoded (RQL_VALUES.md rule A2): encodeURIComponent leaves ! ' ( ) * bare.
 */
const fs = require('fs');
const path = require('path');
const { lint } = require('../../../../../lib/rqlLint');

function loadAmd(file) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  let out;
  // eslint-disable-next-line no-new-func
  new Function('define', src)(function (deps, factory) { out = factory.apply(null, deps.map((d) => (d === './rqlValue' ? loadAmd('rqlValue.js') : undefined))); });
  return out;
}

const VARIANTS = ['searchToQuery', 'searchToQueryWithOr', 'searchToQueryWithQuoteAnd', 'searchToQueryWithQuoteOr'];
const parse = Object.fromEntries(VARIANTS.map((v) => [v, loadAmd(v + '.js')]));

describe.each(VARIANTS)('%s', (name) => {
  const q = parse[name];

  test("THE POINT: ' ! * ? ( ) & % + in a term are encoded, never bare", () => {
    const out = q("a'b c!d e*f g?h i&j k%l m+n");
    expect(out).not.toMatch(/['!?]/);
    expect(out).toContain('a%27b');
    expect(out).toContain('c%21d');
    expect(out).toContain('e%2Af');
    expect(out).toContain('g%3Fh');
    expect(out).toContain('i%26j');
    expect(out).toContain('k%25l');
    expect(out).toContain('m%2Bn');
    expect(lint(out)).toEqual([]);
  });

  test('a field:value term has its value strictly encoded', () => {
    expect(q("product:O'Brien")).toContain("eq(product,O%27Brien)");
    expect(q('NOT product:x')).toBe('ne(product,x)');
  });

  test("alternatives written with OR keep every term encoded", () => {
    const out = q("host_name:a'b OR c!d");
    expect(out).toContain('a%27b');
    expect(out).toContain('c%21d');
    expect(out).not.toMatch(/['!]/);
    expect(lint(out)).toEqual([]);
  });

  test('a quoted phrase keeps its quotes, encoded', () => {
    const out = q('"Bird\'s foot"');
    expect(out).toContain('%22Bird%27s%20foot%22');
    expect(out).not.toContain("'");
  });

  test('plain input gives exactly what the original encoder gave', () => {
    // captured from the code before strict encoding; nothing in these needs encoding beyond what encodeURIComponent did
    for (const input of Object.keys(PLAIN[name])) expect(q(input)).toBe(PLAIN[name][input]);
  });
});

const PLAIN = {
  "searchToQuery": {
    "hemagglutinin H5": "and(keyword(hemagglutinin),keyword(H5))",
    "swine OR avian": "or(keyword(swine),keyword(avian))",
    "neuraminidase NOT H1N1": "and(keyword(neuraminidase),not(keyword(H1N1)))",
    "\"EC 3.2.1.1\"": "keyword(%22EC%203.2.1.1%22)",
    "host_name:chicken": "eq(host_name,chicken)",
    "NOT product:kinase": "ne(product,kinase)",
    "a OR b OR c": "or(keyword(a),keyword(b),keyword(c))",
    "kinase AND protein": "and(keyword(kinase),keyword(protein))",
    "E. coli K-12": "and(keyword(E.),keyword(coli),keyword(K-12))",
    "\"amylase\" kinase": "and(keyword(%22amylase%22),keyword(kinase))",
    "x": "keyword(x)"
  },
  "searchToQueryWithOr": {
    "hemagglutinin H5": "or(keyword(hemagglutinin),keyword(H5))",
    "swine OR avian": "or(keyword(swine),keyword(avian))",
    "neuraminidase NOT H1N1": "or(keyword(neuraminidase),not(keyword(H1N1)))",
    "\"EC 3.2.1.1\"": "keyword(%22EC%203.2.1.1%22)",
    "host_name:chicken": "eq(host_name,chicken)",
    "NOT product:kinase": "ne(product,kinase)",
    "a OR b OR c": "or(keyword(a),keyword(b),keyword(c))",
    "kinase AND protein": "or(keyword(kinase),keyword(protein))",
    "E. coli K-12": "or(keyword(E.),keyword(coli),keyword(K-12))",
    "\"amylase\" kinase": "or(keyword(%22amylase%22),keyword(kinase))",
    "x": "keyword(x)"
  },
  "searchToQueryWithQuoteAnd": {
    "hemagglutinin H5": "and(keyword(%22hemagglutinin%22),keyword(%22H5%22))",
    "swine OR avian": "or(keyword(%22swine%22),keyword(%22avian%22))",
    "neuraminidase NOT H1N1": "and(keyword(%22neuraminidase%22),not(keyword(%22H1N1%22)))",
    "\"EC 3.2.1.1\"": "keyword(%22EC%203.2.1.1%22)",
    "host_name:chicken": "eq(host_name,chicken)",
    "NOT product:kinase": "ne(product,kinase)",
    "a OR b OR c": "or(keyword(%22a%22),keyword(%22b%22),keyword(%22c%22))",
    "kinase AND protein": "and(keyword(%22kinase%22),keyword(%22protein%22))",
    "E. coli K-12": "and(keyword(%22E.%22),keyword(%22coli%22),keyword(%22K-12%22))",
    "\"amylase\" kinase": "and(keyword(%22amylase%22),keyword(%22kinase%22))",
    "x": "keyword(%22x%22)"
  },
  "searchToQueryWithQuoteOr": {
    "hemagglutinin H5": "or(keyword(%22hemagglutinin%22),keyword(%22H5%22))",
    "swine OR avian": "or(keyword(%22swine%22),keyword(%22avian%22))",
    "neuraminidase NOT H1N1": "or(keyword(%22neuraminidase%22),not(keyword(%22H1N1%22)))",
    "\"EC 3.2.1.1\"": "keyword(%22EC%203.2.1.1%22)",
    "host_name:chicken": "eq(host_name,chicken)",
    "NOT product:kinase": "ne(product,kinase)",
    "a OR b OR c": "or(keyword(%22a%22),keyword(%22b%22),keyword(%22c%22))",
    "kinase AND protein": "or(keyword(%22kinase%22),keyword(%22protein%22))",
    "E. coli K-12": "or(keyword(%22E.%22),keyword(%22coli%22),keyword(%22K-12%22))",
    "\"amylase\" kinase": "or(keyword(%22amylase%22),keyword(%22kinase%22))",
    "x": "keyword(%22x%22)"
  }
};
