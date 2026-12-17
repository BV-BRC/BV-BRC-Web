'use strict';
/**
 * Finds every place the client builds RQL out of a non-literal value, and grades it against
 * p3_api/Docs/RQL_VALUES.md.
 *
 * It parses the source (acorn), flattens every string concatenation and template literal into
 * its static text and its dynamic parts, and looks for  op(field,<dynamic>)  /  in(field,(<dynamic>))
 * / keyword(<dynamic>) / GenomeGroup(<dynamic>).  It also reports operator names it does not know,
 * which is how `betweeen(` is found.
 *
 * Grading, per site:
 *   ok           the value goes through rqlValue
 *   ok-id        the field only holds ids / numbers (genome_id, taxon_id, ...): quoting is not needed
 *   ok-enum      the field is a closed vocabulary (annotation, feature_type, ...)
 *   flag         free text that is unquoted and/or not strictly encoded. `reasons` says which.
 *
 * It reads code, it does not run it: a query assembled in pieces across functions, or one built
 * from a value that arrives already half-formed, is graded by the last expression it sees. That is
 * why the runtime capture (a browser session checking every real request) is a separate pass.
 */
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const KNOWN_OPERATORS = new Set([
  'eq', 'ne', 'lt', 'le', 'gt', 'ge', 'in', 'out', 'between', 'and', 'or', 'not', 'exists', 'contains', 'excludes',
  'keyword', 'sort', 'select', 'limit', 'facet', 'values', 'distinct', 'cursor', 'json', 'normal', 're', 'like',
  'match', 'first', 'last', 'mean', 'max', 'min', 'sum', 'count', 'one', 'aggregate', 'recurse', 'call', 'group',
  'genome', 'feature', 'genome_feature', 'genome_sequence', 'sp_gene', 'GenomeGroup', 'FeatureGroup', 'join', 'mincount',
  'field', 'pivot', 'stats', 'matchstr', 'nin', 'rel', 'query'
]);

const ID_FIELD = /(^|_)ids?$|^id$|(^|_)(count|length|size|year|number|start|end|score|depth|coverage)$|^(contigs|chromosomes|plasmids|taxon_id|genome_id|feature_id)$/;
const ENUM_FIELDS = new Set([
  'annotation', 'feature_type', 'genome_status', 'property', 'resistant_phenotype', 'source', 'superkingdom',
  'reference_genome', 'public', 'evidence', 'strand', 'segment_type', 'classification', 'status', 'testing_method',
  'laboratory_typing_method', 'taxon_rank', 'genetic_code'
]);

const VALUE_OPS = ['eq', 'ne', 'gt', 'lt', 'ge', 'le', 'contains', 'excludes', 'like', 'match', 'matchstr'];

function* walk(node, parent) {
  if (!node || typeof node.type !== 'string') return;
  yield [node, parent];
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end') continue;
    const v = node[key];
    if (Array.isArray(v)) {
      for (const c of v) if (c && typeof c.type === 'string') yield* walk(c, node);
    } else if (v && typeof v.type === 'string') {
      yield* walk(v, node);
    }
  }
}

/** Flatten a '+' chain or a template literal into [{s}|{x}] parts. */
function flatten(node, src) {
  if (node.type === 'Literal' && typeof node.value === 'string') return [{ s: node.value }];
  if (node.type === 'Literal') return [{ s: String(node.value) }];
  if (node.type === 'TemplateLiteral') {
    const out = [];
    node.quasis.forEach((q, i) => {
      out.push({ s: q.value.cooked === null ? q.value.raw : q.value.cooked });
      if (node.expressions[i]) out.push(...flattenExpr(node.expressions[i], src));
    });
    return out;
  }
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    return [...flatten(node.left, src), ...flatten(node.right, src)];
  }
  return [{ x: src.slice(node.start, node.end).replace(/\s+/g, ' ').trim(), node }];
}

// an expression inside ${...}: a nested string-building expression is flattened too
function flattenExpr(node, src) {
  if (node.type === 'TemplateLiteral' || (node.type === 'BinaryExpression' && node.operator === '+')) return flatten(node, src);
  return [{ x: src.slice(node.start, node.end).replace(/\s+/g, ' ').trim(), node }];
}

function isStringish(node) {
  return node.type === 'Literal' && typeof node.value === 'string' || node.type === 'TemplateLiteral' ||
    (node.type === 'BinaryExpression' && node.operator === '+');
}

function encoderOf(expr) {
  if (/\brqlValue\b/.test(expr)) return 'strict';
  if (/sanitizeInput/.test(expr)) return 'sanitize-strips';
  if (/TextInputEncoder|encodeURIComponent|escape\(/.test(expr)) return 'weak';
  return 'none';
}

function scanSource(src, file) {
  const result = { sites: [], unknownOperators: [] };
  let ast;
  try {
    ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, locations: true });
  } catch (e) {
    return { parseError: e.message, sites: [], unknownOperators: [] };
  }

  // Every value a plain variable is given in this file, as source text. A bare variable in an RQL clause is graded by
  // what it was assigned: only if EVERY assignment to that name is strict is the variable strict (the one-step follow
  // this scan does; anything it cannot see stays "review").
  const assigned = {};
  for (const [n] of walk(ast, null)) {
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init) {
      (assigned[n.id.name] = assigned[n.id.name] || []).push(src.slice(n.init.start, n.init.end));
    } else if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier' && n.operator === '=') {
      (assigned[n.left.name] = assigned[n.left.name] || []).push(src.slice(n.right.start, n.right.end));
    }
  }
  // strict, or an empty string (the "nothing yet" a variable starts with before it is assigned a strict value)
  const isStrictInit = (t) => encoderOf(t) === 'strict' || /\bselectorQuery\./.test(t) || /^(''|""|``)$/.test(t.trim());
  const srcLines = src.split('\n');
  // A reviewed site carries `rql-reviewed: <reason>` on its line or the line above: a human read it and decided it is safe
  // (a constant, a value from a closed set, dead code). The reason is the point; a bare marker is not accepted.
  const reviewedAt = (from, to) => {
    for (let l = from - 1; l <= to; l++) { if (/rql-reviewed:\s*\S/.test(srcLines[l - 1] || '')) return true; }
    return false;
  };

  for (const [node, parent] of walk(ast, null)) {
    const isConcat = node.type === 'BinaryExpression' && node.operator === '+';
    if (!(isConcat || node.type === 'TemplateLiteral')) continue;
    // only the outermost expression of a '+' chain
    if (isConcat && parent && parent.type === 'BinaryExpression' && parent.operator === '+') continue;
    if (parent && parent.type === 'TemplateLiteral') continue;
    if (isConcat && !isStringish(node.left) && !isStringish(node.right) && !isStringish(node)) continue;

    const parts = flatten(node, src);
    if (!parts.some((p) => p.s !== undefined && /\(/.test(p.s))) continue;

    let text = '';
    const dyn = [];
    for (const p of parts) {
      if (p.s !== undefined) text += p.s;
      else { text += '\u0001' + dyn.length + '\u0001'; dyn.push(p.x); }
    }
    // RQL-shaped: a known operator, or any name( whose first argument looks like a field followed by a comma.
    // The second form is what lets a misspelt operator (betweeen) through to the unknown-operator check.
    if (!/\b(eq|ne|in|between|keyword|and|or|GenomeGroup|FeatureGroup)\(/.test(text) &&
        !/(^|[&?,(])[A-Za-z_]+\([a-z][a-z0-9_]*(\.[a-z0-9_]+)?,/.test(text) &&
        !/(^|[&?,(])\u0001\d+\u0001\(([A-Za-z_]|\u0001)/.test(text)) continue;

    const line = node.loc.start.line;
    const endLine = node.loc.end.line;

    // operators this code does not know
    const opRe = /(^|[&?,(])\s*([A-Za-z_][A-Za-z0-9_]*)\(/g;
    let om;
    while ((om = opRe.exec(text)) !== null) {
      if (!KNOWN_OPERATORS.has(om[2])) result.unknownOperators.push({ file, line, operator: om[2], text: text.replace(/\u0001\d+\u0001/g, '<…>').slice(0, 120) });
    }

    const add = (op, field, value, quoted) => {
      const expr = dyn[value];
      let fieldUnknown = false;
      const fm = /^\u0001(\d+)\u0001$/.exec(field || '');
      if (fm) { field = '<' + dyn[Number(fm[1])] + '>'; fieldUnknown = true; }
      // quotes written inside the value expression:  encodeURIComponent('"' + v + '"')  or  '%22' + ...
      if (/['"`]\\?"['"`]\s*\+|['"`]%22['"`]\s*\+|^[^()]*\(\s*['"`]\\?"/.test(expr)) quoted = true;
      let enc = encoderOf(expr);
      // `name`, `name[0]` and `name.join(...)` are all that variable
      const root = /^([A-Za-z_$][\w$]*)(?:\[\d+\]|\.join\([^()]*\))?$/.exec(expr);
      if (enc === 'none' && root && assigned[root[1]] && assigned[root[1]].every(isStrictInit)) enc = 'strict';
      let kind = 'text';
      if (field && ID_FIELD.test(field)) kind = 'id';
      else if (field && ENUM_FIELDS.has(field)) kind = 'enum';
      let grade;
      const reasons = [];
      if (enc === 'strict') grade = 'ok';
      else if (reviewedAt(line, endLine)) grade = 'ok-reviewed';
      else if (fieldUnknown) { grade = 'review'; reasons.push('field-is-a-variable'); if (!quoted) reasons.push('unquoted'); if (enc !== 'none') reasons.push(enc); }
      else if (kind === 'id') grade = 'ok-id';
      else if (kind === 'enum') grade = 'ok-enum';
      else if (enc === 'none' && /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(expr)) {
        // a bare variable: it may have been encoded where it was assigned, which this scan does not follow
        grade = 'review';
        reasons.push('value-via-variable');
        if (!quoted) reasons.push('unquoted');
      } else {
        if (!quoted) reasons.push('unquoted');
        if (enc === 'weak') reasons.push('weak-encoder');
        if (enc === 'none') reasons.push('not-encoded');
        if (enc === 'sanitize-strips') reasons.push('chars-stripped');
        grade = 'flag';
      }
      result.sites.push({ file, line, op, field: field || '', value: expr, quoted, encoder: enc, kind, grade, reasons });
    };

    // eq(field,<dyn>)  with an optional quote before it
    const FIELD = '([A-Za-z_][\\w.]*|\\u0001\\d+\\u0001)';
    const valRe = new RegExp('\\b(' + VALUE_OPS.join('|') + ')\\(' + FIELD + ',(%22|"|\\\\"|%27|\')?\\u0001(\\d+)\\u0001', 'g');
    let m;
    while ((m = valRe.exec(text)) !== null) add(m[1], m[2], Number(m[4]), !!m[3] && m[3] !== "'" && m[3] !== '%27');

    // in(field,( <dyn> ))  the list body is built elsewhere in the expression
    // the operator itself computed:  ${x ? 'ne' : 'eq'}(field,value)
    const dynOpRe = /(?:^|[&?,(])\u0001(\d+)\u0001\(([A-Za-z_][\w.]*|\u0001\d+\u0001),(%22|")?\u0001(\d+)\u0001/g;
    while ((m = dynOpRe.exec(text)) !== null) {
      if (/['"`](eq|ne|gt|lt|ge|le|contains|like)['"`]/.test(dyn[Number(m[1])])) add('eq|ne', m[2], Number(m[4]), !!m[3]);
    }

    const inRe = /\b(in|out)\(([A-Za-z_][\w.]*|\u0001\d+\u0001),\(?(%22|")?\u0001(\d+)\u0001/g;
    while ((m = inRe.exec(text)) !== null) add(m[1], m[2], Number(m[4]), !!m[3]);

    const kwRe = /\bkeyword\((%22|")?\u0001(\d+)\u0001/g;
    while ((m = kwRe.exec(text)) !== null) add('keyword', '', Number(m[2]), !!m[1]);

    const grpRe = /\b(GenomeGroup|FeatureGroup)\((%22|")?\u0001(\d+)\u0001/g;
    while ((m = grpRe.exec(text)) !== null) add(m[1], '', Number(m[3]), !!m[2]);
  }
  return result;
}

function listJs(dir, out) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (/^(tests|node_modules|\.git|release|dist)$/.test(ent.name)) continue;
      listJs(p, out);
    } else if (ent.name.endsWith('.js') && !ent.name.endsWith('.min.js')) out.push(p);
  }
  return out;
}

/** scan the client code under `root` (default public/js/p3). Paths in the result are relative to `base`. */
function scan(base, rel) {
  rel = rel || 'public/js/p3';
  const files = listJs(path.join(base, rel), []);
  const out = { files: files.length, sites: [], unknownOperators: [], parseErrors: [] };
  for (const f of files) {
    const r = scanSource(fs.readFileSync(f, 'utf8'), path.relative(base, f));
    if (r.parseError) { out.parseErrors.push({ file: path.relative(base, f), error: r.parseError }); continue; }
    out.sites.push(...r.sites);
    out.unknownOperators.push(...r.unknownOperators);
  }
  return out;
}

/** A line-number-free identity for a site, so editing elsewhere in a file does not invalidate the baseline. */
function siteKey(s) {
  return [s.file, s.op, s.field, s.value].join(' | ');
}

module.exports = { scan, scanSource, siteKey, KNOWN_OPERATORS };
