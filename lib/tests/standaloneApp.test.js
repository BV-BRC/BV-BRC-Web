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

describe('views/header.ejs, rendered', () => {
  const ejs = require('ejs');
  const file = path.join(root, 'views/header.ejs');
  const render = (on) => ejs.render(fs.readFileSync(file, 'utf8'), {
    request: { standaloneApp: on, package: { version: 'x' }, production: false, safeOriginalUrl: '/' }, title: '', include: () => ''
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
    expect(html).not.toContain('/public/manifest.json');
  });

  test('the Search Console verification tag is emitted either way', () => {
    expect(render(false)).toContain('google-site-verification');
    expect(render(true)).toContain('google-site-verification');
  });
});
