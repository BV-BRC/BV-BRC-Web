/* eslint-env jest */
/**
 * The home page and the announcements page link to the docs site. The site is the `docsServiceURL` setting, so a
 * deployment with its own (alpha) docs links to those and not to production's.
 *
 * The partials (header, footer) are not what is being tested, so their include tags are removed before rendering.
 */
const fs = require('fs');
const path = require('path');
const ejs = require('ejs');

const VIEWS = path.join(__dirname, '..', '..', 'views');

function render(file, docsServiceURL) {
  const src = fs.readFileSync(path.join(VIEWS, file), 'utf8').replace(/<%-\s*include\([^)]*\)\s*%>/g, '');
  const applicationOptions = docsServiceURL === undefined ? {} : { docsServiceURL };
  return ejs.render(src, { request: { applicationOptions, isAuthenticated: () => false }, title: 't' }, { filename: path.join(VIEWS, file) });
}

const PAGES = ['home.ejs', 'pages/announcements.ejs'];

describe.each(PAGES)('%s', (file) => {
  test('THE POINT: with an alpha docs site configured, no link goes to production docs', () => {
    const html = render(file, 'https://alpha-docs.example/docs/');
    expect(html).not.toMatch(/bv-brc\.org\/docs/);
    expect(html).toContain('href="https://alpha-docs.example/docs/');
  });

  test('a setting with no trailing slash makes no double slash', () => {
    const html = render(file, 'https://alpha-docs.example/docs');
    expect(html).not.toContain('docs//');
    expect(html).toContain('href="https://alpha-docs.example/docs/');
  });

  test('with the default setting the links are production docs, as before', () => {
    const html = render(file, 'https://www.bv-brc.org/docs/');
    expect(html).toMatch(/href="https:\/\/www\.bv-brc\.org\/docs\/[a-z_]+/);
    expect(html).not.toContain('docs//');
  });

  test('an unset value falls back to production docs rather than rendering a broken link', () => {
    const html = render(file, undefined);
    expect(html).toContain('https://www.bv-brc.org/docs/');
    expect(html).not.toContain('undefined');
  });
});

test('home links keep their paths', () => {
  const html = render('home.ejs', 'https://d.example/docs/');
  ['quick_start/index.html', 'overview.html', 'tutorial/index.html', 'quick_references/ftp.html', 'cli_tutorial/index.html',
    'quick_references/workspaces/workspace.html#creating-and-sharing-workspaces'].forEach((p) => {
    expect(html).toContain('"https://d.example/docs/' + p + '"');
  });
});

test('announcements keeps its link path', () => {
  expect(render('pages/announcements.ejs', 'https://d.example/docs/'))
    .toContain('"https://d.example/docs/news/2021/20211222-bv-brc-beta-release.html"');
});

describe('the home carousel (views/javascript.ejs)', () => {
  // Run the page's own docsSiteURL() and read the feed URL it builds, from the rendered script.
  function carousel(docsServiceURL) {
    const html = render('javascript.ejs', docsServiceURL);
    const base = /var carouselDocsBase = ("[^"]*");/.exec(html);
    const fn = /function docsSiteURL\(url\) \{[\s\S]*?\n    \}/.exec(html);
    expect(base).not.toBeNull();
    expect(fn).not.toBeNull();
    const feedCall = /\$\.getJSON\(([^,]*), function \(feed\)/.exec(html);
    // eslint-disable-next-line no-new-func
    const run = new Function('return (function () { var carouselDocsBase = ' + base[1] + '; ' + fn[0] + '; return { base: carouselDocsBase, docsSiteURL: docsSiteURL, feed: ' + feedCall[1] + ' }; })()');
    return { run: run(), base: JSON.parse(base[1]), html };
  }

  // The item from the real feed
  const PROD_IMG = 'https://www.bv-brc.org/docs/_images/tools_for_tomorrow_registration.png';
  const PROD_LINK = 'https://www.bv-brc.org/docs/news/2025/2025-09-22-BRC-Webinar-Series.html';

  test('THE POINT: the feed is read from the configured docs site', () => {
    expect(carousel('https://alpha-docs.example/docs/').run.feed).toBe('https://alpha-docs.example/docs/_static/carousel.json');
  });

  test('THE POINT: an item\'s production docs link and image are moved to the configured docs site', () => {
    const { run } = carousel('https://alpha-docs.example/docs/');
    expect(run.docsSiteURL(PROD_LINK)).toBe('https://alpha-docs.example/docs/news/2025/2025-09-22-BRC-Webinar-Series.html');
    expect(run.docsSiteURL(PROD_IMG)).toBe('https://alpha-docs.example/docs/_images/tools_for_tomorrow_registration.png');
    expect(run.docsSiteURL('https://bv-brc.org/docs/news/x.html')).toBe('https://alpha-docs.example/docs/news/x.html');
    expect(run.docsSiteURL('http://www.bv-brc.org/docs/news/x.html')).toBe('https://alpha-docs.example/docs/news/x.html');
  });

  test('other hosts and pages outside /docs/ are left alone', () => {
    const { run } = carousel('https://alpha-docs.example/docs/');
    ['https://www.example.org/docs/news/x.html', 'https://www.bv-brc.org/api/genome/', 'https://www.bv-brc.org/docsfoo/x',
      'https://www.bv-brc.org/'].forEach((u) => expect(run.docsSiteURL(u)).toBe(u));
    expect(run.docsSiteURL(undefined)).toBeUndefined();
  });

  test('with the default setting the items come out exactly as in the feed', () => {
    const { run } = carousel('https://www.bv-brc.org/docs/');
    expect(run.docsSiteURL(PROD_LINK)).toBe(PROD_LINK);
    expect(run.docsSiteURL(PROD_IMG)).toBe(PROD_IMG);
    expect(run.feed).toBe('https://www.bv-brc.org/docs/_static/carousel.json');
  });

  test('no trailing slash, no double slash; an unset value is production docs', () => {
    expect(carousel('https://alpha-docs.example/docs').run.docsSiteURL(PROD_LINK)).toContain('https://alpha-docs.example/docs/news/');
    expect(carousel(undefined).run.feed).toBe('https://www.bv-brc.org/docs/_static/carousel.json');
  });

  test('a $ in the setting is not read as a replacement pattern', () => {
    expect(carousel('https://d.example/$&docs/').run.docsSiteURL(PROD_LINK)).toBe('https://d.example/$&docs/news/2025/2025-09-22-BRC-Webinar-Series.html');
  });

  test('the base is written as a script string that cannot close the script block', () => {
    const { base, html } = carousel('https://x.example/</script><script>alert(1)//');
    expect(base).toBe('https://x.example/</script><script>alert(1)');
    expect(/var carouselDocsBase = ("[^"]*");/.exec(html)[1]).not.toContain('<');
  });
});
