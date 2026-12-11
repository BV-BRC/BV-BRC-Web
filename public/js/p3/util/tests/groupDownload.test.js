/* eslint-env jest */
const fs = require('fs');
const path = require('path');

/**
 * Downloading the members of selected workspace groups through the wizard.
 *
 * Runs the real util/groupDownload.js, and the real DownloadExecutor to prove
 * the group query reaches the wire unchanged (its cleanQuery() rewrites query
 * text, and a rewrite of a group macro would silently match nothing).
 */
function loadAmd(file, stubFor) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  let exported;
  // eslint-disable-next-line no-new-func
  new Function('define', src)(function (deps, factory) { exported = factory.apply(null, deps.map(stubFor)); });
  return exported;
}

const created = [];
const rqlValue = loadAmd('rqlValue.js', () => undefined);
const groupDownload = loadAmd('groupDownload.js', (d) => (d === './rqlValue'
  ? rqlValue
  : ({ create: (o) => { created.push(o); return Object.assign({ id: 'q' }, o); } })));

const G1 = { type: 'genome_group', path: '/u@patricbrc.org/home/Genome Groups/Blochmannia' };
const G2 = { type: 'genome_group', path: '/u@patricbrc.org/home/Genome Groups/Wigglesworthia (2022)' };
const F1 = { type: 'feature_group', path: '/u@patricbrc.org/home/Feature Groups/Spike' };

describe('plan()', () => {
  test('one genome group: genomes, keyed by genome_id', () => {
    const p = groupDownload.plan([G1]);
    expect(p.kind.dataType).toBe('genome');
    expect(p.rqlQuery).toBe('in(genome_id,GenomeGroup(%2Fu%40patricbrc.org%2Fhome%2FGenome%20Groups%2FBlochmannia))');
  });

  test('one feature group: features, keyed by feature_id', () => {
    const p = groupDownload.plan([F1]);
    expect(p.kind.dataType).toBe('genome_feature');
    expect(p.rqlQuery).toBe('in(feature_id,FeatureGroup(%2Fu%40patricbrc.org%2Fhome%2FFeature%20Groups%2FSpike))');
  });

  test('THE POINT: several groups are one union of or(in(...), in(...)), not a nested tuple', () => {
    const p = groupDownload.plan([G1, G2]);
    expect(p.rqlQuery).toMatch(/^or\(in\(genome_id,GenomeGroup\(.*\)\),in\(genome_id,GenomeGroup\(.*\)\)\)$/);
    // the nested form matches nothing on the API (measured), so it must never be produced
    expect(p.rqlQuery).not.toMatch(/in\(genome_id,\(GenomeGroup/);
  });

  test('parentheses in a group name are encoded so they cannot end the macro argument', () => {
    const p = groupDownload.plan([G2]);
    expect(p.rqlQuery).toContain('Wigglesworthia%20%282022%29');
    expect(p.rqlQuery.match(/\(/g).length).toBe(2); // in( and GenomeGroup( only
  });

  test("THE POINT: a name with ' ( ) | # and spaces is strictly encoded and never quoted (RQL_VALUES.md rule A6)", () => {
    const p = groupDownload.plan([{ type: 'genome_group', path: "/u@patricbrc.org/home/Genome Groups/Bob's (2) #1|x" }]);
    expect(p.rqlQuery).toBe('in(genome_id,GenomeGroup(%2Fu%40patricbrc.org%2Fhome%2FGenome%20Groups%2FBob%27s%20%282%29%20%231%7Cx))');
    expect(p.rqlQuery).not.toContain("'");
    expect(p.rqlQuery).not.toContain('%22');
  });

  test('the same group selected twice is queried once', () => {
    const p = groupDownload.plan([G1, Object.assign({}, G1)]);
    expect(p.paths.length).toBe(1);
    expect(p.rqlQuery).not.toMatch(/^or\(/);
  });

  test('genome groups and feature groups cannot be downloaded together', () => {
    expect(groupDownload.plan([G1, F1])).toBeNull();
    expect(groupDownload.canDownload([G1, F1])).toBe(false);
  });

  test('empty selections, other types and items with no path give nothing', () => {
    expect(groupDownload.plan([])).toBeNull();
    expect(groupDownload.plan(null)).toBeNull();
    expect(groupDownload.plan([{ type: 'folder', path: '/x' }])).toBeNull();
    expect(groupDownload.plan([{ type: 'genome_group' }])).toBeNull();
    expect(groupDownload.canDownload([G1, G2])).toBe(true);
  });
});

describe('descriptorFor()', () => {
  beforeEach(() => { created.length = 0; });

  test('describes the whole set: no selected ids, so the wizard scope is all members', () => {
    const d = groupDownload.descriptorFor([G1, G2]);
    expect(d.dataType).toBe('genome');
    expect(d.primaryKey).toBe('genome_id');
    expect(d.selectedIds).toBeUndefined();
    expect(created[0].source).toBe('workspace_group');
  });

  test('names a single group after it and several by count', () => {
    expect(groupDownload.descriptorFor([G1]).name).toBe('Genome group: Blochmannia');
    expect(groupDownload.descriptorFor([G1, G2]).name).toBe('2 genome groups');
    expect(groupDownload.descriptorFor([F1]).name).toBe('Feature group: Spike');
  });

  test('a mixed selection has no descriptor', () => {
    expect(groupDownload.descriptorFor([G1, F1])).toBeNull();
  });
});

describe('what reaches the data API', () => {
  function postedQuery(descriptor) {
    const captured = {};
    const thenable = { then(ok) { if (ok) ok(''); return thenable; }, otherwise() { return thenable; } };
    const stubs = {
      _default() {},
      'dojo/_base/declare'() {},
      'dojo/_base/lang': { mixin: Object.assign },
      'dojo/Deferred': function () {
        let settled = null; const oks = []; const errs = [];
        this.resolve = (v) => { settled = { ok: true, v }; oks.forEach((f) => f(v)); };
        this.reject = (e) => { settled = { ok: false, v: e }; errs.forEach((f) => f(e)); };
        this.then = (ok, err) => { if (settled) { if (settled.ok) { if (ok) ok(settled.v); } else if (err) err(settled.v); } else { if (ok) oks.push(ok); if (err) errs.push(err); } return this; };
        this.promise = this;
      },
      'dojo/when': (v, cb) => { if (cb) cb(v); return v; },
      'dojo/request/xhr': { post(url, opts) { captured.data = opts && opts.data; return thenable; } },
      'dojo/dom-construct': { create() { return { submit() {}, appendChild() {} }; }, destroy() {} },
      'dojo/topic': { publish() {} },
      './DownloadFormats': {
        getFormat: () => ({ id: 'tsv', mimeType: 'text/tsv', extension: '.tsv' }),
        getUniqueKey: () => descriptor.primaryKey,
        getDataTypeConfig: () => ({})
      },
      FileSaver() {}
    };
    global.window = { App: { dataServiceURL: '/api/data' } };
    global.document = { body: {} };
    const src = fs.readFileSync(path.join(__dirname, '..', 'DownloadExecutor.js'), 'utf8');
    let Executor;
    // eslint-disable-next-line no-new-func
    new Function('define', src)(function (deps, factory) { Executor = factory.apply(null, deps.map((d) => stubs[d] || stubs._default)); });
    Executor.execute({ format: 'tsv', dataType: descriptor.dataType, scope: 'all', rqlQuery: descriptor.rqlQuery, primaryKey: descriptor.primaryKey }, { forceClientSide: true });
    delete global.window; delete global.document;
    return captured.data || '';
  }

  test('THE POINT: the group query is sent intact, with the sort the cursor export needs', () => {
    const d = groupDownload.descriptorFor([G1, G2]);
    const q = postedQuery(d);
    expect(q).toContain(d.rqlQuery);
    expect(q).toMatch(/sort\(\+genome_id\)/);
  });

  test('a feature group is sent against feature_id', () => {
    const d = groupDownload.descriptorFor([F1]);
    const q = postedQuery(d);
    expect(q).toContain(d.rqlQuery);
    expect(q).toMatch(/sort\(\+feature_id\)/);
  });
});

describe('WorkspaceBrowser wiring', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'widget', 'WorkspaceBrowser.js'), 'utf8');

  test('THE POINT: the DWNLD action for groups opens the wizard and takes several groups', () => {
    const block = src.slice(src.indexOf("addAction('SelectDownloadTable'"));
    const action = block.slice(0, block.indexOf('}, false);'));
    expect(action).toMatch(/multiple: true/);
    expect(action).toMatch(/validTypes: \['genome_group', 'feature_group'\]/);
    expect(action).toMatch(/groupDownload\.descriptorFor\(selection\)/);
    expect(action).toMatch(/UnifiedDownloadWizard\.show\(/);
    // a mixed selection must not offer it: allowMultiTypes would bypass that
    expect(action).not.toMatch(/allowMultiTypes/);
  });

  test('the legacy Text/CSV/Excel menu and its 25,000-row cap are gone from the selection path', () => {
    expect(src).not.toMatch(/downloadTTSelect\b/);
    expect(src).not.toMatch(/limit\(25000\)&http_download/);
  });

  test('the display-only /public prefix is not sent: the Workspace service has never heard of it', () => {
    const p = groupDownload.plan([{ type: 'genome_group', path: '/public/u@patricbrc.org/home/Genome Groups/G1' }]);
    expect(p.rqlQuery).toBe('in(genome_id,GenomeGroup(%2Fu%40patricbrc.org%2Fhome%2FGenome%20Groups%2FG1))');
  });
});
