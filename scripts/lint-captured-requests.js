#!/usr/bin/env node
'use strict';
/**
 * Lint the RQL in requests recorded from a running page against p3_api/Docs/RQL_VALUES.md.
 *
 *   node scripts/lint-captured-requests.js capture.json [--all]
 *
 * capture.json is a list of  { method, url, body, status, page, headers, source? }  as recorded by the
 * in-page hook (see "Runtime capture" below). Each request's RQL is the query string of its URL, and, for
 * a POST with an rqlquery content type, its body. Links and navigations recorded as { href } are linted too.
 *
 * Runtime capture: in a signed-in page, wrap XMLHttpRequest.prototype.open/send and window.fetch to push
 * {method,url,body,headers,page} onto window.__rqlLog, drive the UI, then save window.__rqlLog to a file.
 * Static source scanning (lib/rqlSites.js) cannot see queries assembled at run time; this can.
 */
const fs = require('fs');
const { lint } = require('../lib/rqlLint');

const file = process.argv[2];
if (!file) { console.error('usage: lint-captured-requests.js capture.json [--all]'); process.exit(2); }
const showAll = process.argv.includes('--all');
const items = JSON.parse(fs.readFileSync(file, 'utf8'));

function rqlOf(it) {
  const out = [];
  if (it.href) {
    const q = it.href.indexOf('?') >= 0 ? it.href.slice(it.href.indexOf('?') + 1) : '';
    const h = it.href.indexOf('#') >= 0 ? it.href.slice(it.href.indexOf('#') + 1) : '';
    if (q) out.push(['href-query', q.split('#')[0]]);
    const fm = /(?:^|&)filter=([^&]*)/.exec(h);
    if (fm && fm[1] !== 'false') out.push(['href-filter', fm[1]]);
    return out;
  }
  const u = it.url || '';
  const qi = u.indexOf('?');
  if (qi >= 0) out.push(['url', u.slice(qi + 1)]);
  const ct = (it.headers && (it.headers['content-type'] || it.headers['Content-Type'])) || '';
  if (it.body && /rqlquery/.test(ct)) out.push(['body', it.body]);
  return out;
}

const seen = new Map();
let n = 0;
for (const it of items) {
  for (const [where, rql] of rqlOf(it)) {
    if (!/[a-z_]+\(/.test(rql)) continue;
    n++;
    const findings = lint(rql);
    const key = where + ' ' + rql;
    if (!seen.has(key)) seen.set(key, { where, rql, findings, status: it.status, page: it.page, count: 0 });
    seen.get(key).count++;
  }
}

const rows = [...seen.values()];
const bad = rows.filter((r) => r.findings.length);
const failed = rows.filter((r) => r.status >= 400);
console.log(`${items.length} recorded, ${n} RQL strings, ${rows.length} distinct; ${bad.length} break a rule; ${failed.length} came back 4xx/5xx`);
for (const r of rows) {
  if (!r.findings.length && !showAll && !(r.status >= 400)) continue;
  const short = r.rql.length > 230 ? r.rql.slice(0, 230) + '…(' + r.rql.length + ')' : r.rql;
  console.log('\n[' + r.where + (r.status ? ' ' + r.status : '') + (r.count > 1 ? ' x' + r.count : '') + '] ' + (r.page || ''));
  console.log('  ' + short);
  for (const f of r.findings) console.log('  - ' + f.rule + ' ' + f.op + '(' + f.field + ',…): ' + f.message + '   ' + String(f.value).slice(0, 80));
}
