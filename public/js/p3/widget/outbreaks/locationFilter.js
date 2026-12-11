define(['../../util/rqlValue'], function (rqlValue) {
  /**
   * The location part of an outbreak popup's "view these genomes" link, as RQL clauses (each with its leading comma)
   * to splice into the and(...) of a #filter= fragment. Values are quoted and strictly encoded (RQL_VALUES.md A1, A2):
   * the browser leaves a bare ' or ( ) in a fragment alone, and the genomes grid sends the fragment on as it is.
   *
   * Takes the state and country as they are, not the "State, Country" label: a name may contain a comma.
   *   locationFilter('Texas', 'USA') -> ,eq(state_province,%22Texas%22),eq(isolation_country,%22USA%22)
   */
  return function locationFilter(state, country) {
    var f = '';
    if (state) f += ',eq(state_province,' + rqlValue(state) + ')';
    if (country) f += ',eq(isolation_country,' + rqlValue(country) + ')';
    return f;
  };
});
