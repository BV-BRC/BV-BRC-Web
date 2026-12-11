define([], function () {
  /**
   * The grid sends the filter from a URL fragment (#...filter=...) to the API as is, and the browser leaves a bare
   * apostrophe in a fragment alone (it only rewrites one in the query part). The API answers 400 to a bare ' in
   * a query. Links made before the filters were strictly encoded (bookmarks, mail, saved searches) can carry one, and
   * so can any code that still builds a fragment with encodeURIComponent.
   *
   * A ' is never RQL syntax, only part of a value, so encoding it here is safe and fixes every such link at once.
   * A value already written as %27 has no ' to encode, so new links are untouched.
   */
  return function (filter) {
    return typeof filter === 'string' ? filter.replace(/'/g, '%27') : filter;
  };
});
