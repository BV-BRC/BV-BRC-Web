/* eslint-env jest */
/**
 * Outbreak map popups (Mpox, Measles, H5N1): the "view these genomes" links carry a #filter= fragment. The browser
 * leaves a bare ' or ( ) in a fragment alone and the genomes grid sends it on as it is, so every value in it must be
 * quoted and strictly encoded (RQL_VALUES.md A1, A2). The location used to be pasted in raw, split from a
 * "State, Country" label on its comma. Runs the real widget source with stand-ins for Dojo.
 */
const fs = require('fs');
const path = require('path');
const { lint } = require('../../../../../lib/rqlLint');

const P3 = path.join(__dirname, '..', '..');

function loadAmd(rel, stub) {
  const src = fs.readFileSync(path.join(P3, rel), 'utf8');
  let out;
  // eslint-disable-next-line no-new-func
  new Function('define', src)(function (deps, factory) { out = factory.apply(null, deps.map(stub || (() => undefined))); });
  return out;
}

const rqlValue = loadAmd('util/rqlValue.js');
const locationFilter = loadAmd('widget/outbreaks/locationFilter.js', (d) => (d === '../../util/rqlValue' ? rqlValue : undefined));

describe('outbreaks/locationFilter', () => {
  test('country only, and state plus country', () => {
    expect(locationFilter('', 'USA')).toBe(',eq(isolation_country,%22USA%22)');
    expect(locationFilter('Texas', 'USA')).toBe(',eq(state_province,%22Texas%22),eq(isolation_country,%22USA%22)');
  });

  test("THE POINT: ' ( ) & , ; in a name are encoded, and a comma does not split the name", () => {
    const f = locationFilter("Cote d'Ivoire (north), region", 'Korea, Republic of');
    expect(f).toBe(',eq(state_province,%22Cote%20d%27Ivoire%20%28north%29%2C%20region%22),eq(isolation_country,%22Korea%2C%20Republic%20of%22)');
    expect(f).toMatch(/^[%A-Za-z0-9_.~,()-]+$/);
  });
});

const genomesFor = (extra) => [Object.assign({ genome_name: 'g1', state_province: 'texas', isolation_country: 'USA', clade: 'Ib',
  host_common_name: 'Human' }, extra)];

function widget(name, genomes) {
  const created = [];
  const infoArgs = [];
  let mapData;
  function Stub(o) { Object.assign(this, o); this.set = (k, v) => { if (k === 'data') mapData = v; }; this.domNode = { innerHTML: '' }; }
  function Info(o) { infoArgs.push(o); this.cladeDetailsPoint = {}; this.domNode = { innerHTML: '' }; }
  const xhr = { get: (url) => (/\/genome\//.test(url)
    ? { then: (cb) => { xhr.done = cb(genomes); return { catch() {} }; } }
    : { then: () => ({ catch() {} }) }) };
  const proto = loadAmd('widget/outbreaks/' + name + '/index.js', (d) => {
    if (d === 'dojo/_base/declare') return (b, p) => p;
    if (d === 'dojo/_base/lang') return { hitch: (o, f) => f.bind(o), mixin: Object.assign };
    if (d === 'dojo/request/xhr') return xhr;
    if (d === 'dojo/dom-construct') return { create: (tag, attrs) => { const n = Object.assign({ tag }, attrs); created.push(n); return n; } };
    if (d === '../../../util/PathJoin') return (...a) => a.join('/');
    if (d === '../../../auth/authHeaders') return () => 't';
    if (d === '../../../util/rqlValue') return rqlValue;
    if (d === '../locationFilter') return locationFilter;
    if (d === '../OutbreaksGeoMapInfo') return Info;
    if (/^dojo\/text!/.test(d)) return '';
    if (/^\.\.\/(Outbreaks|\.\.\/viewer)/.test(d) || /Outbreaks/.test(d)) return Stub;
    return Stub;
  });
  const self = Object.assign(Object.create(proto), { state: {}, viewer: { id: 'v', addChild() {} }, inherited() {}, index: 0 });
  self.postCreate();
  return xhr.done.then(() => ({ self, mapData, created, infoArgs }));
}

describe.each([['Mpox', 'Ib'], ['Measles', 'D8'], ['H5N1', null]])('%s popup links', (name, clade) => {
  const field = name === 'Measles' ? 'subclade' : 'clade';
  const g = (extra) => genomesFor(Object.assign({ [field]: clade || undefined, subtype: 'H5N1' }, extra));

  test("THE POINT: a place name with ' ( ) , is encoded and its state and country are not split on the comma", async () => {
    const { self, mapData, infoArgs } = await widget(name, g({ state_province: "Cote d'Ivoire (north)", isolation_country: 'Korea, Republic of' }));
    const key = Object.keys(mapData).find((k) => /ivoire/i.test(k) && /Korea/.test(k));
    expect(key).toBeDefined();
    const meta = mapData[key];
    meta.location = key;
    self.infoWindowContent({ metadata: meta, latitude: 0, longitude: 0 });
    const lf = infoArgs[0].locationFilter;
    expect(lf).toBe(",eq(state_province,%22Cote%20d%27ivoire%20%28north%29%22),eq(isolation_country,%22Korea%2C%20Republic%20of%22)");
    expect(lint('and(' + 'eq(genome_status,%22Complete%22)' + lf + ')')).toEqual([]);
  });

  test('a country-only marker filters on the country alone', async () => {
    const { self, mapData, infoArgs } = await widget(name, g({ state_province: '', isolation_country: "Cote d'Ivoire" }));
    const meta = mapData["Cote d'Ivoire"];
    expect(meta).toBeDefined();
    meta.location = "Cote d'Ivoire";
    self.infoWindowContent({ metadata: meta, latitude: 0, longitude: 0 });
    expect(infoArgs[0].locationFilter).toBe(',eq(isolation_country,%22Cote%20d%27Ivoire%22)');
  });

  if (clade) {
    test("a clade with ' ( ) in its name is quoted and strictly encoded in the row link", async () => {
      const { self, mapData, created } = await widget(name, g({ [field]: "Ib (it's)", state_province: '', isolation_country: 'USA' }));
      const meta = mapData.USA; meta.location = 'USA';
      self.infoWindowContent({ metadata: meta, latitude: 0, longitude: 0 });
      const href = created.filter((n) => n.href).pop().href;
      expect(href).toContain(`eq(${field},%22Ib%20%28it%27s%29%22)`);
      expect(href).not.toMatch(/'/);
    });
  } else {
    test('a host name is encoded in a row of values for the template, not pasted into it', async () => {
      const { self, mapData, infoArgs } = await widget(name, g({ host_common_name: "Bird's-foot (wild)", state_province: '', isolation_country: 'USA' }));
      const meta = mapData.USA; meta.location = 'USA';
      self.infoWindowContent({ metadata: meta, latitude: 0, longitude: 0 });
      expect(infoArgs[0].metadata.hostRows).toEqual([{ name: "Bird's-foot (wild)", count: 1, value: '%22Bird%27s-foot%20%28wild%29%22' }]);
      const tpl = fs.readFileSync(path.join(P3, 'widget/outbreaks/H5N1/OutbreaksGeoMapInfo.html'), 'utf8');
      expect(tpl).toContain('eq(host_common_name,{{ host.value }})');
      expect(tpl).not.toMatch(/host_common_name,"/);
    });
  }
});
