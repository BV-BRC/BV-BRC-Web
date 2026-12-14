#!/usr/bin/env node
'use strict';
/**
 * Report every place the client builds RQL from a non-literal value and grade it against
 * p3_api/Docs/RQL_VALUES.md.
 *
 *   node scripts/audit-rql-values.js                 summary + every flagged / review site, by file
 *   node scripts/audit-rql-values.js --all           include the ok sites
 *   node scripts/audit-rql-values.js --json          machine-readable
 *   node scripts/audit-rql-values.js --update-baseline
 *                                                    rewrite lib/tests/rqlSites.baseline.json to match the code now.
 *                                                    Do this only after FIXING sites (the baseline should shrink);
 *                                                    never to make a new flagged site pass.
 */
const fs = require('fs');
const path = require('path');
const { scan, siteKey } = require('../lib/rqlSites');

const root = path.join(__dirname, '..');
const baselinePath = path.join(root, 'lib', 'tests', 'rqlSites.baseline.json');
const args = new Set(process.argv.slice(2));

const result = scan(root);
const needsWork = result.sites.filter((s) => s.grade === 'flag' || s.grade === 'review');

function baselineFrom(sites, unknownOperators) {
  const counts = {};
  for (const s of sites) counts[siteKey(s)] = (counts[siteKey(s)] || 0) + 1;
  const ops = {};
  for (const u of unknownOperators) ops[u.file + ' | ' + u.operator] = (ops[u.file + ' | ' + u.operator] || 0) + 1;
  const sorted = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
  return {
    _about: 'Sites that build RQL without rql-value encoding, as of the last --update-baseline. This list should only shrink. See scripts/audit-rql-values.js.',
    sites: sorted(counts),
    unknownOperators: sorted(ops)
  };
}

if (args.has('--update-baseline')) {
  fs.writeFileSync(baselinePath, JSON.stringify(baselineFrom(needsWork, result.unknownOperators), null, 2) + '\n');
  console.log('wrote ' + path.relative(root, baselinePath) + ': ' + needsWork.length + ' sites, ' + result.unknownOperators.length + ' unknown-operator sites');
  process.exit(0);
}

if (args.has('--json')) {
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}

const grades = {};
for (const s of result.sites) grades[s.grade] = (grades[s.grade] || 0) + 1;
console.log('scanned ' + result.files + ' files, ' + result.sites.length + ' value sites');
console.log('  ok (rqlValue):     ' + (grades.ok || 0));
console.log('  ok-reviewed:       ' + (grades['ok-reviewed'] || 0) + '   (a human read it; rql-reviewed: <reason> in the code)');
console.log('  ok-id / ok-enum:   ' + (grades['ok-id'] || 0) + ' / ' + (grades['ok-enum'] || 0) + '   (ids, numbers and closed vocabularies need no quoting)');
console.log('  FLAG:              ' + (grades.flag || 0) + '   (free text, definitely not quoted and strictly encoded)');
console.log('  REVIEW:            ' + (grades.review || 0) + '   (value or field is a variable; cannot tell from this expression)');
console.log('  unknown operators: ' + result.unknownOperators.length);
if (result.parseErrors.length) console.log('  files that did not parse: ' + result.parseErrors.length);
console.log('');

if (result.unknownOperators.length) {
  console.log('UNKNOWN OPERATORS');
  for (const u of result.unknownOperators) console.log('  ' + u.file + ':' + u.line + '  ' + u.operator + '(   ' + u.text);
  console.log('');
}

const list = args.has('--all') ? result.sites : needsWork;
const byFile = {};
for (const s of list) (byFile[s.file] = byFile[s.file] || []).push(s);
for (const f of Object.keys(byFile).sort()) {
  console.log(f);
  for (const s of byFile[f]) {
    console.log('  ' + String(s.line).padStart(5) + '  ' + s.grade.toUpperCase().padEnd(7) + ' ' + s.op + '(' + s.field + ',…)  [' +
      (s.quoted ? 'quoted' : 'unquoted') + ', ' + s.encoder + ']  ' + s.reasons.join(' ') + '   ' + s.value.slice(0, 70));
  }
}
