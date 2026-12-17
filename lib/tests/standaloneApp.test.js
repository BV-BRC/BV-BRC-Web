/* eslint-env jest */
const fs = require('fs');
const path = require('path');
const standaloneApp = require('../standaloneApp');

const root = path.join(__dirname, '..', '..');

describe('standaloneApp.manifest', () => {
  test('THE POINT: on, it is a standalone app with icons the server really has', () => {
    const m = standaloneApp.manifest(true);
    expect(m.display).toBe('standalone');
    expect(m.start_url).toBe('/');
    expect(m.short_name).toBe('BV-BRC');
    for (const icon of m.icons) {
      // icon src is a URL under /public/, which maps to the public/ directory
      expect(fs.existsSync(path.join(root, icon.src))).toBe(true);
    }
    expect(m.icons.map((i) => i.purpose)).toEqual(expect.arrayContaining(['any', 'maskable']));
  });

  test('off, it is exactly the old manifest, so nothing changes until enabled', () => {
    const old = JSON.parse(fs.readFileSync(path.join(root, 'public/manifest.json'), 'utf8'));
    expect(standaloneApp.manifest(false)).toEqual(old);
  });

  test('the flag accepts true and "true" (argv/env give a string) and nothing else', () => {
    expect(standaloneApp.enabled(true)).toBe(true);
    expect(standaloneApp.enabled('true')).toBe(true);
    expect(standaloneApp.enabled('false')).toBe(false);
    expect(standaloneApp.enabled(undefined)).toBe(false);
    expect(standaloneApp.enabled(1)).toBe(false);
  });
});

describe('standaloneAppName', () => {
  test('THE POINT: the configured name is the Home Screen name, in the manifest', () => {
    const m = standaloneApp.manifest(true, 'BV-BRC alpha');
    expect(m.short_name).toBe('BV-BRC alpha');
    expect(m.name).toBe('BV-BRC alpha');
  });

  test('unset, empty or non-string falls back to BV-BRC', () => {
    for (const v of [null, undefined, '', '   ', 42, {}]) {
      expect(standaloneApp.manifest(true, v).short_name).toBe('BV-BRC');
    }
    expect(standaloneApp.manifest(true).name).toMatch(/Bacterial and Viral/);
  });

  test('markup and control characters are stripped and the length capped', () => {
    expect(standaloneApp.appName('<b>BV-BRC</b>\n"x"')).toBe('bBV-BRC/bx');
    expect(standaloneApp.appName('x'.repeat(100)).length).toBe(30);
  });

  test('the name is not applied when the flag is off', () => {
    expect(standaloneApp.manifest(false, 'BV-BRC alpha').short_name).toBe('PATRIC');
  });
});

describe('views/header.ejs, rendered', () => {
  const ejs = require('ejs');
  const file = path.join(root, 'views/header.ejs');
  const render = (on) => ejs.render(fs.readFileSync(file, 'utf8'), {
    request: { standaloneApp: on, standaloneAppName: 'BV-BRC alpha', package: { version: 'x' }, production: false, safeOriginalUrl: '/' }, title: '', include: () => ''
  }, { filename: file });

  test('THE POINT: off, the head is what it was (old manifest, plain viewport, no iOS tags)', () => {
    const html = render(false);
    expect(html).toContain('href="/public/manifest.json"');
    expect(html).toContain('content="width=device-width, initial-scale=1"/>');
    expect(html).not.toMatch(/apple-mobile-web-app|viewport-fit|apple-touch-icon|manifest\.webmanifest/);
  });

  test('on, it has the iOS tags, viewport-fit and the generated manifest', () => {
    const html = render(true);
    expect(html).toMatch(/apple-mobile-web-app-capable/);
    expect(html).toMatch(/viewport-fit=cover/);
    expect(html).toContain('href="/manifest.webmanifest"');
    expect(html).toContain('apple-mobile-web-app-title" content="BV-BRC alpha"');
    expect(html).not.toContain('/public/manifest.json');
  });

  test('the Search Console verification tag is emitted either way', () => {
    expect(render(false)).toContain('google-site-verification');
    expect(render(true)).toContain('google-site-verification');
  });
});

describe('standalone-only UI (Back, Refresh, safe areas)', () => {
  const css = fs.readFileSync(path.join(root, 'public/js/p3/resources/bv-brc.css'), 'utf8');
  const section = css.slice(css.indexOf('Home Screen app (enableStandaloneApp)'));
  const bvHeader = fs.readFileSync(path.join(root, 'views/bv-brc-header.ejs'), 'utf8');
  const ejs = require('ejs');
  const renderHeader = (on) => ejs.render(bvHeader, {
    request: { standaloneApp: on, package: { version: 'x' }, applicationOptions: { appLabel: '' }, isAuthenticated: () => false },
    title: '', include: () => ''
  }, { filename: path.join(root, 'views/bv-brc-header.ejs') });

  test('THE POINT: nothing in the section applies unless html has p3-standalone', () => {
    // every rule selector in it is either under html.p3-standalone or hides the control
    const rules = section.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map((r) => r.split('{')[0].trim()).filter(Boolean);
    const loose = rules.filter((sel) => !/p3-standalone/.test(sel));
    expect(loose).toEqual(['.standaloneBack,\n.standaloneOnly', '.standaloneBack']);
    expect(section).toMatch(/\.standaloneBack,\s*\.standaloneOnly \{\s*display: none;/);
  });

  test('the app is pulled in from the notch and home bar via the container box', () => {
    expect(section).toMatch(/#ApplicationContainer \{[^}]*left: var\(--p3-safe-left\);[^}]*right: var\(--p3-safe-right\);[^}]*bottom: var\(--p3-safe-bottom\)/);
    expect(section).toMatch(/env\(safe-area-inset-left, 0px\)/);
  });

  test('Back and Refresh exist only when the flag is on', () => {
    expect(renderHeader(false)).not.toMatch(/standalone-back|REFRESH PAGE/);
    const on = renderHeader(true);
    expect(on).toMatch(/id="standalone-back"[^>]*window\.history\.back\(\)/);
    expect(on).toMatch(/REFRESH PAGE/);
  });

  test('the Back button needs somewhere to go back to', () => {
    expect(section).toMatch(/html\.p3-standalone\.p3-can-go-back \.standaloneBack \{\s*display: inline-flex;/);
  });
});
