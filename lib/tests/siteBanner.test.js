/* eslint-env jest */
const path = require('path');
const ejs = require('ejs');
const siteBanner = require('../siteBanner');

const HEADER = path.join(__dirname, '..', '..', 'views', 'bv-brc-header.ejs');

beforeAll(() => { jest.spyOn(console, 'warn').mockImplementation(() => {}); });
afterAll(() => { console.warn.mockRestore(); });

describe('siteBanner.normalize', () => {
  test('nothing configured: no banners', () => {
    [undefined, null, '', false, []].forEach((v) => expect(siteBanner.normalize(v)).toEqual([]));
  });

  test('a plain string is a warning-level text banner', () => {
    const [b] = siteBanner.normalize('Scheduled maintenance tonight');
    expect(b).toMatchObject({
      text: 'Scheduled maintenance tonight', html: '', level: 'warning', dismissible: false
    });
    expect(b.id).toMatch(/^[0-9a-f]{12}$/);
  });

  test('an object, and an array of mixed forms', () => {
    const list = siteBanner.normalize([
      { text: 'Alpha site', level: 'info', dismissible: true },
      'Second',
      { html: 'See <a href="/news">news</a>', level: 'alert' }
    ]);
    expect(list.map((b) => [b.level, b.dismissible, b.text || b.html])).toEqual([
      ['info', true, 'Alpha site'],
      ['warning', false, 'Second'],
      ['alert', false, 'See <a href="/news">news</a>']
    ]);
  });

  test('a JSON string (argv/env) is parsed; other strings are text', () => {
    expect(siteBanner.normalize('{"text":"From env","level":"info"}')[0]).toMatchObject({ text: 'From env', level: 'info' });
    expect(siteBanner.normalize('{not json')[0].text).toBe('{not json');
  });

  test('bad entries are skipped and an unknown level falls back to warning', () => {
    const list = siteBanner.normalize([{}, 42, { text: '  ' }, { text: 'ok', level: 'purple' }]);
    expect(list).toHaveLength(1);
    expect(list[0].level).toBe('warning');
  });

  test('THE POINT: editing a message changes its id, so a dismissed banner shows again', () => {
    const a = siteBanner.normalize('Maintenance on June 6')[0].id;
    const b = siteBanner.normalize('Maintenance on June 7')[0].id;
    expect(a).not.toBe(b);
    expect(siteBanner.normalize({ text: 'x', id: 'maint 2026/12' })[0].id).toBe('maint_2026_12');
  });
});

describe('siteBanner.active (start / end)', () => {
  const t = (s) => new Date(s).getTime();
  const staged = { text: 'Maintenance', start: '2026-12-05T08:00:00-06:00', end: '2026-12-05T12:00:00-06:00' };

  test('THE POINT: a staged notice shows only inside its window and expires by itself', () => {
    expect(siteBanner.active(staged, t('2026-12-05T07:59:00-06:00'))).toEqual([]);
    expect(siteBanner.active(staged, t('2026-12-05T08:00:00-06:00'))).toHaveLength(1);
    expect(siteBanner.active(staged, t('2026-12-05T11:59:00-06:00'))).toHaveLength(1);
    expect(siteBanner.active(staged, t('2026-12-05T12:00:00-06:00'))).toEqual([]);
  });

  test('open-ended on either side; an unparseable time is ignored rather than hiding the banner', () => {
    expect(siteBanner.active({ text: 'a', start: '2026-01-01' }, t('2030-01-01'))).toHaveLength(1);
    expect(siteBanner.active({ text: 'a', end: '2030-01-01' }, t('2026-01-01'))).toHaveLength(1);
    expect(siteBanner.active({ text: 'a', end: 'someday' }, t('2026-01-01'))).toHaveLength(1);
  });
});

describe('the header renders configured banners', () => {
  function render(value) {
    const request = {
      applicationOptions: { appLabel: '', docsServiceURL: 'https://docs' },
      package: { version: '3.60.33' },
      siteBanners: siteBanner.active(value)
    };
    return ejs.renderFile(HEADER, { request }, { async: false });
  }

  test('none configured: no banner markup and no script', async () => {
    const html = await render(null);
    expect(html).not.toMatch(/class="msg-box-below-topnav/);
    expect(html).not.toMatch(/dismissedSiteBanners/);
  });

  test('THE POINT: text is escaped; html is passed through', async () => {
    const html = await render([
      { text: '<script>alert(1)</script> & co', level: 'info' },
      { html: 'Read the <a href="/news">news</a>' }
    ]);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; co');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('Read the <a href="/news">news</a>');
    expect(html).toMatch(/site-banner site-banner-info"/);
    expect(html).toMatch(/site-banner site-banner-warning"/);
  });

  test('a dismissible banner gets a close button and the script that remembers it', async () => {
    const html = await render({ text: 'Closable', dismissible: true });
    expect(html).toMatch(/site-banner-dismissible/);
    expect(html).toMatch(/class="site-banner-close"/);
    expect(html).toMatch(/dismissedSiteBanners/);
  });
});
