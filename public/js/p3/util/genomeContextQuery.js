define([
  'dojo/request'
], function (
  request
) {

  /**
   * Re-target a query written against the `genome` collection so a sibling
   * tab can run it against its own collection.
   *
   * THE BUG THIS FIXES. A list view's `state.search` is shared verbatim by
   * every tab (CLAUDE.md, "Never inject collection-specific filters into
   * state.search"). GenomeList's search is built from genome fields, so the
   * moment it carries one that only `genome` has, every non-genome tab 400s:
   *
   *   genome          eq(taxon_lineage_ids,2955291)&eq(segment,"HA")   200
   *   genome_sequence  same                                            400 undefined field collection_year
   *   genome_feature   same                                            400 undefined field segment
   *
   * Measured on alpha. Taxonomy.js already solved this by wrapping the
   * query in the `genome(...)` cross-collection join; GenomeList never did,
   * so the Sequences/Features/Proteins tabs have been broken for any search
   * richer than a taxon id. Saved searches made it easy to hit because they
   * replay a full facet-built query.
   *
   * WHY NOT ALWAYS WRAP. The join is refused when the inner query matches
   * more genomes than the server will join (`join_too_broad`, 400 — see
   * util/joinTooBroad.js). The "My Genomes" link is `eq(public,false)`,
   * which is 726,474 genomes against a limit of 150,000:
   *
   *   genome_feature/?eq(public,false)                      200
   *   genome_feature/?eq(genome_id,*)&genome(eq(public,false))
   *                                                         400 join_too_broad
   *
   * `public` is native on genome_feature, so that query never needed a join.
   * Hence the rule: **join only when the query actually names a field the
   * target collection does not have.** Anything the target can answer itself
   * is left alone, which keeps today's working cases on today's code path.
   *
   * WHY WRAP THE WHOLE QUERY rather than only the genome-only clauses.
   * Both return the same rows (verified: 546 either way on the 1918 H1N1
   * set), but every clause left outside the join is one fewer constraint on
   * the genome set, which makes `join_too_broad` more likely. Putting
   * everything inside keeps the join as narrow as the user made it.
   */

  /**
   * Fields a collection can be FILTERED on, restricted to those that also
   * exist on `genome` -- the only ones a genome-built query can mention.
   * Filled from the Data API, never written by hand: `load()` reads
   * `/<collection>/fields?all=true` the first time a collection needs it.
   *
   * Each field reports `filterable` (BV-BRC-API#287). That, not `source:
   * native`, is the test: the endpoint also lists enriched fields, which
   * are added to the page after the query runs, so Solr never sees them --
   * `/genome_feature/fields` advertises `segment` and `collection_year`
   * and filtering on either is a 400. `all=true` because the default
   * payload is returnable fields only, and a field can be filterable
   * without being returnable (`sp_gene.assertion`).
   *
   * The sets are intersected with `genome`'s own filterable fields,
   * because only those can appear in a genome-built query, and `text`
   * (Solr's catch-all copy field) is left out: filterable, but nothing a
   * genome query names. Being wrong the safe way costs a join we did not
   * need; wrong the other way is the 400 above.
   *
   * Until a collection's fields have loaded there is nothing to compare
   * against, and a query is returned untouched (see `isSettled`). The two
   * callers therefore wait for `load(dataType)` before re-targeting.
   */
  var GENOME_FIELDS = [];
  var SHARED_NATIVE_FIELDS = {};
  var NOT_A_GENOME_QUERY_FIELD = { text: true };

  /** The collections this module can re-target: those with a table entry in GENOME_JOIN, plus the two with no join route. */
  var RETARGETABLE = ['genome_sequence', 'genome_feature', 'sp_gene', 'pathway', 'subsystem',
    'genome_amr', 'protein_feature', 'protein_structure', 'experiment', 'strain',
    'surveillance', 'serology', 'epitope', 'ppi'];

  /**
   * How to reach `genome` from a collection.
   *
   * `lead` is the positive top-level term the join needs in front of it --
   * a bare `genome(...)` as the only clause makes the API emit `q=()` and
   * Solr 400s (CLAUDE.md, Pitfall 3). It must be a field the *target*
   * collection has: `eq(genome_id,*)` on epitope is itself a 400.
   *
   * `via` names the join field when it is not `genome_id`.
   *
   * Collections absent from this table cannot be joined to genome at all:
   * `serology` and `epitope` have no genome reference (verified -- the join
   * returns `undefined field genome_id`). They fall back to native-only
   * filtering, and `dropped` reports what was discarded so the caller can
   * say so rather than silently widening the result.
   */
  var GENOME_JOIN = {
    genome_sequence: { lead: 'genome_id' },
    genome_feature: { lead: 'genome_id' },
    sp_gene: { lead: 'genome_id' },
    pathway: { lead: 'genome_id' },
    subsystem: { lead: 'genome_id' },
    genome_amr: { lead: 'genome_id' },
    protein_feature: { lead: 'genome_id' },
    protein_structure: { lead: 'genome_id' },
    experiment: { lead: 'genome_id' },
    surveillance: { lead: 'genome_id' },
    strain: { lead: 'id', via: 'genome_ids' },
    ppi: { lead: 'id', via: 'genome_id_a' }
  };

  /**
   * Used to render "this tab cannot answer that search" as zero rows.
   *
   * An empty query means *everything*, so when no clause survives we ask
   * for a primary key that cannot exist instead. Each of these was checked
   * to return `found=0` rather than an error.
   */
  var MATCH_NOTHING = '__BVBRC_NO_MATCH__';
  var MATCH_NOTHING_FIELD = {
    epitope: 'epitope_id',
    serology: 'id',
    strain: 'id',
    ppi: 'id'
  };

  // Operators that take a field name as their first argument. `keyword` is
  // absent on purpose: it is a full-text term with no field.
  var FIELD_OP_RE = /\b(?:eq|ne|gt|lt|ge|le|in|all|any|between)\(\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*,/g;

  /** Split on top-level `&`, ignoring any inside parentheses. */
  function splitTopLevel(query) {
    var parts = [];
    var depth = 0;
    var start = 0;
    for (var i = 0; i < query.length; i++) {
      var ch = query.charAt(i);
      if (ch === '(') { depth++; }
      else if (ch === ')') { depth--; }
      else if (ch === '&' && depth === 0) {
        parts.push(query.slice(start, i));
        start = i + 1;
      }
    }
    parts.push(query.slice(start));
    return parts.filter(function (p) { return p !== ''; });
  }

  /** Every field named anywhere in a clause, including nested and()/or(). */
  function fieldsIn(clause) {
    var found = [];
    var m;
    FIELD_OP_RE.lastIndex = 0;
    while ((m = FIELD_OP_RE.exec(clause)) !== null) {
      if (found.indexOf(m[1]) === -1) { found.push(m[1]); }
    }
    return found;
  }

  /**
   * If the query is already `eq(<x>,*)&genome(<inner>)`, return `<inner>`.
   *
   * Influenza search builds exactly that shape, and wrapping it again is a
   * 400 ("Can not mix conjunctions"), so an existing join is re-led for the
   * new collection rather than nested.
   */
  function existingJoinInner(query) {
    var clauses = splitTopLevel(query);
    var inner = null;
    var others = [];
    clauses.forEach(function (c) {
      var t = c.trim();
      if (inner === null && /^genome\(/.test(t) && t.charAt(t.length - 1) === ')') {
        inner = t.slice('genome('.length, -1);
      } else if (!/^eq\([a-zA-Z_][a-zA-Z0-9_]*,\*\)$/.test(t)) {
        // a bare eq(field,*) is only there to anchor the join; drop it
        others.push(t);
      }
    });
    if (inner === null) { return null; }
    return { inner: inner, others: others };
  }

  /**
   * @param {string} query - RQL built against the `genome` collection
   * @param {string} dataType - the target collection, e.g. 'genome_feature'
   * @returns {Object} `{ query, joined, dropped, unfiltered }` -- `joined`
   *   is true when a `genome(...)` join was added; `dropped` lists clauses
   *   discarded because the collection can neither answer nor join them
   *   (empty for every joinable collection); `unfiltered` is true when
   *   *nothing* survived, meaning the query would match the entire
   *   collection and the caller must not run it.
   */
  function genomeContextQuery(query, dataType) {
    var result = {
      query: query || '', joined: false, dropped: [], unfiltered: false
    };
    if (!result.query || !dataType || dataType === 'genome') {
      return result;
    }

    var native = SHARED_NATIVE_FIELDS[dataType];
    var join = GENOME_JOIN[dataType];

    // An unknown collection gets the query untouched: guessing would be
    // the 400 this module exists to prevent.
    if (!native) { return result; }

    var existing = existingJoinInner(result.query);
    if (existing) {
      if (!join) {
        // Cannot join, and the whole filter lives inside a join we cannot
        // re-target. Everything is dropped.
        result.dropped = ['genome(' + existing.inner + ')'].concat(existing.others);
        result.unfiltered = true;
        // rql-reviewed: MATCH_NOTHING is a constant of this module; the field is chosen from a fixed table
        result.query = 'eq(' + (MATCH_NOTHING_FIELD[dataType] || 'id') + ',' + MATCH_NOTHING + ')';
        return result;
      }
      var reled = ['eq(' + join.lead + ',*)',
        'genome(' + (join.via ? 'to(' + join.via + '),' : '') + existing.inner + ')'];
      result.query = reled.concat(existing.others).join('&');
      result.joined = true;
      return result;
    }

    var clauses = splitTopLevel(result.query);
    var needsJoin = clauses.some(function (c) {
      return fieldsIn(c).some(function (f) { return native.indexOf(f) === -1; });
    });

    if (!needsJoin) {
      // Every field is the target's own. Leave it exactly as it is --
      // this is the path that keeps `eq(public,false)` off the join and
      // out of `join_too_broad`.
      return result;
    }

    if (!join) {
      var kept = [];
      clauses.forEach(function (c) {
        var fields = fieldsIn(c);
        if (fields.length && fields.every(function (f) { return native.indexOf(f) !== -1; })) {
          kept.push(c);
        } else {
          result.dropped.push(c);
        }
      });
      // Nothing survived. An empty RQL query is not "no results" -- it is
      // *every* row (measured: an unfiltered /epitope/ returns all 301,723),
      // so running it would present the whole collection as though it were
      // this search's result. That is worse than the 400 it replaces.
      // Substitute a clause that matches nothing, so the grid honestly
      // shows no rows while the banner explains why.
      if (!kept.length) {
        result.unfiltered = true;
        // rql-reviewed: MATCH_NOTHING is a constant of this module; the field is chosen from a fixed table
        result.query = 'eq(' + (MATCH_NOTHING_FIELD[dataType] || 'id') + ',' + MATCH_NOTHING + ')';
        return result;
      }
      result.query = kept.join('&');
      return result;
    }

    result.query = 'eq(' + join.lead + ',*)&genome('
      + (join.via ? 'to(' + join.via + '),' : '')
      + (clauses.length > 1 ? 'and(' + clauses.join(',') + ')' : clauses[0])
      + ')';
    result.joined = true;
    return result;
  }

  /** Names of the `filterable` fields in a `/fields` payload (the array, or an object holding it as `fields`). */
  function filterableNames(payload) {
    var fields = payload && (payload.fields || payload);
    var names = [];
    if (!Array.isArray(fields)) { return names; }
    fields.forEach(function (f) {
      if (f && f.filterable && f.name && names.indexOf(f.name) === -1) { names.push(f.name); }
    });
    return names;
  }

  /**
   * Adopt `genome`'s own filterable fields: the bound on what any other
   * collection's table may hold. Replaces the array's contents in place.
   * @returns {boolean} true when the set was updated
   */
  function useGenomeFields(fields) {
    var names = filterableNames(fields);
    // A payload that yields nothing is a shape change, not a collection with
    // no fields. Keep what we have.
    if (!names.length) { return false; }
    GENOME_FIELDS.length = 0;
    names.forEach(function (n) { GENOME_FIELDS.push(n); });
    return true;
  }

  /**
   * Set a collection's table from its `/fields` entries: its filterable
   * fields that `genome` has too, minus the catch-all `text`.
   * Needs the genome fields first (see useGenomeFields).
   * @param {string} dataType
   * @param {Array} fields `/fields` entries, each `{name, filterable}`
   * @returns {boolean} true when the table was set
   */
  function useFilterableFields(dataType, fields) {
    if (!dataType || RETARGETABLE.indexOf(dataType) === -1 || !GENOME_FIELDS.length) { return false; }
    var next = filterableNames(fields).filter(function (n) {
      return GENOME_FIELDS.indexOf(n) !== -1 && !NOT_A_GENOME_QUERY_FIELD[n];
    });
    if (!next.length) { return false; }
    SHARED_NATIVE_FIELDS[dataType] = next;
    return true;
  }

  /**
   * Ask the Data API which of a collection's fields can be filtered on.
   *
   * `?all=true` because the default payload is returnable fields only,
   * and a field can be filterable without being returnable.
   */
  function fetchFilterableFields(dataType) {
    var app = (typeof window !== 'undefined' && window.App) || {};
    var base = String(app.dataAPI || app.dataServiceURL || '').replace(/\/+$/, '');
    if (!base || !request || typeof request.get !== 'function') { return null; }
    return request.get(base + '/' + dataType + '/fields?all=true', {
      handleAs: 'json',
      headers: { Accept: 'application/json' }
    });
  }

  var genomeLoad = null;      // promise: genome's fields adopted (or the attempt failed)
  var settled = {};           // dataType -> true once its load attempt has finished, either way
  var loads = {};             // dataType -> promise

  function fetchOne(fetchFields, dataType) {
    return new Promise(function (resolve) {
      try {
        var p = fetchFields(dataType);
        if (p && typeof p.then === 'function') {
          p.then(function (payload) { resolve(payload); }, function () { resolve(null); });
        } else {
          resolve(null);
        }
      } catch (e) { resolve(null); }
    });
  }

  /**
   * Load what is needed to re-target a query for `dataType`: `genome`'s
   * fields (once) and the collection's own. Never rejects: when the
   * endpoint is unreachable the collection is simply left without a table
   * and queries for it pass through unchanged, as they did before this
   * module existed. Each collection is tried once per page.
   *
   * `fetchFields` is injectable so the rules stay testable without a
   * transport; it defaults to `fetchFilterableFields`.
   *
   * @param {string} dataType
   * @param {Function} [fetchFields] `function(dataType) -> promise of payload`
   * @returns {Promise<boolean>} true when the collection has a table
   */
  function load(dataType, fetchFields) {
    fetchFields = fetchFields || fetchFilterableFields;
    if (!dataType || RETARGETABLE.indexOf(dataType) === -1) { return Promise.resolve(false); }
    if (loads[dataType]) { return loads[dataType]; }
    if (!genomeLoad) {
      genomeLoad = fetchOne(fetchFields, 'genome').then(useGenomeFields);
    }
    loads[dataType] = genomeLoad.then(function (haveGenome) {
      if (!haveGenome) { return false; }
      return fetchOne(fetchFields, dataType).then(function (payload) {
        return useFilterableFields(dataType, payload);
      });
    }).then(function (ok) {
      settled[dataType] = true;
      return ok;
    });
    return loads[dataType];
  }

  /** True once `load(dataType)` has finished, whether or not it found a table. Nothing to wait for for `genome`. */
  function isSettled(dataType) {
    return !dataType || dataType === 'genome' || RETARGETABLE.indexOf(dataType) === -1 || !!settled[dataType];
  }

  function reset() {
    genomeLoad = null;
    loads = {};
    settled = {};
    GENOME_FIELDS.length = 0;
    Object.keys(SHARED_NATIVE_FIELDS).forEach(function (k) { delete SHARED_NATIVE_FIELDS[k]; });
  }

  genomeContextQuery.load = load;
  genomeContextQuery.isSettled = isSettled;
  genomeContextQuery._reset = reset;
  genomeContextQuery.useGenomeFields = useGenomeFields;
  genomeContextQuery.useFilterableFields = useFilterableFields;
  genomeContextQuery.GENOME_FIELDS = GENOME_FIELDS;
  genomeContextQuery.SHARED_NATIVE_FIELDS = SHARED_NATIVE_FIELDS;
  genomeContextQuery.GENOME_JOIN = GENOME_JOIN;
  genomeContextQuery.splitTopLevel = splitTopLevel;
  genomeContextQuery.fieldsIn = fieldsIn;

  return genomeContextQuery;
});
