/* eslint-env jest */
// An absolute dataServiceURL together with queryLogDir used to be mounted as a path; Express 5 throws on that at startup.
const { spawnSync } = require('child_process');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const load = (url) => spawnSync(process.execPath, ['-e', "require('./app'); console.log('LOADED'); process.exit(0)"], {
  cwd: root,
  encoding: 'utf8',
  env: Object.assign({}, process.env, { dataServiceURL: url, queryLogDir: os.tmpdir() })
});

test('an absolute dataServiceURL with queryLogDir set still boots', () => {
  const r = load('https://alpha.bv-brc.org/api');
  expect(r.stdout).toContain('LOADED');
  expect(r.stderr).not.toContain('Missing parameter name');
});

test('a local-path dataServiceURL with queryLogDir set still boots', () => {
  expect(load('/api').stdout).toContain('LOADED');
});
