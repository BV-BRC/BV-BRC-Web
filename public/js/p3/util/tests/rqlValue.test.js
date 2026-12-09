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
