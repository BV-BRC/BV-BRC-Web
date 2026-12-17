/* eslint-env jest */
/**
 * The vendored bvbrc_js_client's query(): what it sends and how it reads the answer. node-fetch is replaced by a fake
 * so no network is used (the client's own mocha tests in public/js/bvbrc_js_client/test call the live API).
 *
 * See BV-BRC-API Docs/DISTRIBUTED_PAGING_DEFECT-2026-12.md: Content-Range is missing on some large-limit responses.
 */
const mockCalls = [];
let mockReply;

jest.mock('node-fetch', () => (url, opts) => { mockCalls.push({ url, opts }); return Promise.resolve(mockReply); }, { virtual: true });

const Service = require('../../public/js/bvbrc_js_client/src');
const QueryResult = require('../../public/js/bvbrc_js_client/src/query_result');
const errors = require('../../public/js/bvbrc_js_client/src/errors');

function response(rows, headers, text) {
  const h = {};
  Object.keys(headers || {}).forEach((k) => { h[k.toLowerCase()] = headers[k]; });
  return {
    ok: true,
    status: 200,
    headers: { get: (k) => (h[String(k).toLowerCase()] === undefined ? null : h[String(k).toLowerCase()]) },
    json: () => Promise.resolve(rows),
    text: () => Promise.resolve(text || JSON.stringify(rows))
  };
}

const svc = new Service('https://api.example/api', 'TOKEN');
beforeEach(() => { mockCalls.length = 0; });

describe('reading the answer', () => {
  test('THE POINT: no Content-Range is not an error, and the total is unknown rather than the size of the page', async () => {
    mockReply = response([{ feature_id: 'a' }, { feature_id: 'b' }], {});
    const r = await svc.query('genome_feature', 'eq(taxon_id,83332)', { limit: 25000 });
    expect(r).toBeInstanceOf(QueryResult);
    expect(r.items).toHaveLength(2);
    expect(r.start).toBe(0);
    expect(r.total_items).toBeUndefined();
  });

  test('with no header the start is what the caller asked for', async () => {
    mockReply = response([{ x: 1 }], {});
    const r = await svc.query('genome_feature', 'eq(a,b)', { limit: 10, start: 30 });
    expect(r.start).toBe(30);
  });

  test('a Content-Range is read: start and total', async () => {
    mockReply = response([{ x: 1 }], { 'Content-Range': 'items 10000-20000/41779' });
    const r = await svc.query('genome_feature', 'eq(a,b)', { limit: 10000, start: 10000 });
    expect(r.start).toBe(10000);
    expect(r.total_items).toBe(41779);
  });

  test('a real total of 0 is kept', async () => {
    mockReply = response([], { 'Content-Range': 'items 0-0/0' });
    const r = await svc.query('genome', 'eq(a,b)');
    expect(r.total_items).toBe(0);
  });

  test('"application/json; charset=utf-8" is still a QueryResult, not a string', async () => {
    mockReply = response([{ x: 1 }], { 'Content-Range': 'items 0-1/1' });
    const r = await svc.query('genome', 'eq(a,b)', { accept: 'application/json; charset=utf-8' });
    expect(r).toBeInstanceOf(QueryResult);
  });
});

describe('what it sends', () => {
  test('limit 0 is sent: it is a limit, not an absent one', async () => {
    mockReply = response([], { 'Content-Range': 'items 0-0/5' });
    await svc.query('genome', 'eq(a,b)', { limit: 0 });
    expect(decodeURIComponent(mockCalls[0].url)).toContain('&limit(0,0)');
  });

  test('no limit option sends no limit', async () => {
    mockReply = response([], {});
    await svc.query('genome', 'eq(a,b)');
    expect(mockCalls[0].url).not.toContain('limit(');
  });

  test('limit and start become limit(n,start) in RQL', async () => {
    mockReply = response([], {});
    await svc.query('genome', 'eq(a,b)', { limit: 9999, start: 19998, select: ['genome_id'] });
    expect(mockCalls[0].url).toContain('&limit(9999,19998)&select(genome_id)');
  });

  test('THE POINT: a Solr query is form-encoded, so & + % in it are data', async () => {
    mockReply = response([], {});
    await svc.query('genome_feature', 'product:"A & B + C 100%"', { query_lang: 'solr', limit: 5, select: ['patric_id', 'gene'] });
    const url = mockCalls[0].url;
    expect(url).toContain('q=product%3A%22A%20%26%20B%20%2B%20C%20100%25%22');
    expect(url).toContain('&rows=5&start=0&fl=patric_id,gene');
  });

  test('an unknown query language throws the intended error, not "Class constructor cannot be invoked without new"', async () => {
    await expect(svc.query('genome', 'x', { query_lang: 'sql' })).rejects.toBeInstanceOf(errors.InvalidQueryLanguage);
  });
});
