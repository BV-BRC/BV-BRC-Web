/* eslint-env jest */

'use strict';

const fs = require('fs');
const path = require('path');

function loadAmd(relativePath, deps = {}) {
  const source = fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
  let result;
  new Function('define', source)((names, factory) => { // eslint-disable-line no-new-func
    result = factory(...names.map(name => deps[name]));
  });
  return result;
}

const report = loadAmd('subspeciesReport.js', { './PathJoin': loadAmd('PathJoin.js') });
const { treeHref } = report;
const site = 'https://other-site.example';
const folder = '/fixture@local/home/copied % #/.Report/';
const viewer = '/view/PhylogeneticTree2/';
const savedPath = '/fixture@local/home/original/.Report/details/tree.tre';

function target(href) {
  return new URL(treeHref(href, folder, site));
}

test.each(['https://first-site.example', ''])('rebases legacy links from %p to the active site and current folder', (host) => {
  const url = target(`${host}${viewer}?wsTreeFile=${savedPath}&fileType=nwk&isClassification=1&initialValue=Group%20A`);
  expect(url.origin).toBe(site);
  expect(url.pathname).toBe(viewer);
  expect(url.searchParams.get('wsTreeFile')).toBe(folder + 'details/tree.tre');
  expect(url.search).toContain('%20%25%20%23');
  expect(url.searchParams.get('fileType')).toBe('nwk');
  expect(url.searchParams.get('isClassification')).toBe('1');
  expect(url.searchParams.get('initialValue')).toBe('Group A');
});

test.each(['Batch #1', 'R&D', 'Batch #1 R&D'])('recognizes an unescaped job-time folder named %p', (oldFolder) => {
  const url = target(`https://first-site.example${viewer}?wsTreeFile=/fixture@local/home/${oldFolder}/.Report/details/tree.tre&fileType=nwk&isClassification=1&initialValue=Group%20A`);
  expect(url.searchParams.get('wsTreeFile')).toBe(folder + 'details/tree.tre');
  expect(url.searchParams.get('initialValue')).toBe('Group A');
});

test('rebases the older unescaped query format with a space in the tree filename', () => {
  const url = target(`${viewer}?wsTreeFile=/fixture@local/home/R&D/.Report/details/query sample.tre&fileType=nwk&isClassification=1`);
  expect(url.searchParams.get('wsTreeFile')).toBe(folder + 'details/query sample.tre');
});

test('preserves encoded filename characters and the absence of an initial classification on aggregate links', () => {
  const url = target(`${viewer}?wsTreeFile=${encodeURIComponent('/obsolete/details/tree % é.tre')}&fileType=nwk&isClassification=1`);
  expect(url.searchParams.get('wsTreeFile')).toBe(folder + 'details/tree % é.tre');
  expect(url.searchParams.has('initialValue')).toBe(false);
});

test.each([
  '',
  'mailto:fixture@example.com',
  `//other.example${viewer}?wsTreeFile=${savedPath}`,
  `https://fixture@old.example${viewer}?wsTreeFile=${savedPath}`,
  `/view/Other/?wsTreeFile=${savedPath}`,
  `${viewer}?wsTreeFile=/outside/tree.tre`,
  `${viewer}?wsTreeFile=/old/details/`,
  `${viewer}?wsTreeFile=/old/details/nested/tree.tre`,
  `${viewer}?wsTreeFile=/old/details/%2e%2e/details/tree.tre`,
  `${viewer}?wsTreeFile=/old/details/%252ftree.tre`,
  `${viewer}?wsTreeFile=/old/details/bad%5cname.tre`,
  `${viewer}?wsTreeFile=/old/details/bad%00name.tre`,
  `${viewer}?wsTreeFile=${savedPath}&wsTreeFile=${savedPath}`,
  `${viewer}?wsTreeFile=${savedPath}#fragment`,
  `${viewer}#before?wsTreeFile=/old/R&D/details/tree.tre&fileType=nwk&isClassification=1`,
  `${viewer}?wsTreeFile=/old/R&D&wsTreeFile=/another/details/tree.tre&fileType=nwk&isClassification=1`
])('leaves unrecognized or unsafe references unavailable (%s)', href => {
  expect(treeHref(href, folder, site)).toBeNull();
});

function loadFile(getObject, render) {
  const File = loadAmd('../widget/viewer/File.js', {
    'dojo/_base/declare': (bases, props) => props,
    'dojo/_base/lang': { hitch: (context, fn) => fn.bind(context) },
    'dojo/dom-construct': { create: () => ({}) },
    'dojo/dom-style': { set: jest.fn() },
    '../../WorkspaceManager': { getObject },
    '../../util/subspeciesReport': { render }
  });
  return Object.assign(Object.create(File), {
    _started: true,
    viewable: true,
    filepath: folder + 'Report_classification_report.html',
    file: { metadata: { type: 'html', name: 'Report_classification_report.html' } },
    viewSubHeader: { set: jest.fn() },
    viewer: { set: jest.fn() },
    previewFile: jest.fn()
  });
}

test('uses the authorized object read and the returned Workspace folder', async () => {
  const getObject = jest.fn().mockResolvedValue({ metadata: { path: folder }, data: 'HTML report bytes' });
  const fragment = {};
  const render = jest.fn().mockReturnValue(fragment);
  const view = loadFile(getObject, render);
  view.refresh();
  await Promise.resolve();
  expect(getObject).toHaveBeenCalledWith(view.filepath, false);
  expect(render).toHaveBeenCalledWith('HTML report bytes', folder, view.ownerDocument);
  expect(view.viewer.set).toHaveBeenLastCalledWith('content', fragment);
  expect(view.previewFile).not.toHaveBeenCalled();
});

test('a denied content read shows an error without using the download iframe', async () => {
  const render = jest.fn();
  const view = loadFile(jest.fn().mockRejectedValue(new Error('permission denied')), render);
  view.refresh();
  await Promise.resolve();
  expect(view.viewer.set).toHaveBeenLastCalledWith('content', 'Unable to load report.');
  expect(render).not.toHaveBeenCalled();
  expect(view.previewFile).not.toHaveBeenCalled();
});

test('an unrelated filename retains the existing preview without a content RPC', () => {
  const getObject = jest.fn();
  const view = loadFile(getObject, jest.fn());
  view.file.metadata.name = 'index.html';
  view.refresh();
  expect(getObject).not.toHaveBeenCalled();
  expect(view.previewFile).toHaveBeenCalledWith(view.file, view.filepath);
});

test('a same-suffix file with a different report shape uses the existing iframe preview', async () => {
  const view = loadFile(jest.fn().mockResolvedValue({ metadata: { path: folder }, data: 'Other report' }), jest.fn().mockReturnValue(null));
  view.refresh();
  await Promise.resolve();
  expect(view.previewFile).toHaveBeenCalledWith(view.file, view.filepath);
});

test('a stale report read cannot replace the next file preview', async () => {
  const getObject = jest.fn().mockResolvedValue({ metadata: { path: folder }, data: 'Old report' });
  const render = jest.fn();
  const view = loadFile(getObject, render);
  view.refresh();
  view.file = { metadata: { type: 'html', name: 'other.html' } };
  view.refresh();
  await Promise.resolve();
  expect(render).not.toHaveBeenCalled();
  expect(view.previewFile).toHaveBeenCalledWith(view.file, view.filepath);
});
