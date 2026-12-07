/* eslint-env jest */
/**
 * The whole application, started and walked.
 *
 * Express 5 compiles every route pattern when the route is registered, so a pattern it does not accept
 * (a bare `*`, a regex-in-a-string) makes `require('app')` throw and the site never starts. A Dependabot
 * bump of express from 4 to 5 did exactly that: it changed package.json only, and the first symptom would
 * have been a server that would not boot. This test loads the real app.js and requests a route from each
 * kind of pattern it registers, so that fails in CI instead.
 */
const app = require('../../app');

let server;
let base;

beforeAll(async () => {
  server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  base = 'http://127.0.0.1:' + server.address().port;
});

afterAll(() => new Promise((resolve) => { server.close(resolve); }));

const get = (p) => fetch(base + p, { redirect: 'manual', headers: { Accept: 'text/html' } });

describe('the app loads (every route pattern is valid for the installed Express)', () => {
  test('express is the major version this app is written for', () => {
    expect(parseInt(require('express/package.json').version, 10)).toBeGreaterThanOrEqual(5);
  });
});

describe('catch-all routers: one per mounted viewer, each used to be router.get("*")', () => {
  // each renders the Dojo shell (views/p3app.ejs)
  const SHELL = ['/view/Taxonomy/1386', '/view/', '/workspace/public', '/workspace', '/app/Annotation', '/job/12345',
    '/help/anything/deeper', '/status/', '/uploads/a/b', '/search/foo', '/searches/GenomeSearch', '/content/foo',
    '/login', '/outbreaks/Measles/', '/remote/x'];
  test.each(SHELL)('GET %s renders the application shell', async (p) => {
    const r = await get(p);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toMatch(/text\/html/);
    expect(await r.text()).toMatch(/<html/i);
  });

  test('the root of a mount and a deep path reach the same router', async () => {
    expect((await get('/view')).status).toBe(200);
    expect((await get('/view/a/b/c/d')).status).toBe(200);
  });
});

describe('other patterns', () => {
  test('regex routes still redirect the retired strain pages', async () => {
    for (const p of ['/searches/StrainSearch', '/searches/StrainSearch/x', '/view/StrainList']) {
      const r = await get(p);
      expect(r.status).toBe(302);
      expect(r.headers.get('location')).toBe('/searches');
    }
  });

  test('a path ending in jbrowse.conf at any depth is served as the file (the old "*jbrowse.conf")', async () => {
    for (const p of ['/js/jbrowse.conf', '/anything/jbrowse.conf', '/a/b/c/jbrowse.conf']) {
      const r = await get(p);
      expect(r.status).toBe(200);
      expect(r.headers.get('content-type')).toMatch(/text\/plain/);
    }
  });

  test('the Nextstrain viewer answers at its root, with a slash, and at any depth', async () => {
    for (const p of ['/nextstrain-viewer', '/nextstrain-viewer/', '/nextstrain-viewer/zika', '/nextstrain-viewer/a/b/c']) {
      expect((await get(p)).status).not.toBe(404);
    }
  });

  test('static files and generated documents', async () => {
    expect((await get('/js/p3/app/p3app.js')).status).toBe(200);
    expect((await get('/public/manifest.json')).status).toBe(200);
    const m = await get('/manifest.webmanifest');
    expect(m.status).toBe(200);
    expect(m.headers.get('content-type')).toMatch(/manifest\+json/);
  });
});

describe('errors', () => {
  test('an unknown path gets the 404 page, not a crash', async () => {
    const r = await get('/nope/deeper/path');
    expect(r.status).toBe(404);
    expect(r.headers.get('content-type')).toMatch(/text\/html/);
  });

  test('a malformed percent-escape is a 400 from the error handler', async () => {
    expect((await get('/view/%')).status).toBe(400);
  });
});
