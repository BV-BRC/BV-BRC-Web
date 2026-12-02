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
    // One rule is meant to be unconditional: it HIDES the collapse handle, which
    // only exists on a phone anyway (ActionBar.collapseOnPhone).
    const loose = outsideMedia(block).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim();
    expect(loose).toBe('.ActionBarHandle { display: none; }');
  });

  test('the sideways-scroll rule is portrait only, and the compact rules landscape-short only', () => {
    const portrait = /@media screen and \(max-width: 768px\) \{([\s\S]*?)\n\}/.exec(block)[1];
    expect(portrait).toMatch(/\.p3-grid-hscroll \.dgrid-row-table,[\s\S]*min-width: var\(--p3-grid-min-width, 0\)/);
    const landscape = /@media screen and \(max-height: 500px\) and \(orientation: landscape\) \{([\s\S]*?)\n\}/.exec(block)[1];
    expect(landscape).toMatch(/\.dgrid-header th\.dgrid-cell \{[^}]*white-space: nowrap/);
    expect(landscape).toMatch(/\.ActionButtonText,[\s\S]*display: none/);
    // the path (6-8 taxa on a feature page) is one scrollable line, not four
    expect(landscape).toMatch(/\.PerspectiveHeader \{\s*white-space: nowrap;\s*overflow-x: auto;/);
    // the tab strip is shared by both, so it sits in the combined query
    expect(block).toMatch(/@media screen and \(max-width: 768px\), screen and \(max-height: 500px\) and \(orientation: landscape\) \{[\s\S]*\.dijitTabContainerTop-tabs\.dijitTabController \{[^}]*white-space: nowrap/);
  });

  test('the toolbar override beats the inline height, which is why it uses !important', () => {
    expect(block).toMatch(/\.GridContainer > \.BrowserHeader \{\s*height: 38px !important;/);
  });
});

describe('wiring that the CSS and the phone layout depend on', () => {
  test('THE POINT: the detail panel is dropped by collapseOnPhone, not by clicking its toggle', () => {
    // the click was a toggle that ran only if first view happened at phone size,
    // and it left the green arrow as the only (non-working) hide control
    expect(read('GridContainer.js')).not.toMatch(/hideBtn\.click\(\)/);
    expect(read('WorkspaceBrowser.js')).not.toMatch(/hideBtn\.click\(\)/);
    expect(read('ActionBar.js')).toMatch(/container\.removeChild\(panel\)/);
  });

  test('the one-line path is scrolled to its end, where the current item is', () => {
    expect(read('viewer/TabViewerBase.js')).toMatch(/new MutationObserver\(function \(\) \{\s*headerContent\.scrollLeft = headerContent\.scrollWidth;/);
  });

  test('the tab strip scrolls: overflow must beat the tab controller rule', () => {
    expect(read('../resources/p3.css')).toMatch(/\.dijitTabContainerTop-tabs\.dijitTabController \{[^}]*overflow-x: auto !important/);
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

describe('ActionBar.collapseOnPhone (the side bar starts as a slim handle)', () => {
  const ActionBar = loadAmd(read('ActionBar.js'), (d) => {
    if (d === 'dojo/_base/declare') return (bases, props) => { function Ctor() {} Ctor.prototype = props; return Ctor; };
    if (d === 'dojo/dom-class') {
      return {
        toggle: (node, cls, on) => { const has = node.classes.has(cls); const want = on === undefined ? !has : on; if (want) node.classes.add(cls); else node.classes.delete(cls); return want; },
        contains: (node, cls) => node.classes.has(cls)
      };
    }
    if (d === 'dojo/dom-construct') {
      return {
        create: (tag, attrs, parent, pos) => {
          const node = {
            tag, attrs, classes: new Set(), children: [], className: attrs['class'] || '', title: ''
          };
          if (parent) { parent.children[pos === 'first' ? 'unshift' : 'push'](node); }
          return node;
        }
      };
    }
    if (d === 'dojo/on') return (node, evt, fn) => { node.handlers = Object.assign(node.handlers || {}, { [evt]: fn }); };
    return {};
  });

  function makeBar() {
    const bar = Object.create(ActionBar.prototype);
    bar.domNode = { children: [], classes: new Set() };
    return bar;
  }
  const setScreen = (w, h) => { window.innerWidth = w; window.innerHeight = h; };

  afterEach(() => setScreen(1440, 900));

  test('THE POINT: on a phone it starts collapsed, with a handle first in the bar', () => {
    setScreen(393, 852);
    const bar = makeBar();
    bar.collapseOnPhone({ resize() {} });
    expect(bar.domNode.classes.has('p3-actions-collapsed')).toBe(true);
    expect(bar.domNode.children[0].attrs['class']).toBe('ActionBarHandle');
    expect(bar.domNode.children[0].children[0].className).toBe('fa icon-chevron-circle-left');
  });

  test('the handle expands it and collapses it again, laying the container out each time', () => {
    setScreen(393, 852);
    const bar = makeBar();
    const container = { resizes: 0, resize() { this.resizes++; } };
    bar.collapseOnPhone(container);
    const handle = bar.domNode.children[0];
    expect(container.resizes).toBe(0); // not laid out yet: the first layout sizes the bar
    handle.handlers.click();
    expect(bar.domNode.classes.has('p3-actions-collapsed')).toBe(false);
    expect(handle.title).toBe('Hide actions');
    expect(handle.children[0].className).toBe('fa icon-chevron-circle-right');
    handle.handlers.click();
    expect(bar.domNode.classes.has('p3-actions-collapsed')).toBe(true);
    expect(handle.title).toBe('Show actions');
    expect(container.resizes).toBe(2);
  });

  test('landscape on a phone (852 wide, 393 tall) collapses it too', () => {
    setScreen(852, 393);
    const bar = makeBar();
    bar.collapseOnPhone({ resize() {} });
    expect(bar.domNode.classes.has('p3-actions-collapsed')).toBe(true);
  });

  test('THE POINT: a desktop window is left alone: no handle, not collapsed', () => {
    setScreen(1440, 900);
    const bar = makeBar();
    bar.collapseOnPhone({ resize() {} });
    expect(bar.domNode.children).toEqual([]);
    expect(bar.domNode.classes.size).toBe(0);
  });

  test('calling it twice adds one handle', () => {
    setScreen(393, 852);
    const bar = makeBar();
    bar.collapseOnPhone({ resize() {} });
    bar.collapseOnPhone({ resize() {} });
    expect(bar.domNode.children).toHaveLength(1);
  });

  test('both owners of a side bar ask for it', () => {
    expect(read('GridContainer.js')).toMatch(/this\.selectionActionBar\.collapseOnPhone\(this\)/);
    expect(read('WorkspaceBrowser.js')).toMatch(/this\.actionPanel\.collapseOnPhone\(this\)/);
  });
});

describe('p3.css: overview pages, workspace pages, the collapsed bar', () => {
  const block = CSS.slice(CSS.indexOf('/* ===== Phones'));
  const portrait = /@media screen and \(max-width: 768px\) \{([\s\S]*?)\n\}/.exec(block)[1];

  test('THE POINT: the tab pane scrolls sideways, so a 768px overview is not clipped to its labels', () => {
    expect(portrait).toMatch(/\.dijitTabPaneWrapper \{\s*overflow-x: auto;/);
  });

  test('label/value tables use auto layout with a share for the label, but only those tables', () => {
    expect(portrait).toMatch(/\.column-prime table:has\(\.DataItemProperty\),[\s\S]*table-layout: auto !important/);
    expect(portrait).toMatch(/\.column-prime \.DataItemProperty,[\s\S]*width: 33%/);
    // not a blanket rule over every table in the columns
    expect(portrait).not.toMatch(/\.column-prime table \{/);
  });

  test('the workspace header wraps and the workspace file list gets room for its Name column', () => {
    expect(portrait).toMatch(/\.WSBrowserHeader \{\s*flex-wrap: wrap !important;/);
    expect(portrait).toMatch(/\.WSBrowserHeader \.wsBreadCrumbContainer \{\s*flex: 1 1 100%;/);
    expect(portrait).toMatch(/\.WorkspaceExplorerView \.dgrid-row-table,[\s\S]*min-width: 700px/);
  });

  test('a collapsed bar is narrow and shows no buttons; the handle shows only on a phone', () => {
    const phones = /@media screen and \(max-width: 768px\), screen and \(max-height: 500px\) and \(orientation: landscape\) \{([\s\S]*?)\n\}/.exec(block.slice(block.indexOf('.ActionBarHandle')))[1];
    expect(phones).toMatch(/\.ActionBarHandle \{\s*display: block;/);
    expect(phones).toMatch(/\.ActionBar\.p3-actions-collapsed \{\s*width: 28px !important;/);
    expect(phones).toMatch(/\.ActionBar\.p3-actions-collapsed \.ActionButtonWrapper \{\s*display: none !important;/);
  });

  test('THE POINT: the handle is the only hide control on a phone (no second SHOW/HIDE chevron)', () => {
    const phones = /@media screen and \(max-width: 768px\), screen and \(max-height: 500px\) and \(orientation: landscape\) \{([\s\S]*?)\n\}/.exec(block.slice(block.indexOf('.ActionBarHandle')))[1];
    expect(phones).toMatch(/\[rel="ToggleItemDetail"\] \{\s*display: none !important;/);
    expect(phones).toMatch(/min-height: 44px/);
  });
});
