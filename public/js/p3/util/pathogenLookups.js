'use strict';

define(['dojo/request', './rqlValue'], function (request, rqlValue) {
  /**
   * Lookups for the Priority Pathogens and Vaccine Strains tables: a taxon name to its taxon id, and a GenBank accession
   * to its genome id, so a cell can link to the taxon or genome page.
   *
   * A table has hundreds of such cells and each one used to send its own request the moment it rendered (a cold view of
   * Priority Pathogens is about 520 of them, all in the same second). They are batched now: cells ask for their value as
   * they render, and the asks of one moment go out together, one request per rank (or per accession list) in chunks.
   * An answer is remembered for the rest of the session, so a name is never asked for twice.
   */

  var CHUNK = 100;          // values per request
  var ROWS_PER_VALUE = 3;   // rows to allow per value: a name or accession can match more than one record
  var DELAY_MS = 25;        // how long to collect asks before sending

  function apiBase() {
    var base = (window.App && window.App.dataAPI) || 'https://www.bv-brc.org/api/';
    return base[base.length - 1] === '/' ? base : base + '/';
  }

  function post(collection, body) {
    return request.post(apiBase() + collection + '/', {
      handleAs: 'json',
      headers: {
        accept: 'application/json',
        'Content-Type': 'application/rqlquery+x-www-form-urlencoded',
        'X-Requested-With': null
      },
      data: body
    });
  }

  /**
   * lookup(key) -> Promise of the value for key, or null. Keys asked for within DELAY_MS are sent to
   * fetchChunk(keys) together, CHUNK at a time; fetchChunk returns a Promise of { key: value }.
   * A failed chunk answers null for its keys and is forgotten, so a later ask tries again.
   */
  function batcher(fetchChunk) {
    var cache = {};     // key -> Promise
    var pending = [];   // { key, resolve }
    var timer = null;

    function flush() {
      timer = null;
      var batch = pending;
      pending = [];
      for (var i = 0; i < batch.length; i += CHUNK) {
        sendChunk(batch.slice(i, i + CHUNK));
      }
    }

    function sendChunk(items) {
      var keys = items.map(function (it) { return it.key; });
      var done;
      try {
        done = Promise.resolve(fetchChunk(keys));
      } catch (e) {
        done = Promise.reject(e);
      }
      done.then(function (values) {
        items.forEach(function (it) {
          var v = values && values[it.key];
          it.resolve(v === undefined || v === null ? null : v);
        });
      }, function () {
        items.forEach(function (it) {
          delete cache[it.key];
          it.resolve(null);
        });
      });
    }

    return function lookup(key) {
      if (!Object.prototype.hasOwnProperty.call(cache, key)) {
        cache[key] = new Promise(function (resolve) {
          pending.push({ key: key, resolve: resolve });
        });
        if (!timer) { timer = setTimeout(flush, DELAY_MS); }
      }
      return cache[key];
    };
  }

  function limitFor(n) {
    return Math.min(25000, Math.max(n * ROWS_PER_VALUE, 25));
  }

  // taxon names at one rank -> { name: taxon_id }, matched without regard to case (taxon_name is case-insensitive)
  function fetchTaxonIds(rank, names) {
    var body = 'eq(taxon_rank,' + rqlValue.encode(rank) + ')&in(taxon_name,' + rqlValue.list(names) + ')'
      + '&select(taxon_id,taxon_name)&limit(' + limitFor(names.length) + ')';
    return post('taxonomy', body).then(function (rows) {
      var byName = {};
      (rows || []).forEach(function (r) {
        var k = String(r.taxon_name || '').toLowerCase();
        if (k && !(k in byName)) { byName[k] = String(r.taxon_id); }
      });
      var out = {};
      names.forEach(function (n) { out[n] = byName[n.toLowerCase()]; });
      return out;
    });
  }

  // GenBank accessions -> { accession: genome_id }; a genome lists all of its accessions in genbank_accessions
  function fetchGenomeIds(accessions) {
    var body = 'in(genbank_accessions,' + rqlValue.list(accessions) + ')'
      + '&select(genome_id,genbank_accessions)&limit(' + limitFor(accessions.length) + ')';
    return post('genome', body).then(function (rows) {
      var byAccession = {};
      (rows || []).forEach(function (g) {
        var list = g.genbank_accessions;
        if (typeof list === 'string') { list = list.split(/[;,\s]+/); }
        (list || []).forEach(function (a) {
          var k = String(a || '').trim().toUpperCase();
          if (k && !(k in byAccession)) { byAccession[k] = String(g.genome_id); }
        });
      });
      var out = {};
      accessions.forEach(function (a) { out[a] = byAccession[a.toUpperCase()]; });
      return out;
    });
  }

  var taxonLookups = {};   // rank -> lookup(name)
  var genomeLookup = batcher(fetchGenomeIds);

  return {
    /** Promise of the taxon id (a string) of the taxon with this name at this rank, or null. */
    taxonId: function (rank, name) {
      if (!taxonLookups[rank]) {
        taxonLookups[rank] = batcher(function (names) { return fetchTaxonIds(rank, names); });
      }
      return taxonLookups[rank](name);
    },

    /** Promise of the genome id (a string) of the genome that lists this GenBank accession, or null. */
    genomeId: function (accession) {
      return genomeLookup(accession);
    },

    _batcher: batcher,
    _constants: { CHUNK: CHUNK, DELAY_MS: DELAY_MS }
  };
});
