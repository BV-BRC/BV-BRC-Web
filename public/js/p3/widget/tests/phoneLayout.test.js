/* eslint-env jest */
const fs = require('fs');
const path = require('path');

/**
 * Phone layout (iPhone 16: 393x852 portrait, 852x393 landscape).
 *
 * Portrait: the list grids keep a readable column width and scroll sideways
 * (PageGrid._updateMinWidth + the p3.css rule that uses its variable).
 * Landscape: the page chrome above the data rows is compacted (p3.css) and the
 * detail panel starts hidden (GridContainer).
 *
 * The behaviour that needs a browser was checked in an emulated iPhone; these
 * pin the parts that are plain logic or that a refactor could silently undo.
 */

const WIDGET = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(WIDGET, f), 'utf8');
const CSS = fs.readFileSync(path.join(WIDGET, '..', 'resources', 'p3.css'), 'utf8');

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

const rowNumberColumn = loadAmd(fs.readFileSync(path.join(WIDGET, '..', 'util', 'rowNumberColumn.js'), 'utf8'), () => ({}));
const PageGrid = loadAmd(read('PageGrid.js'), (d) => {
  if (d === 'dojo/_base/declare') return (bases, props) => { function Ctor() {} Ctor.prototype = props; return Ctor; };
  if (d === 'dojo/_base/lang') return { mixin: (dest, ...s) => Object.assign(dest, ...s), hitch: (o, f) => f.bind(o) };
  if (d === 'dojo/has') return () => false;
  if (d === '../store/cursorPaging') return { isEnabled: () => false };
  if (d === '../util/rowNumberColumn') return rowNumberColumn;
  return {};
});

function gridWith(columns) {
  const props = {};
  return Object.assign(Object.create(PageGrid.prototype), {
    columns,
    domNode: { style: { setProperty: (k, v) => { props[k] = v; } } }
  }, { props });
}

describe('PageGrid._updateMinWidth (portrait: readable columns, scroll sideways)', () => {
  const data = (n, hidden) => Array.from({ length: n }, (_, i) => [`c${i}`, { hidden: !!hidden }]);
  const cols = (...entries) => Object.fromEntries(entries.flat());

  test('THE POINT: room for every visible data column, so they are not squeezed into the screen', () => {
    // 8 data columns + checkbox + row number: 30 + 44 + 8 * 110
    const g = gridWith(cols([['Selection Checkboxes', {}], ['Row Number', {}]], data(8)));
    PageGrid.prototype._updateMinWidth.call(g);
    expect(g.props['--p3-grid-min-width']).toBe((30 + 44 + 8 * 110) + 'px');
  });

  test('hidden columns take no room; showing one again gives it back', () => {
    const c = cols([['Selection Checkboxes', {}]], data(5));
    const g = gridWith(c);
    PageGrid.prototype._updateMinWidth.call(g);
    expect(g.props['--p3-grid-min-width']).toBe((30 + 5 * 110) + 'px');
    c.c0.hidden = true; c.c1.hidden = true;
    PageGrid.prototype._updateMinWidth.call(g);
    expect(g.props['--p3-grid-min-width']).toBe((30 + 3 * 110) + 'px');
    c.c0.hidden = false;
    PageGrid.prototype._updateMinWidth.call(g);
    expect(g.props['--p3-grid-min-width']).toBe((30 + 4 * 110) + 'px');
  });

  test('a grid with 95 columns, 10 shown (the Genomes grid), is 10 columns wide, not 95', () => {
    const g = gridWith(cols([['Selection Checkboxes', {}], ['Row Number', {}]], data(8), data(85, true).map(([k, v]) => ['h' + k, v])));
    PageGrid.prototype._updateMinWidth.call(g);
    expect(g.props['--p3-grid-min-width']).toBe((30 + 44 + 8 * 110) + 'px');
  });

  test('no columns, or a grid that is not built yet: harmless', () => {
    const g = gridWith(undefined);
    PageGrid.prototype._updateMinWidth.call(g);
    expect(g.props['--p3-grid-min-width']).toBe('0px');
    expect(() => PageGrid.prototype._updateMinWidth.call(Object.create(PageGrid.prototype))).not.toThrow();
  });

  test('it is recomputed on resize and render, and hands the advised result back', () => {
    // after-advice's return value REPLACES the method's: dropping `return result`
    // would turn renderArray's promise of rows into undefined.
    const src = read('PageGrid.js');
    const hook = src.slice(src.indexOf("['resize', 'renderArray']"), src.indexOf('this._started = true;', src.indexOf("['resize', 'renderArray']")));
    expect(hook).toMatch(/aspect\.after\(grid, method, function \(result\) \{[\s\S]*_updateMinWidth\(\);[\s\S]*return result;/);
    expect(src).toContain("this.domNode.classList.add('p3-grid-hscroll')");
  });
});

/** Everything in `css` outside its @media blocks (brace-matched). */
function outsideMedia(css) {
  let out = '';
  let i = 0;
  while (i < css.length) {
    const m = css.indexOf('@media', i);
    if (m === -1) { out += css.slice(i); break; }
    out += css.slice(i, m);
    let depth = 0;
    let j = css.indexOf('{', m);
    for (; j < css.length; j++) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}' && --depth === 0) break;
    }
    i = j + 1;
  }
  return out;
}

describe('p3.css phone block', () => {
  const start = CSS.indexOf('/* ===== Phones');
  const block = CSS.slice(start);

  test('the block exists', () => {
    expect(start).toBeGreaterThan(-1);
  });

  test('THE POINT: nothing in it applies outside a media query, so desktop is untouched', () => {
    const loose = outsideMedia(block).replace(/\/\*[\s\S]*?\*\//g, '').trim();
    expect(loose).toBe('');
  });

  test('the sideways-scroll rule is portrait only, and the compact rules landscape-short only', () => {
    const portrait = /@media screen and \(max-width: 768px\) \{([\s\S]*?)\n\}/.exec(block)[1];
    expect(portrait).toMatch(/\.p3-grid-hscroll \.dgrid-row-table,[\s\S]*min-width: var\(--p3-grid-min-width, 0\)/);
    const landscape = /@media screen and \(max-height: 500px\) and \(orientation: landscape\) \{([\s\S]*?)\n\}/.exec(block)[1];
    expect(landscape).toMatch(/\.dgrid-header th\.dgrid-cell \{[^}]*white-space: nowrap/);
    expect(landscape).toMatch(/\.ActionButtonText,[\s\S]*display: none/);
    // the tab strip is shared by both, so it sits in the combined query
    expect(block).toMatch(/@media screen and \(max-width: 768px\), screen and \(max-height: 500px\) and \(orientation: landscape\) \{[\s\S]*\.dijitTabContainerTop-tabs \{[^}]*white-space: nowrap/);
  });

  test('the toolbar override beats the inline height, which is why it uses !important', () => {
    expect(block).toMatch(/\.GridContainer > \.BrowserHeader \{\s*height: 38px !important;/);
  });
});

describe('wiring that the CSS and the phone layout depend on', () => {
  test('the detail panel starts hidden on a short screen as well as a narrow one', () => {
    expect(read('GridContainer.js')).toMatch(/window\.innerWidth <= 768 \|\| window\.innerHeight <= 500\) && this\.selectionActionBar/);
  });

  test('the keyword box and its label carry the classes the CSS targets', () => {
    const src = read('FilterContainerActionBar.js');
    expect(src).toMatch(/'class': 'KeywordSearchBox'/);
    expect(src).toMatch(/'class': 'KeywordSearchLabel'/);
    expect(CSS).toContain('.KeywordSearchBox .dijitTextBox');
    expect(CSS).toContain('.KeywordSearchLabel');
  });

  test('THE POINT: the viewer lays out again when its header changes height, and stops watching when destroyed', () => {
    // The header is laid out once with a loading message; on a phone the
    // breadcrumb then wraps to four lines and the tab strip covered it.
    const src = read('viewer/TabViewerBase.js');
    expect(src).toMatch(/new ResizeObserver\(function \(\) \{[\s\S]*self\.resize\(\)/);
    expect(src).toMatch(/destroy: function \(\) \{[\s\S]*_headerObserver\.disconnect\(\)[\s\S]*this\.inherited\(arguments\)/);
  });
});
