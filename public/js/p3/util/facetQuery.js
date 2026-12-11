define(['./rqlValue'], function (rqlValue) {

  /**
   * Queries for the facet filter panel (FilterContainerActionBar).
   *
   * The rule that makes multi-select work: a category's counts are computed
   * with every OTHER category's selection applied, but not its own. Applying
   * a category's own selection to its counts collapses its list to the values
   * already picked, so a second Collection Year can never be added.
   *
   * Commit 2ca54d21b fetched all facets in one request with the full filter
   * applied, which broke exactly that. facetRequests() keeps one request for
   * every category without a selection and adds one per selected category.
   */

  /**
   * keyword(...) for what was typed in the filter row's keyword box: Lucene syntax that the API rejects with a 400
   * ([ ] { } : ~ ^, an unbalanced quote or parenthesis, a trailing AND/OR/NOT, a bare OR) is cleaned out, `*` and `?`
   * stay wildcards, and the result is strictly encoded. '' when nothing is left, so the caller leaves the clause out.
   */
  function keywordClause(value) {
    return rqlValue.keyword(value, { wildcards: true }) ? 'keyword(' + rqlValue.keyword(value, { wildcards: true }) + ')' : '';
  }

  function and(parts) {
    const kept = parts.filter(Boolean);
    if (kept.length < 1) return '';
    if (kept.length === 1) return kept[0];
    return 'and(' + kept.join(',') + ')';
  }

  /**
   * One category's clause. A facet click stores a ready-made string
   * ('eq(...)' or 'or(...)'); a filter parsed from the URL or built by
   * Advanced Search stores an array of clauses, which are alternatives.
   */
  function categoryClause(value) {
    if (Array.isArray(value)) {
      const kept = value.filter(Boolean);
      if (kept.length < 1) return '';
      if (kept.length === 1) return kept[0];
      return 'or(' + kept.join(',') + ')';
    }
    return value || '';
  }

  // A term with no letter or digit (a lone &, ( or -) cannot match anything useful, and the API turns a lone & into a
  // Lucene syntax error for the whole query. A term inside a quoted phrase is not affected: it is kept whole.
  function hasWordChar(term) {
    // anything but ASCII punctuation, control and space: a letter, a digit, or any non-ASCII character
    return /[^\x00-\x2f\x3a-\x40\x5b-\x60\x7b-\x7f]/.test(term);
  }

  function keywordsClause(keywords) {
    return and((keywords || []).filter(Boolean).filter(hasWordChar).map(keywordClause));
  }

  /**
   * The panel's filter: every category's clause plus the keywords, ANDed.
   * `except` leaves one category out. '' when nothing is selected.
   */
  function buildFilter(filterMap, keywords, except) {
    const map = filterMap || {};
    const parts = Object.keys(map)
      .filter(function (cat) { return cat !== except; })
      .map(function (cat) { return categoryClause(map[cat]); });
    parts.push(keywordsClause(keywords));
    return and(parts);
  }

  function fieldName(field) {
    return typeof field === 'string' ? field : field.field;
  }

  /**
   * The facet requests for the panel, as [{ query, fields }]. Categories with
   * no selection share one request with the full filter; each category with
   * a selection gets its own request without its own clause.
   */
  function facetRequests(query, filterMap, keywords, fields) {
    const base = (query && query.charAt(0) === '?') ? query.substr(1) : (query || '');
    const map = filterMap || {};
    const selected = (fields || []).filter(function (f) {
      return !!categoryClause(map[fieldName(f)]);
    });
    const unselected = (fields || []).filter(function (f) {
      return selected.indexOf(f) < 0;
    });

    const requests = [];
    if (unselected.length) {
      requests.push({ query: and([base, buildFilter(map, keywords)]), fields: unselected });
    }
    selected.forEach(function (f) {
      requests.push({ query: and([base, buildFilter(map, keywords, fieldName(f))]), fields: [f] });
    });
    return requests;
  }

  return {
    keywordClause: keywordClause,
    categoryClause: categoryClause,
    buildFilter: buildFilter,
    facetRequests: facetRequests
  };
});
