/* eslint-env jest */
const fs = require('fs');
const path = require('path');

/**
 * A signed-out visitor can read public workspace folders: the Workspace
 * service answers ls / get / get_download_url without credentials. These run
 * the real WorkspaceManager.js with stand-ins for Dojo and the RPC layer.
 */

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'WorkspaceManager.js'), 'utf8');

/**
 * Load WorkspaceManager with a recording RPC. `answers` maps a method name to
 * a function(params) returning the result (or throwing to reject).
 */
function load(answers) {
  const calls = [];
  const rpcTokens = [];
  const RPC = (url, token) => {
    rpcTokens.push(token);
    return (method, params) => {
      calls.push({ method, params });
      const answer = answers && answers[method];
      if (!answer) return Promise.resolve([{}]);
      try { return Promise.resolve(answer(params)); } catch (e) { return Promise.reject(e); }
    };
  };
  const when = (value, ok, err) => (value && typeof value.then === 'function' ? value.then(ok, err) : ok(value));
  const stubs = {
    'dojo/_base/declare': (bases, props) => function Ctor() {
      return Object.assign(Object.create(props), {
        get(name) { calls.push({ get: name }); return null; }
      });
    },
    'dojo/_base/lang': { hitch: (o, f) => f.bind(o) },
    'dojo/_base/Deferred': { when },
    './jsonrpc': RPC,
    'dojo/promise/all': (list) => Promise.all(list),
    'dojo/topic': { publish: () => {} }
  };
  let manager;
  global.window = global.window || {};
  window.App = {};
  // eslint-disable-next-line no-new-func
  new Function('define', SRC)(function (deps, factory) {
    manager = factory.apply(null, deps.map((d) => stubs[d] || {}));
  });
  return { manager, calls, rpcTokens };
}

const WORKSHOP = '/ARWattam@patricbrc.org/BV-BRC Workshop';

/** An ObjectMeta tuple as Workspace.get / ls return it. */
function meta(name, parent) {
  return [name, 'folder', parent, '2022-07-19T20:02:49Z', 'id-' + name, 'ARWattam@patricbrc.org', 0, {}, {}, 'r', 'r', ''];
}

describe('WorkspaceManager.init without a token', () => {
  test('THE POINT: starts read-only instead of giving up', () => {
    const { manager, calls, rpcTokens } = load();
    manager.init('https://ws/', '', '');
    expect(manager.anonymous).toBe(true);
    expect(typeof manager.api).toBe('function');
    expect(rpcTokens).toEqual(['']);
    expect(manager.userId).toBe('');
    // nothing that needs a user is asked for
    expect(calls).toEqual([]);
  });

  test('a signed-in user is as before: token and id kept, current path requested', () => {
    const { manager, calls } = load();
    manager.init('https://ws/', 'un=a@b|sig', 'a@b');
    expect(manager.anonymous).toBe(false);
    expect(manager.token).toBe('un=a@b|sig');
    expect(manager.userId).toBe('a@b');
    expect(calls).toContainEqual({ get: 'currentPath' });
  });

  test('a token with no user id is still treated as signed out', () => {
    const { manager } = load();
    manager.init('https://ws/', 'tok', '');
    expect(manager.anonymous).toBe(true);
    expect(manager.userId).toBe('');
  });

  test('no service URL: nothing is set up', () => {
    const { manager } = load();
    manager.init('', 'tok', 'a@b');
    expect(manager.api).toBeUndefined();
  });
});

describe('listing public folders when signed out', () => {
  const featured = [
    { path: WORKSHOP, label: 'BV-BRC Workshop', href: '/workspace/public/x' },
    { path: '/gone@x/Removed', label: 'Removed', href: '/workspace/public/y' }
  ];

  function anonymousManager(answers) {
    const l = load(answers);
    window.App.featuredPublicFolders = featured;
    l.manager.init('https://ws/', '', '');
    return l;
  }

  test('THE POINT: the Public Workspaces page shows the featured folders; the service is not asked for a listing', async () => {
    const { manager, calls } = anonymousManager({
      'Workspace.get': (p) => {
        if (p[0].objects[0] === WORKSHOP) return [[[meta('BV-BRC Workshop', '/ARWattam@patricbrc.org/'), null]]];
        throw new Error('not found');
      }
    });
    const rows = await manager.getFolderContents('/', false, null, true);
    expect(rows).toHaveLength(1);
    // the path the grid links to is parent + name, as in an ls row
    expect(rows[0]).toMatchObject({
      name: 'BV-BRC Workshop', path: WORKSHOP, type: 'folder', user_permission: 'r'
    });
    expect(calls.map((c) => c.method)).toEqual(['Workspace.get', 'Workspace.get']);
    expect(calls.every((c) => c.params[0].metadata_only === true)).toBe(true);
  });

  test('one removed folder drops out; it does not fail the rest', async () => {
    const { manager } = anonymousManager({ 'Workspace.get': () => { throw new Error('nope'); } });
    expect(await manager.getFolderContents('/', false, null, true)).toEqual([]);
  });

  test('inside a folder it is an ordinary ls, signed out or not', async () => {
    const { manager, calls } = anonymousManager({
      'Workspace.ls': () => [{ [WORKSHOP]: [meta('Standard_Workshop', WORKSHOP + '/')] }]
    });
    const rows = await manager.getFolderContents(WORKSHOP, false, null, false);
    expect(rows.map((r) => r.name)).toEqual(['Standard_Workshop']);
    expect(calls.map((c) => c.method)).toEqual(['Workspace.ls']);
  });

  test('a signed-in user still gets the service\'s own public listing', async () => {
    const l = load({ 'Workspace.ls': () => [{ '/': [meta('Shared', '/o@x/')] }] });
    window.App.featuredPublicFolders = featured;
    l.manager.init('https://ws/', 'tok', 'u@x');
    l.calls.length = 0;
    const rows = await l.manager.getFolderContents('/', false, null, true);
    expect(rows.map((r) => r.name)).toEqual(['Shared']);
    expect(l.calls.map((c) => c.method)).toEqual(['Workspace.ls']);
  });

  test('THE POINT: list_permissions is never asked of the service for a signed-out visitor', () => {
    // An anonymous list_permissions on a public folder returns its whole share
    // list, users' email addresses included.
    const { manager, calls } = anonymousManager({ 'Workspace.list_permissions': () => [{}] });
    expect(manager.listPermissions([WORKSHOP])).toEqual({});
    expect(manager.listPermissions(WORKSHOP)).toEqual([]);
    expect(calls).toEqual([]);
  });

  test('a signed-in user still gets permissions', async () => {
    const l = load({ 'Workspace.list_permissions': () => [{ [WORKSHOP]: [['a@x', 'w']] }] });
    l.manager.init('https://ws/', 'tok', 'u@x');
    expect(await l.manager.listPermissions([WORKSHOP])).toEqual({ [WORKSHOP]: [['a@x', 'w']] });
  });
});

/** Reads of `<obj>.id` not behind `<obj> && <obj>.id`: they throw when there is no user. */
function unguardedReads(src, obj) {
  const esc = obj.replace(/\./g, '\\.');
  const reads = (src.match(new RegExp(esc + '\\.id', 'g')) || []).length;
  const guarded = (src.match(new RegExp(esc + ' && ' + esc + '\\.id', 'g')) || []).length;
  return reads - guarded;
}

describe('folder metadata carries the reader\'s permission under the name ActionBar checks', () => {
  // Listing rows have user_permission (metaListToObj); getObject / getObjects
  // returned only user_permissions, so ActionBar's "hide Upload / Add Folder /
  // Delete for a reader" rule never fired on the folder being viewed.
  const answers = { 'Workspace.get': () => [[[meta('BV-BRC Workshop', '/ARWattam@patricbrc.org/'), null]]] };

  test('THE POINT: getObject', async () => {
    const { manager } = load(answers);
    manager.init('https://ws/', '', '');
    const folder = await manager.getObject(WORKSHOP, true);
    expect(folder.user_permission).toBe('r');
    expect(folder.user_permissions).toBe('r'); // WorkspaceObjectSelector still reads this one
  });

  test('getObjects', async () => {
    const { manager } = load(answers);
    manager.init('https://ws/', '', '');
    const [folder] = await manager.getObjects([WORKSHOP], true);
    expect(folder.user_permission).toBe('r');
    expect(folder.user_permissions).toBe('r');
  });
});

describe('client wiring (source checks for code that needs a browser to run)', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', '..', rel), 'utf8');

  test('THE POINT: the /workspace route does not read user.id for a signed-out visitor', () => {
    // It used `_self.user.id`, which throws with no user, so a direct link to a
    // public folder never rendered.
    const src = read('app/p3app.js');
    const start = src.indexOf("Router.register('/workspace(/.*)'");
    const body = src.slice(start, src.indexOf('});', start));
    expect(unguardedReads(body, '_self.user')).toBe(0);
    expect(body).toContain("userId ? '/' + userId : '/public/'");
    expect(body).toContain("path = '/public' + path");
    expect(body).toContain('requireAuth = false');
  });

  test('THE POINT: a group is queried by its service path, not the URL form with the UI-only /public prefix', () => {
    // GenomeGroup(/public/owner/...) matched nothing: public groups were empty.
    const src = read('widget/WorkspaceBrowser.js');
    expect(src).toMatch(/var servicePath = this\.path\.replace\(\/\^\\\/public\(\?=\\\/\)\/, ''\)/);
    expect(src).toMatch(/GenomeGroup\(' \+ rqlValue\.encode\(servicePath\)/);
    expect(src).toMatch(/FeatureGroup\(' \+ rqlValue\.encode\(servicePath\)/);
    expect(src).not.toMatch(/(Genome|Feature)Group\(' \+ (rqlValue\.encode|encodeURIComponent)\(this\.path\)/);
  });

  test('the explorer view does not read user.id unguarded', () => {
    const src = read('widget/WorkspaceExplorerView.js');
    expect(unguardedReads(src, 'window.App.user')).toBe(0);
  });

  test('account-only actions are hidden when signed out, on both action bars', () => {
    const src = read('widget/WorkspaceBrowser.js');
    expect(src).toMatch(/requireAccount\(this\.actionPanel, ACCOUNT_ACTIONS\)/);
    expect(src).toMatch(/requireAccount\(this\.browserHeader, ACCOUNT_ACTIONS\)/);
    ['ToggleFavorite', 'Rerun', 'Copy', 'SplitItems'].forEach((a) => {
      expect(src).toContain("'" + a + "'");
    });
    // every named action is actually registered (a typo would hide nothing)
    const list = /var ACCOUNT_ACTIONS = \[([^\]]*)\]/.exec(src)[1].match(/'([A-Za-z]+)'/g).map((s) => s.replace(/'/g, ''));
    list.forEach((name) => {
      expect(src).toMatch(new RegExp("addAction\\('" + name + "'"));
    });
  });
});
