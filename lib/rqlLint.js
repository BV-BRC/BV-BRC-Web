'use strict';
/**
 * Check a finished RQL string (as it travels: URL query string or rqlquery POST body) against the
 * value rules in p3_api/Docs/RQL_VALUES.md. Used on requests recorded from a running page.
 *
 *   lint('eq(host_name,Homo%20sapiens)')
 *     -> [{ rule: 'A1', field: 'host_name', value: 'Homo%20sapiens', message: 'multi-word value is not quoted' }]
 *
 * It parses the string the way the API does (names, parentheses, commas, ampersands), so a bare ( ) in a
 * value shows up as what it becomes there: an unknown operator.
 */
const { KNOWN_OPERATORS } = require('./rqlSites');

const VALUE_OPS = new Set(['eq', 'ne', 'gt', 'lt', 'ge', 'le', 'contains', 'excludes', 'like', 'match', 'matchstr']);
// arguments that are not values: tuples such as (field,genome_id) / (mincount,1), and structural operators
const STRUCT_OPS = new Set(['facet', 'sort', 'select', 'limit', 'values', 'distinct', 'cursor', 'json', 'group', 'and', 'or', 'not', 'exists']);

function parse(str) {
  let i = 0;
  const errors = [];

  function readToken() {
    const start = i;
    while (i < str.length && !'(),&'.includes(str[i])) i++;
    return str.slice(start, i);
  }

  // an argument: a bare value, a name(call), or a (list)
  function parseArg() {
    if (str[i] === '(') return { list: parseList() };
    const tok = readToken();
    if (str[i] === '(') {
      i++;
      const args = parseArgs();
      if (str[i] === ')') i++; else errors.push('unbalanced parenthesis after ' + tok);
      return { call: tok, args: args };
    }
    return { value: tok };
  }

  function parseArgs() {
    const args = [];
    if (str[i] === ')') return args;
    for (;;) {
      args.push(parseArg());
      // inside a call, & is an AND separator just as , is an argument separator: and(a&b,c) is valid RQL
      if (str[i] === ',' || str[i] === '&') { i++; continue; }
      break;
    }
    return args;
  }

  function parseList() {
    i++; // (
    const args = parseArgs();
    if (str[i] === ')') i++; else errors.push('unbalanced list');
    return args;
  }

  const clauses = [];
  while (i < str.length) {
    if (str[i] === '&') { i++; continue; }
    const before = i;
    clauses.push(parseArg());
    if (i === before) { errors.push('stuck at ' + i); break; }
    if (i < str.length && str[i] !== '&') { errors.push('unexpected "' + str[i] + '" at ' + i); i++; }
  }
  return { clauses, errors };
}

function checkValue(field, raw, findings, op, rawText) {
  if (raw === '*' || raw === '' || /^-?\d+(\.\d+)?$/.test(raw) || /^(true|false|null)$/i.test(raw)) return;
  const quoted = /^%22.*%22$/.test(raw) || /^".*"$/.test(raw);
  const inner = quoted ? raw.replace(/^(%22|")|(%22|")$/g, '') : raw;
  const note = (rule, message) => findings.push({ rule, op, field, value: raw, message });

  if (quoted) {
    if (/[()'!*]/.test(inner)) note('A2', 'quoted value has a bare ( ) \' ! * (encodeURIComponent leaves them; they must be %28 %29 %27 %21 %2A)');
  } else {
    // keyword() takes raw search text, so several words are right there (RQL_VALUES.md); only eq/ne/in values must be quoted
    if (rawText) { /* no quoting rule for keyword() terms */ } else if (/%20|\+/.test(raw)) note('A1', 'multi-word value is not quoted: becomes one term per word, ANDed');
    else if (/%[0-9A-Fa-f]{2}/.test(raw) && !/^[\w.\-%:]*$/.test(raw.replace(/%[0-9A-Fa-f]{2}/g, ''))) note('A1', 'value with special characters is not quoted');
    if (/'/.test(raw)) note('A2', "bare apostrophe in an unquoted value (can match every document)");
    if (/[!*]/.test(raw.replace(/^\*|\*$/g, ''))) note('A2', 'bare ! or * inside an unquoted value');
  }
  if (/%25[0-9A-Fa-f]{2}/.test(raw)) note('B', 'looks double-encoded (%25xx): the value was encoded twice');
  if (/%2520|%2522/.test(raw)) note('B', 'double-encoded space or quote');
  if (/[^\x20-\x7e]/.test(raw)) note('A2', 'non-ASCII byte sent unencoded');
}

function walk(node, findings, parentOp) {
  if (node.call !== undefined) {
    const op = node.call;
    if (!KNOWN_OPERATORS.has(op) && !/^\s*$/.test(op)) {
      findings.push({ rule: 'OP', op, field: '', value: op, message: 'unknown operator "' + op + '" (a bare ( in a value becomes this)' });
    }
    if (VALUE_OPS.has(op) && node.args.length >= 2 && node.args[0].value !== undefined) {
      const field = node.args[0].value;
      for (const a of node.args.slice(1)) {
        if (a.value !== undefined) checkValue(field, a.value, findings, op);
        else walk(a, findings, op);
      }
      return;
    }
    if (op === 'in' || op === 'out') {
      const field = node.args[0] && node.args[0].value;
      const list = node.args[1];
      if (list && list.list) {
        for (const a of list.list) if (a.value !== undefined) checkValue(field, a.value, findings, op); else walk(a, findings, op);
      }
      return;
    }
    if (op === 'keyword') {
      for (const a of node.args) if (a.value !== undefined) checkValue('keyword', a.value, findings, 'keyword', true);
      return;
    }
    if (STRUCT_OPS.has(op) && op !== 'and' && op !== 'or' && op !== 'not') return; // tuples and bounds: not values
    for (const a of node.args) walk(a, findings, op);
  } else if (node.list) {
    for (const a of node.list) walk(a, findings, parentOp);
  }
}

function lint(rql) {
  const { clauses, errors } = parse(rql);
  const findings = [];
  for (const e of errors) findings.push({ rule: 'SYNTAX', op: '', field: '', value: '', message: e });
  for (const c of clauses) walk(c, findings, null);
  return findings;
}

module.exports = { lint, parse };
