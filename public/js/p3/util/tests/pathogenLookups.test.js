/* eslint-env jest */
/**
 * The Priority Pathogens and Vaccine Strains tables link each cell to a taxon or genome page. A cold view of Priority
 * Pathogens is about 520 cells, and each one used to send its own request the moment it rendered (one browser, one
 * second, 278 requests, which the API's admission control shed). The asks of one moment now go out together.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function load(file, deps) {
  let out;
  // eslint-disable-next-line no-new-func
  new Function('define', fs.readFileSync(path.join(ROOT, file), 'utf8'))(function (d, f) {
    out = f.apply(null, d.map((n) => deps[n]));
  });
  return out;
}

const rqlValue = load('util/rqlValue.js', {});

/** A lookups module whose POSTs are answered by `answer(collection, body)`; every POST is recorded. */
function setup(answer) {
  const posts = [];
  const request = {
    post: (url, opts) => {
      const collection = /\/api\/([a-z_]+)\/$/.exec(url)[1];
      posts.push({ collection, body: opts.data, url });
      return Promise.resolve(answer(collection, opts.data));
    }
  };
  global.window = { App: { dataAPI: 'https://x.example/api' } };
  const lookups = load('util/pathogenLookups.js', { 'dojo/request': request, './rqlValue': rqlValue });
  return { lookups, posts };
}

const decoded = (body) => decodeURIComponent(body);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

describe('taxon names', () => {
  test('THE POINT: hundreds of cells asking at once are one request per rank', async () => {
    const { lookups, posts } = setup(() => []);
    const orders = [];
    for (let i = 0; i < 60; i++) orders.push('Order' + i);
    const species = [];
    for (let i = 0; i < 250; i++) species.push('Species number ' + i);
    await Promise.all([
      ...orders.map((n) => lookups.taxonId('order', n)),
      ...species.map((n) => lookups.taxonId('species', n))
    ]);
    // 60 orders: 1 request; 250 species: 3 requests of at most 100 names
    expect(posts.filter((p) => /taxon_rank,order/.test(p.body))).toHaveLength(1);
    expect(posts.filter((p) => /taxon_rank,species/.test(p.body))).toHaveLength(3);
    expect(posts).toHaveLength(4);
    posts.forEach((p) => expect(p.collection).toBe('taxonomy'));
  });

  test('the request names the rank, lists the names strictly encoded and quoted, and asks for two fields', async () => {
    const { lookups, posts } = setup(() => []);
    await Promise.all([lookups.taxonId('genus', "Hantavirus (Sin Nombre)"), lookups.taxonId('genus', 'Bird\'s virus')]);
    expect(posts[0].body).toBe('eq(taxon_rank,genus)&in(taxon_name,(%22Hantavirus%20%28Sin%20Nombre%29%22,%22Bird%27s%20virus%22))' +
      '&select(taxon_id,taxon_name)&limit(25)');
    expect(posts[0].body).not.toContain("'");
  });

  test('each name gets its own taxon id; matching ignores case; an unknown name is null', async () => {
    const { lookups } = setup(() => [
      { taxon_id: 11320, taxon_name: 'Influenza A virus' },
      { taxon_id: 11308, taxon_name: 'Orthomyxoviridae' }
    ]);
    const [a, b, c] = await Promise.all([
      lookups.taxonId('species', 'influenza a VIRUS'),
      lookups.taxonId('species', 'Orthomyxoviridae'),
      lookups.taxonId('species', 'No such virus')
    ]);
    expect(a).toBe('11320');
    expect(b).toBe('11308');
    expect(c).toBeNull();
  });

  test('a name with two taxa at the rank takes the first, as the old single lookup did', async () => {
    const { lookups } = setup(() => [{ taxon_id: 1, taxon_name: 'Dup' }, { taxon_id: 2, taxon_name: 'Dup' }]);
    expect(await lookups.taxonId('genus', 'Dup')).toBe('1');
  });

  test('an answer is remembered: asking again, even later, sends nothing', async () => {
    const { lookups, posts } = setup(() => [{ taxon_id: 5, taxon_name: 'A' }]);
    await lookups.taxonId('genus', 'A');
    await lookups.taxonId('genus', 'A');
    await wait(60);
    await lookups.taxonId('genus', 'A');
    expect(posts).toHaveLength(1);
  });

  test('asks that arrive in separate moments are separate requests', async () => {
    const { lookups, posts } = setup(() => []);
    await lookups.taxonId('genus', 'A');
    await wait(60);
    await lookups.taxonId('genus', 'B');
    expect(posts).toHaveLength(2);
  });

  test('a failed request answers null and is forgotten, so a later ask tries again', async () => {
    let fail = true;
    const { lookups, posts } = setup(() => {
      if (fail) throw new Error('429');
      return [{ taxon_id: 7, taxon_name: 'A' }];
    });
    expect(await lookups.taxonId('genus', 'A')).toBeNull();
    fail = false;
    await wait(40);
    expect(await lookups.taxonId('genus', 'A')).toBe('7');
    expect(posts).toHaveLength(2);
  });
});

describe('GenBank accessions', () => {
  test('THE POINT: many accessions are one request to genome, and each finds the genome that lists it', async () => {
    const { lookups, posts } = setup(() => [
      { genome_id: '11320.1', genbank_accessions: ['CY113469', 'AF008668'] },
      { genome_id: '9606.2', genbank_accessions: 'KF356051' }
    ]);
    const accs = ['AF008668', 'KF356051', 'cy113469', 'ZZ999999'];
    const out = await Promise.all(accs.map((a) => lookups.genomeId(a)));
    expect(out).toEqual(['11320.1', '9606.2', '11320.1', null]);
    expect(posts).toHaveLength(1);
    expect(posts[0].collection).toBe('genome');
    expect(decoded(posts[0].body)).toBe('in(genbank_accessions,("AF008668","KF356051","cy113469","ZZ999999"))' +
      '&select(genome_id,genbank_accessions)&limit(25)');
  });

  test('a genome that lists two of the requested accessions answers both', async () => {
    const { lookups } = setup(() => [{ genome_id: 'G1', genbank_accessions: ['A1', 'A2'] }]);
    const [x, y] = await Promise.all([lookups.genomeId('A1'), lookups.genomeId('A2')]);
    expect([x, y]).toEqual(['G1', 'G1']);
  });
});

describe('the batcher', () => {
  test('the limit grows with the names (more than one match each is allowed) up to the API ceiling', async () => {
    const { lookups, posts } = setup(() => []);
    const names = [];
    for (let i = 0; i < 100; i++) names.push('N' + i);
    await Promise.all(names.map((n) => lookups.taxonId('family', n)));
    expect(posts[0].body).toMatch(/&limit\(300\)$/);
  });
});

describe('the two grids use it and make no requests of their own', () => {
  const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  test.each(['widget/PriorityPathogenGrid.js', 'widget/VaccineStrainGrid.js'])('%s', (f) => {
    const src = read(f);
    expect(src).toContain('util/pathogenLookups');
    expect(src).not.toMatch(/\bfetch\(/);
    expect(src).not.toMatch(/taxonomy\/\?|genome\/\?/);
  });
});
