/* eslint-env jest */
/**
 * The type-ahead selectors search with a wildcard or a regular expression built from what a person is typing. The text is
 * cleaned for that kind of match and strictly encoded (RQL_VALUES.md A2, A5).
 */
const fs = require('fs');
const path = require('path');

function loadAmd(file) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  let out;
  // eslint-disable-next-line no-new-func
  new Function('define', src)(function (deps, factory) { out = factory.apply(null, deps.map((d) => (d === './rqlValue' ? loadAmd('rqlValue.js') : undefined))); });
  return out;
}
const S = loadAmd('selectorQuery.js');

describe('containsPattern (GenomeNameSelector: genome_name, string_ci)', () => {
  test('the words are joined, as the selector always did: Escherichia coli is *Escherichiacoli*', () => {
    expect(S.containsPattern('Escherichia coli')).toBe('%2AEscherichiacoli%2A');
    expect(S.containsPattern('*Escherichia coli*')).toBe('%2AEscherichiacoli%2A'); // what dijit's queryExpr hands over
  });

  test('THE POINT: punctuation the old blacklist missed no longer breaks it (E. coli was *E.coli*, which matches nothing)', () => {
    expect(S.containsPattern('E. coli')).toBe('%2AEcoli%2A');
    expect(S.containsPattern('K-12 / sub_str [x] {y} a\\b')).toBe('%2AK12substrxyab%2A');
  });

  test("( ) ' & , % ! # never reach the query", () => {
    expect(S.containsPattern("(x)'&,%!#")).toBe('%2Ax%2A');
  });

  test('non-ASCII letters are kept; nothing searchable gives an empty string', () => {
    expect(S.containsPattern('Côte')).toBe('%2AC%C3%B4te%2A');
    expect(S.containsPattern('  ')).toBe('');
    expect(S.containsPattern("!!'")).toBe('');
    expect(S.containsPattern('')).toBe('');
  });
});

describe('containsStringPattern (genome_id, searched alongside genome_name)', () => {
  test('THE POINT: an id keeps its punctuation, so 83332.12 still finds that genome', () => {
    expect(S.containsStringPattern('83332.12')).toBe('%2A83332.12%2A');
    expect(S.containsPattern('83332.12')).toBe('%2A8333212%2A'); // the name pattern drops it, which is why the id has its own
  });

  test('white space and wildcards go, everything else is encoded', () => {
    expect(S.containsStringPattern(' 83332 .12 ')).toBe('%2A83332.12%2A');
    expect(S.containsStringPattern('*83332*')).toBe('%2A83332%2A');
    expect(S.containsStringPattern("a(b)'")).toBe('%2Aa%28b%29%27%2A');
    expect(S.containsStringPattern('  ')).toBe('');
  });
});

describe('prefixPattern (StructureIdSelector: pdb_id, string)', () => {
  test('upper-cased, white space removed, a trailing * for the prefix', () => {
    expect(S.prefixPattern('1ab')).toBe('1AB%2A');
    expect(S.prefixPattern(' 1a b ')).toBe('1AB%2A');
  });

  test('punctuation is part of real ids (AF-A0...) and is kept, encoded', () => {
    expect(S.prefixPattern('af-a0')).toBe('AF-A0%2A');
    expect(S.prefixPattern("a(b)'")).toBe('A%28B%29%27%2A');
  });

  test('wildcards typed, or escaped by dijit with a backslash, are dropped: the trailing * is the prefix', () => {
    expect(S.prefixPattern('ab\\*')).toBe('AB%2A');
    expect(S.prefixPattern('a*b?c')).toBe('ABC%2A');
    expect(S.prefixPattern('*')).toBe('');
    expect(S.prefixPattern('')).toBe('');
  });
});

describe('exactId (TaxIDSelector)', () => {
  test('an id is unchanged; anything else is strictly encoded so it finds nothing instead of breaking the query', () => {
    expect(S.exactId('562')).toBe('562');
    expect(S.exactId(' 562 ')).toBe('562');
    expect(S.exactId('5 6)')).toBe('5%206%29');
    expect(S.exactId("a'b")).toBe('a%27b');
    expect(S.exactId('   ')).toBe('');
  });
});

describe('userValue (UserSelector: a regular expression on the user service)', () => {
  test('a prefix search stays a prefix search', () => {
    expect(S.userValue('re:%5eMac')).toBe('re:%5EMac');
  });

  test('THE POINT: regular-expression characters typed are literal (an unescaped ( or [ is a 500 from the user service)', () => {
    expect(S.userValue('re:%5eo(')).toBe('re:%5Eo%5C%28');
    expect(S.userValue('re:%5e[x]')).toBe('re:%5E%5C%5Bx%5C%5D');
    expect(S.userValue('re:%5eo.k+')).toBe('re:%5Eo%5C.k%5C%2B');
    expect(S.userValue('re:%5ea|b$')).toBe('re:%5Ea%5C%7Cb%5C%24');
  });

  test("an apostrophe or ampersand typed in a name is encoded; dijit's backslash before * ? is undone, then the character is escaped", () => {
    expect(S.userValue("re:%5eO'Brien")).toBe('re:%5EO%27Brien');
    expect(S.userValue('re:%5ea\\*')).toBe('re:%5Ea%5C%2A');
    expect(S.userValue('re:%5eFish & Chips')).toBe('re:%5EFish%20%26%20Chips');
  });

  test('a value that is not a regular expression is an exact lookup by id, only encoded', () => {
    expect(S.userValue('olson@patricbrc.org')).toBe('olson%40patricbrc.org');
  });
});
