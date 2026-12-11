/* eslint-env jest */
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'rqlValue.js'), 'utf8');
let rqlValue;
// eslint-disable-next-line no-new-func
new Function('define', src)(function (deps, factory) { rqlValue = factory(); });

// Python's urllib.parse.quote(s, safe='-_.~') is the reference behaviour in RQL_VALUES.md section 2.
function pythonQuote(s) {
  let out = '';
  for (const b of Buffer.from(s, 'utf8')) {
    const c = String.fromCharCode(b);
    out += /[A-Za-z0-9\-_.~]/.test(c) ? c : '%' + b.toString(16).toUpperCase().padStart(2, '0');
  }
  return out;
}

describe('rqlValue', () => {
  test("the doc's worked example, byte for byte", () => {
    expect('and(eq(genome_id,83332.12),eq(product,' + rqlValue('Enoyl-CoA hydratase (EC 4.2.1.17)') + '))')
      .toBe('and(eq(genome_id,83332.12),eq(product,%22Enoyl-CoA%20hydratase%20%28EC%204.2.1.17%29%22))');
  });

  test('THE POINT: ( ) \' ! * are encoded, which encodeURIComponent leaves bare', () => {
    expect(encodeURIComponent("a(b)'c!d*e")).toBe("a(b)'c!d*e");
    expect(rqlValue("a(b)'c!d*e")).toBe('%22a%28b%29%27c%21d%2Ae%22');
  });

  test('matches the reference encoder on every printable ASCII character and some non-ASCII', () => {
    let all = '';
    for (let c = 32; c < 127; c++) all += String.fromCharCode(c);
    for (const s of [all, 'Côte d\'Ivoire', '株式会社', 'a;b,c/d+e:f&g<h>i=j"k%l', 'periplasmic => Ivy']) {
      expect(rqlValue(s)).toBe('%22' + pythonQuote(s) + '%22');
    }
  });

  test('only unreserved characters survive unencoded', () => {
    expect(/^%22[A-Za-z0-9\-_.~%]*%22$/.test(rqlValue('x y(z)\'!*,;/+:&<>="%'))).toBe(true);
  });

  test('a plus is %2B and a percent is %25 (a form decode would otherwise eat them)', () => {
    expect(rqlValue('H+ antiporter 100%')).toBe('%22H%2B%20antiporter%20100%25%22');
  });

  test('numbers are stringified', () => {
    expect(rqlValue(5000)).toBe('%225000%22');
  });

  test('list builds from encoded values; the list syntax stays bare', () => {
    expect('in(segment,' + rqlValue.list(['M; medium', 'S RNA', 'L; large']) + ')')
      .toBe('in(segment,(%22M%3B%20medium%22,%22S%20RNA%22,%22L%3B%20large%22))');
  });

  test('a comma inside a value is %2C, so it cannot split the list', () => {
    expect(rqlValue.list(['a,b', 'c'])).toBe('(%22a%2Cb%22,%22c%22)');
  });

  test('encode() is the same encoder without the quotes', () => {
    expect(rqlValue.encode("it's (x)")).toBe('it%27s%20%28x%29');
  });
});

describe('rqlValue.words: the explicit form of an unquoted multi-word eq()', () => {
  test('one word is a single quoted eq()', () => {
    expect(rqlValue.words('gene', 'lacZ')).toBe('eq(gene,%22lacZ%22)');
  });

  test('THE POINT: several words are ANDed one by one, strictly encoded; parentheses and dots survive', () => {
    expect(rqlValue.words('product', 'Enoyl-CoA hydratase (EC 4.2.1.17)'))
      .toBe('and(eq(product,%22Enoyl-CoA%22),eq(product,%22hydratase%22),eq(product,%22%28EC%22),eq(product,%224.2.1.17%29%22))');
  });

  test("an apostrophe, ampersand and percent in a word are encoded", () => {
    expect(rqlValue.words('genome_name', "O'Brien 100% & co")).toBe(
      'and(eq(genome_name,%22O%27Brien%22),eq(genome_name,%22100%25%22),eq(genome_name,%22co%22))');
  });

  test('a word with no letter or digit is dropped; if none is left the text is searched as a phrase', () => {
    expect(rqlValue.words('product', 'kinase - &')).toBe('eq(product,%22kinase%22)');
    expect(rqlValue.words('product', ' - ')).toBe('eq(product,%22-%22)');
    expect(rqlValue.words('product', '   ')).toBe('eq(product,%22%22)');
  });

  test('extra white space is ignored', () => {
    expect(rqlValue.words('gene', '  a   b ')).toBe('and(eq(gene,%22a%22),eq(gene,%22b%22))');
  });
});

describe('rqlValue.keyword: a keyword box as Lucene-safe text, strictly encoded', () => {
  const k = (s) => decodeURIComponent(rqlValue.keyword(s));

  test('plain words and the characters that are data are kept', () => {
    expect(k('kinase protein')).toBe('kinase protein');
    expect(k('EC 2.7.1.1')).toBe('EC 2.7.1.1');
    expect(k('fig|83332.12.peg.1')).toBe('fig|83332.12.peg.1');
    expect(k('A/Texas/37/2024')).toBe('A/Texas/37/2024');
    expect(k("O'Brien & Sons")).toBe("O'Brien Sons");   // a lone & is an operator word and is dropped
    expect(k("Johnson&Johnson 100%")).toBe("Johnson&Johnson 100%");
  });

  test('THE POINT: the output is strictly encoded', () => {
    expect(rqlValue.keyword("O'Brien (x)")).toBe('O%27Brien%20%28x%29');
    expect(rqlValue.keyword('100%')).toBe('100%25');
  });

  test('Lucene syntax that the API would reject is replaced, not passed on', () => {
    expect(k('[x] {y} a:b c~ d^2 e* who?')).toBe('x y a b c d 2 e who');
  });

  test('balanced parentheses are kept, unbalanced ones are removed', () => {
    expect(k('kinase (EC 2.7.1.1)')).toBe('kinase (EC 2.7.1.1)');
    expect(k('kinase (EC')).toBe('kinase EC');
    expect(k('kinase EC)')).toBe('kinase EC');
    expect(k(')a(')).toBe('a');
  });

  test('a quoted phrase is kept; an unbalanced quote is removed', () => {
    expect(k('"kinase protein" EC')).toBe('"kinase protein" EC');
    expect(k('"kinase')).toBe('kinase');
  });

  test('leading operators, operator-only words and a dangling AND / OR / NOT are dropped', () => {
    expect(k('-kinase +protein !x /y')).toBe('kinase protein x y');
    expect(k('kinase - & protein')).toBe('kinase protein');
    expect(k('AND kinase OR')).toBe('kinase');
    expect(k('kinase AND protein')).toBe('kinase AND protein');
    expect(k('NOT')).toBe('');
  });

  test('nothing left gives an empty string, so the caller can leave keyword() out', () => {
    expect(rqlValue.keyword('')).toBe('');
    expect(rqlValue.keyword('  ()[] ')).toBe('');
    expect(rqlValue.keyword('- &')).toBe('');
    expect(rqlValue.keyword('( ) (())')).toBe('');
    expect(k('kinase ()')).toBe('kinase');
  });

  test('non-ASCII text is kept', () => {
    expect(rqlValue.keyword('株式')).toBe('%E6%A0%AA%E5%BC%8F');
  });
});

describe('rqlValue.keyword with { wildcards: true }: boxes where * and ? have always been wildcards', () => {
  const k = (s) => decodeURIComponent(rqlValue.keyword(s, { wildcards: true }));

  test('* and ? are kept, and go out as %2A and %3F', () => {
    expect(k('kinas* c?li')).toBe('kinas* c?li');
    expect(rqlValue.keyword('kinas*', { wildcards: true })).toBe('kinas%2A');
  });

  test('a lone * is kept; without the option it is dropped', () => {
    expect(rqlValue.keyword('*', { wildcards: true })).toBe('%2A');
    expect(rqlValue.keyword('*')).toBe('');
  });

  test('the rest of the clean-up is unchanged', () => {
    expect(k('[x] a:b c~ *z')).toBe('x a b c *z');
    expect(k('kinase (EC')).toBe('kinase EC');
  });
});

describe('rqlValue.pattern: a wildcard pattern the user asked for (RQL_VALUES.md A5)', () => {
  test('wildcards become %2A and %3F, unquoted; the rest is strictly encoded', () => {
    expect(rqlValue.pattern('*RNA')).toBe('%2ARNA');
    expect(rqlValue.pattern('lyase*', { fieldType: 'string_ci' })).toBe('lyase%2A');
    expect(rqlValue.pattern('?RNA')).toBe('%3FRNA');
    expect(rqlValue.pattern('*Esch*coli*', { fieldType: 'string_ci' })).toBe('%2AEsch%2Acoli%2A');
  });

  test('on a string field punctuation is fine and is encoded: a whole-value match', () => {
    expect(rqlValue.pattern('PATRIC.83332.12.NC_000962.CDS.1*', { fieldType: 'string' })).toBe('PATRIC.83332.12.NC_000962.CDS.1%2A');
    expect(rqlValue.pattern("AF-A0(x)'*", { fieldType: 'string' })).toBe('AF-A0%28x%29%27%2A');
  });

  test('THE POINT: it refuses what would silently match nothing', () => {
    expect(() => rqlValue.pattern('plain')).toThrow(/no \* or \?/);
    expect(() => rqlValue.pattern('Histidine ammonia-lyase*')).toThrow(/white space/);
    expect(() => rqlValue.pattern('ammonia-lyase*', { fieldType: 'string_ci' })).toThrow(/punctuation/);
    expect(() => rqlValue.pattern('(x)*', { fieldType: 'string_ci' })).toThrow(/punctuation/);
  });

  test('non-ASCII letters are allowed on a string_ci field', () => {
    expect(rqlValue.pattern('*Côte*', { fieldType: 'string_ci' })).toBe('%2AC%C3%B4te%2A');
  });
});
