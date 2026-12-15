/* eslint-env jest */
const featured = require('../featuredFolders');

beforeAll(() => { jest.spyOn(console, 'warn').mockImplementation(() => {}); });
afterAll(() => { console.warn.mockRestore(); });

describe('featuredFolders.normalize', () => {
  test('nothing configured: no entries', () => {
    [undefined, null, '', false, []].forEach((v) => expect(featured.normalize(v)).toEqual([]));
  });

  test('THE POINT: an entry carries the service path, a label, and the website link', () => {
    const [e] = featured.normalize([{ path: '/ARWattam@patricbrc.org/BV-BRC Workshop', label: 'BV-BRC Workshop' }]);
    expect(e).toEqual({
      path: '/ARWattam@patricbrc.org/BV-BRC Workshop',
      label: 'BV-BRC Workshop',
      href: '/workspace/public/ARWattam%40patricbrc.org/BV-BRC%20Workshop'
    });
  });

  test('a bare path works; the label defaults to the last segment', () => {
    const [e] = featured.normalize('/someone@patricbrc.org/Course/Week 1');
    expect(e.label).toBe('Week 1');
    expect(e.path).toBe('/someone@patricbrc.org/Course/Week 1');
  });

  test('the website\'s /public prefix is dropped: the service has never heard of it', () => {
    expect(featured.normalize('/public/a@x/Folder')[0].path).toBe('/a@x/Folder');
    // but a user literally named "publication" is not touched
    expect(featured.normalize('/publication@x/Folder')[0].path).toBe('/publication@x/Folder');
  });

  test('slashes are tidied; characters that matter in a URL are encoded in the link', () => {
    const [e] = featured.normalize('//a@x//Dir #1/?/');
    expect(e.path).toBe('/a@x/Dir #1/?');
    expect(e.href).toBe('/workspace/public/a%40x/Dir%20%231/%3F');
  });

  test('unusable paths are skipped: a bare owner, traversal, non-strings', () => {
    const list = featured.normalize([
      '/just-an-owner@x', '/a@x/../b', '/public', '', 42, null, { label: 'no path' }, '/a@x/Good'
    ]);
    expect(list.map((e) => e.path)).toEqual(['/a@x/Good']);
  });

  test('duplicates collapse, first label wins', () => {
    const list = featured.normalize([{ path: '/a@x/F', label: 'One' }, '/a@x/F/', { path: '/public/a@x/F', label: 'Two' }]);
    expect(list).toHaveLength(1);
    expect(list[0].label).toBe('One');
  });

  test('a JSON string (argv/env) is parsed; a bare path string is one path; broken JSON is ignored', () => {
    expect(featured.normalize('[{"path":"/a@x/F","label":"L"}]')[0].label).toBe('L');
    expect(featured.normalize('/a@x/F')[0].path).toBe('/a@x/F');
    expect(featured.normalize('[not json')).toEqual([]);
  });
});
