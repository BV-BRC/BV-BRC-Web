/* eslint-env jest */
const fs = require('fs');
const path = require('path');

/**
 * The infinite-scroll footer's "N loaded". Its counters are set by hooks that
 * _initScrollStatus installs at the end of startup, so a grid whose first
 * rows render before then never counts them: "Rows 1-7 of 7 · 0 loaded". The
 * rows actually drawn are a floor that needs no hook.
 *
 * Runs the real PageGrid.js and scrollStatus.js with stand-ins for Dojo.
 */

const dir = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');

function loadAmd(src, stubFor) {
  let exported;
  global.window = global.window || {};
  window.App = window.App || {};
  // eslint-disable-next-line no-new-func
  new Function('define', 'dojo', src)(function (deps, factory) {
    exported = factory.apply(null, deps.map(stubFor));
  }, {});
  return exported;
}

const scrollStatus = loadAmd(read('scrollStatus.js'), () => ({}));
const PageGrid = loadAmd(read('PageGrid.js'), (d) => {
  if (d === 'dojo/_base/declare') return (bases, props) => { function Ctor() {} Ctor.prototype = props; return Ctor; };
  if (d === 'dojo/_base/lang') return { mixin: (dest, ...s) => Object.assign(dest, ...s), hitch: (o, f) => f.bind(o) };
  if (d === 'dojo/has') return () => false;
  if (d === '../store/cursorPaging') return { isEnabled: () => false };
  if (d === './scrollStatus') return scrollStatus;
  return {};
});
const proto = PageGrid.Scrolling.prototype;

/** A grid with `n` 24px rows (indexes from `first`), the viewport on the top 400px. */
function makeGrid(n, total, counters, first) {
  const row = (i) => ({ rowIndex: (first || 0) + i, getBoundingClientRect: () => ({ top: i * 24, height: 24 }) });
  const nodes = Array.from({ length: n }, (_, i) => row(i));
  const status = { textContent: '', classList: { toggle() {} } };
  return Object.assign(Object.create(proto), {
    _scrollStatusNode: status,
    _total: total,
    _rowsLoaded: 0,
    _rowsFetched: 0,
    _loading: false,
    bodyNode: { getBoundingClientRect: () => ({ top: 0 }), scrollTop: 0, clientHeight: 400 },
    contentNode: { querySelectorAll: () => nodes },
    domNode: { classList: { toggle() {} } }
  }, counters || {});
}

describe('footer "loaded"', () => {
  test('THE POINT: rows drawn before the hooks existed still count as loaded', () => {
    const g = makeGrid(7, 7, { _rowsLoaded: 0, _rowsFetched: 0 });
    proto._updateScrollStatus.call(g);
    // 0 loaded of 7 was shown here; with all 7 on screen nothing is outstanding
    expect(g._scrollStatusNode.textContent).toBe('Rows 1–7 of 7');
  });

  test('a partial first page: "loaded" is at least what is drawn', () => {
    const g = makeGrid(200, 7277163);
    proto._updateScrollStatus.call(g);
    expect(g._scrollStatusNode.textContent).toBe('Rows 1–17 of ' + (7277163).toLocaleString() + ' · 200 loaded');
  });

  test('the store\'s own count wins when it is higher (1,000-row pages, 200 drawn)', () => {
    const g = makeGrid(200, 7277163, { _rowsFetched: 1200, _rowsLoaded: 200 });
    proto._updateScrollStatus.call(g);
    expect(g._scrollStatusNode.textContent).toContain(' · ' + (1200).toLocaleString() + ' loaded');
  });

  test('deep in a list the drawn floor is the absolute row, not the row count', () => {
    // 200 rows drawn starting at row 4,200: loaded is at least 4,400
    const g = makeGrid(200, 17094027, {}, 4200);
    proto._updateScrollStatus.call(g);
    expect(g._scrollStatusNode.textContent).toContain(' · ' + (4400).toLocaleString() + ' loaded');
  });
});
