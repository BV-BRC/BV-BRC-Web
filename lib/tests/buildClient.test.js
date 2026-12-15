/* eslint-env jest */
/**
 * buildClient.sh --skip-auspice. The real script runs in a scratch tree with stand-ins for git, npx, the bundler and the
 * Dojo build, so the test checks which steps run and what it says, without a ten-minute build.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', '..', 'buildClient.sh');
const PINNED = /ARCHAEOPTERYX_SHA="([0-9a-f]+)"/.exec(fs.readFileSync(SCRIPT, 'utf8'))[1];

function put(file, body, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body, { mode: mode || 0o644 });
}

/** A scratch repo. opts.dist: 'none' | 'fresh' | 'stale' (an input newer than dist/index.html) */
function scratch(opts) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'buildclient-'));
  const log = path.join(root, 'calls.log');
  fs.copyFileSync(SCRIPT, path.join(root, 'buildClient.sh'));
  put(path.join(root, 'bin', 'git'), '#!/bin/sh\necho "git $*" >> "$LOG"\n[ "$1" = "rev-parse" ] && echo ' + PINNED + '\nexit 0\n', 0o755);
  put(path.join(root, 'bin', 'npx'), '#!/bin/sh\necho "npx $* (in $(basename $(pwd)))" >> "$LOG"\nexit 0\n', 0o755);
  put(path.join(root, 'public/js/bundle/make_bundle2.sh'), 'echo "bundle $*" >> "$LOG"\n');
  put(path.join(root, 'public/js/util/buildscripts/build.sh'), '#!/bin/sh\necho "dojo build" >> "$LOG"\n', 0o755);
  fs.mkdirSync(path.join(root, 'public/js/archaeopteryx/archaeopteryx-js'), { recursive: true });
  put(path.join(root, 'public/js/auspice-custom/index.html'), '<html></html>');
  put(path.join(root, 'public/js/auspice-custom/extend/config.json'), '{}');
  put(path.join(root, 'node_modules/auspice/package.json'), '{"name":"auspice"}');
  const old = new Date(Date.now() - 3600 * 1000);
  const dist = path.join(root, 'public/js/auspice-custom/dist/index.html');
  if (opts.dist !== 'none') {
    put(dist, '<html>built</html>');
    // inputs older than the build, unless the case wants a stale one
    ['public/js/auspice-custom/index.html', 'public/js/auspice-custom/extend/config.json', 'node_modules/auspice/package.json']
      .forEach((f) => fs.utimesSync(path.join(root, f), old, old));
    if (opts.dist === 'stale') {
      const newer = new Date(Date.now() + 60 * 1000);
      fs.utimesSync(path.join(root, 'public/js/auspice-custom/extend/config.json'), newer, newer);
    }
  }
  return { root, log };
}

function run(args, opts, env) {
  const s = scratch(opts || { dist: 'fresh' });
  const r = spawnSync('sh', ['buildClient.sh'].concat(args || []), {
    cwd: s.root, encoding: 'utf8',
    env: Object.assign({ PATH: path.join(s.root, 'bin') + ':' + process.env.PATH, LOG: s.log }, env || {})
  });
  const calls = fs.existsSync(s.log) ? fs.readFileSync(s.log, 'utf8') : '';
  fs.rmSync(s.root, { recursive: true, force: true });
  return { status: r.status, out: r.stdout, err: r.stderr, calls };
}

describe('buildClient.sh', () => {
  test('with no option it builds Auspice, as before', () => {
    const r = run([]);
    expect(r.status).toBe(0);
    expect(r.calls).toContain('dojo build');
    expect(r.calls).toContain('npx auspice build --extend ./extend/config.json (in auspice-custom)');
    expect(r.out).toContain('Building Auspice frontend...');
    expect(r.out.trim().split('\n').pop()).toBe('Done');
  });

  test('THE POINT: --skip-auspice still does the Dojo build and the bundle, and skips only Auspice', () => {
    const r = run(['--skip-auspice']);
    expect(r.status).toBe(0);
    expect(r.calls).toContain('bundle --if-needed');
    expect(r.calls).toContain('dojo build');
    expect(r.calls).not.toContain('npx');
    expect(r.out).toContain('Skipping the Auspice frontend build');
    expect(r.out).not.toContain('Building Auspice frontend');
    expect(r.out.trim().split('\n').pop()).toBe('Done');
    expect(r.err).toBe('');
  });

  test('SKIP_AUSPICE=1 in the environment does the same, and SKIP_AUSPICE=0 does not skip', () => {
    expect(run([], { dist: 'fresh' }, { SKIP_AUSPICE: '1' }).calls).not.toContain('npx');
    expect(run([], { dist: 'fresh' }, { SKIP_AUSPICE: '0' }).calls).toContain('npx auspice build');
  });

  test('skipping with no earlier build warns that the viewer will show its "not built" page', () => {
    const r = run(['--skip-auspice'], { dist: 'none' });
    expect(r.status).toBe(0);
    expect(r.calls).not.toContain('npx');
    expect(r.err).toContain('no earlier Auspice build');
    expect(r.err).toContain('npm run build:nextstrain');
  });

  test('skipping when an Auspice input is newer than the last build warns, and names the file', () => {
    const r = run(['--skip-auspice'], { dist: 'stale' });
    expect(r.status).toBe(0);
    expect(r.calls).not.toContain('npx');
    expect(r.err).toContain('is newer than the last Auspice build');
    expect(r.err).toContain('auspice-custom/extend/config.json');
  });

  test('skipping with an up-to-date build says nothing alarming', () => {
    expect(run(['--skip-auspice'], { dist: 'fresh' }).err).toBe('');
  });

  test('an unknown option stops before any slow work, and --help prints usage', () => {
    const bad = run(['--skp-auspice']);
    expect(bad.status).toBe(2);
    expect(bad.err).toContain('unknown option: --skp-auspice');
    expect(bad.calls).toBe('');
    const help = run(['--help']);
    expect(help.status).toBe(0);
    expect(help.out).toContain('--skip-auspice');
    expect(help.calls).toBe('');
  });
});
