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
