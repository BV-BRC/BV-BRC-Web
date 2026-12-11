'use strict';

define(['./rqlValue'], function (rqlValue) {
  // The last second of a day, written 23:59:59 or 23:59:59.000, is the END of
  // the period the caller means ("through 2024-12-31"). In a Solr DateRange
  // Within test the bound is an instant: a record dated only "2024" runs to
  // 23:59:59.999, which is 999 ms past 23:59:59.000, so it fell outside a range
  // ending 2024-12-31T23:59:59.000Z (measured: 27 year-only Bacillus genomes
  // missing from 2023-2024, 532 against 559). Close the range at the end of that
  // second. Any other time, and every lower bound, is left exactly as given.
  function endOfPeriod(date) {
    return date.replace(/T23:59:59(?:\.0+)?Z$/, 'T23:59:59.999Z');
  }

  // Keep URL/UI filters in RQL form; convert only when sending to the API.
  // keyword() passes a Solr subquery through the API's existing RQL parser.
  return function (query) {
    if (typeof query !== 'string') return query;
    return query.replace(/(^|[?(&,])(between|gt|lt)\(collection_date_dr,([^()]*)\)/g, function (match, prefix, op, args) {
      const bounds = args.split(',');
      if (bounds.length !== (op === 'between' ? 2 : 1)) return match;
      let dates;
      try {
        dates = bounds.map(decodeURIComponent);
      } catch (err) {
        return match;
      }
      // Only dates and wildcards belong in the generated Solr range.
      if (!dates.every(date => /^(\*|\d{4}(?:-\d{2}(?:-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?)?)?)$/.test(date))) return match;
      const lower = op === 'lt' ? '*' : dates[0];
      const upper = op === 'gt' ? '*' : endOfPeriod(dates[dates.length - 1]);
      // The API expands and re-encodes RQL before parsing it again, leaving !
      // literal. Solr unescapes Unicode inside the quoted _query_ value.
      const solr = `_query_:"{\\u0021field f=collection_date_dr op=Within}[${lower} TO ${upper}]"`;
      return prefix + 'keyword(' + rqlValue.encode(solr) + ')';
    });
  };
});
