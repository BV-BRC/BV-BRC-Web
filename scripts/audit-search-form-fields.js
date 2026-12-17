#!/usr/bin/env node
'use strict';
/**
 * Check that every field the advanced search forms query exists in the collection the form searches.
 *
 *   node scripts/audit-search-form-fields.js [api-url]        default https://alpha.bv-brc.org/api
 *
 * A form that names a field its collection does not have fails every search with `400 undefined field ...`
 * whatever is typed, and no unit test can see it (only the API knows the fields). Subsystem Search queried
 * subsystem_role (the field is role_name) and Protein Structure Search queried description (the field is title) until
 * this found them. Exits 1 if any field is missing.
 *
 * It reads each widget/search/*.js with comments removed and collects the field named in eq/ne/in/between/gt/lt/exists
 * clauses and in rqlValue.words('field', ...). Fields inside a genome(...) join belong to the genome collection, so a
 * field found in the form's own collection or in `genome` (or an extra collection the form also queries) passes.
 * It does not know which of several fields a clause sits in, so a field that exists only in the wrong one of them is
 * not caught.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const api = (process.argv[2] || 'https://alpha.bv-brc.org/api').replace(/\/$/, '');
const dir = path.join(__dirname, '..', 'public', 'js', 'p3', 'widget', 'search');

// the collection each form's result page reads, and any others the form also queries
const FORMS = {
  GenomeSearch: ['genome'], GenomicFeatureSearch: ['genome_feature'], ProteinSearch: ['genome_feature'],
  PathwaySearch: ['pathway'], SubsystemSearch: ['subsystem'], TaxaSearch: ['taxonomy'], SpecialtyGeneSearch: ['sp_gene'],
  DomainAndMotifSearch: ['protein_feature'], ProteinStructureSearch: ['protein_structure'], EpitopeSearch: ['epitope'],
  SurveillanceSearch: ['surveillance'], SerologySearch: ['serology'], StrainSearch: ['strain'],
  AntibioticSearch: ['genome'], GenomicSequenceSearch: ['genome'], TranscriptomicExperimentSearch: ['genome'],
  InfluenzaSearch: ['genome', 'genome_sequence', 'genome_feature'], IrdSequenceSearch: ['genome_sequence'],
  SFVTSearch: ['sequence_feature']
};

const cache = {};
function fieldsOf(collection) {
  if (!cache[collection]) {
    let out = '';
    try {
      out = execFileSync('curl', ['-s', '-m', '40', '-H', 'Accept: application/json', api + '/' + collection + '/fields?all=true']).toString();
    } catch (e) { out = ''; }
    cache[collection] = new Set(Array.from(out.matchAll(/"name":"([A-Za-z0-9_.]+)"/g), (m) => m[1]));
  }
  return cache[collection];
}

let bad = 0;
for (const form of Object.keys(FORMS)) {
  const src = fs.readFileSync(path.join(dir, form + '.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const used = new Set();
  for (const m of src.matchAll(/\b(?:eq|ne|in|out|between|gt|lt|ge|le|exists)\(([a-z_][a-z0-9_]*),/g)) used.add(m[1]);
  for (const m of src.matchAll(/rqlValue\.words\('([a-z_0-9]+)'/g)) used.add(m[1]);
  for (const m of src.matchAll(/(?:pushEq|_buildDateQuery|_buildAccessionQuery|_buildLengthQuery)\([^,)]*'([a-z_0-9]+)'/g)) used.add(m[1]);
  const known = new Set();
  FORMS[form].concat(['genome']).forEach((c) => fieldsOf(c).forEach((f) => known.add(f)));
  if (known.size === 0) { console.log(form.padEnd(32) + 'could not read the field lists from ' + api); bad++; continue; }
  const missing = Array.from(used).filter((f) => !known.has(f));
  if (missing.length) bad++;
  console.log(form.padEnd(32) + (missing.length ? 'MISSING: ' + missing.join(', ') : used.size + ' fields, all exist'));
}
console.log(bad ? '\n' + bad + ' form(s) query a field that does not exist' : '\nevery field exists');
process.exit(bad ? 1 : 0);
