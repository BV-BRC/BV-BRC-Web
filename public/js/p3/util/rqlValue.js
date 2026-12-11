define([], function () {
  /**
   * Turn one field value into a safe RQL token (RQL_VALUES.md, level A).
   *
   * Quote it (A1) and percent-encode every byte except A-Z a-z 0-9 - _ . ~ (A2).
   * That is stricter than encodeURIComponent, which leaves ! ' ( ) * bare; ( ) and '
   * are RQL syntax, so a bare one in a value is read as the start of an operator.
   *
   * Use it for strings only. Numbers, booleans, dates and the wildcard * are not quoted,
   * and field names are never encoded:  eq(genome_id,83332.12)  eq(sequence_id,*)
   *
   * Never apply it to a whole RQL expression, and do not encode the result again for a URL
   * query string or an rqlquery POST body (both carry RQL as-is). Inside a URL parameter or
   * an HTML form field, encodeURIComponent the finished expression once.
   *
   *   'eq(product,' + rqlValue('Enoyl-CoA hydratase (EC 4.2.1.17)') + ')'
   *   -> eq(product,%22Enoyl-CoA%20hydratase%20%28EC%204.2.1.17%29%22)
   */
  function strict(s) {
    return encodeURIComponent(String(s)).replace(/[!'()*]/g, function (c) {
      return '%' + c.charCodeAt(0).toString(16).toUpperCase();
    });
  }

  function rqlValue(s) {
    return '%22' + strict(s) + '%22';
  }

  /** in(field,( ... )) list body: every value quoted and encoded, joined by the list's own commas (A3). */
  rqlValue.list = function (values) {
    return '(' + values.map(rqlValue).join(',') + ')';
  };

  /** Encode without quoting, for the rare place a value is not a string token (a keyword() term). */
  rqlValue.encode = strict;

  // a letter, a digit, or any non-ASCII character: anything but ASCII punctuation, control characters and space
  function hasWordChar(term) {
    for (var i = 0; i < term.length; i++) {
      var c = term.charCodeAt(i);
      if (c > 127 || (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) return true;
    }
    return false;
  }

  /**
   * Text typed into a free-text box that means "all of these words", as an RQL clause for `field`.
   *
   * eq(field,hydratase enoyl) is an AND of the words in either order, and is what these boxes have always done;
   * quoting the whole thing would change it to a phrase (7.9M rows to 3,984 for that example). This writes the
   * same meaning explicitly, one strictly encoded quoted word each, so ( ) ' ! & % and a dot inside a word survive:
   *   words('product', 'Enoyl-CoA hydratase (EC 4.2.1.17)')
   *   -> and(eq(product,%22Enoyl-CoA%22),eq(product,%22hydratase%22),eq(product,%22%28EC%22),eq(product,%224.2.1.17%29%22))
   * A word with no letter or digit (a lone - or &) is dropped. One word gives a single eq(). If nothing is left the
   * whole text is searched as a quoted phrase, so the clause is never empty.
   */
  rqlValue.words = function (field, text) {
    var words = String(text).trim().split(/\s+/).filter(hasWordChar);
    if (words.length === 0) return 'eq(' + field + ',' + rqlValue(String(text).trim()) + ')';
    var clauses = words.map(function (w) { return 'eq(' + field + ',' + rqlValue(w) + ')'; });
    return clauses.length === 1 ? clauses[0] : 'and(' + clauses.join(',') + ')';
  };

  /**
   * Text typed into a keyword box, cleaned and strictly encoded for keyword(...). The API passes keyword() text to
   * Solr as a query, so Lucene syntax in what a person typed is a parse error (400): [ ] { } : ~ ^ and the wildcards
   * * ? are replaced by spaces; an unbalanced quote or parenthesis group is removed; a leading / - + ! on a word, a
   * word made only of operators, and a leading or trailing AND / OR / NOT are dropped. Dots, pipes, slashes inside a
   * word, apostrophes, ampersands and so on are kept: they are data (EC 4.2.1.17, fig|83332.12.peg.1, A/Texas/37/2024).
   * Returns '' when nothing is left; the caller should then not send keyword().
   * { wildcards: true } keeps * and ? (they go out as %2A and %3F and stay wildcards); a lone * is kept as it is.
   */
  rqlValue.keyword = function (text, opts) {
    var keepWildcards = !!(opts && opts.wildcards);
    if (keepWildcards && String(text).trim() === '*') return strict('*');
    var t = String(text).replace(keepWildcards ? /[[\]{}:~^]/g : /[[\]{}:~^*?]/g, ' ');
    if ((t.match(/"/g) || []).length % 2) t = t.replace(/"/g, ' ');
    // balanced parentheses are fine for Solr; anything else is not
    var depth = 0;
    var ok = true;
    t.split('').forEach(function (ch) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (depth < 0) ok = false;
    });
    if (depth !== 0) ok = false;
    if (!ok) t = t.replace(/[()]/g, ' ');
    // Solr rejects an empty group, and so does a keyword with nothing to match
    while (/\(\s*\)/.test(t)) t = t.replace(/\(\s*\)/g, ' ');
    if (!hasWordChar(t)) return '';
    var words = t.split(/\s+/).filter(Boolean)
      .map(function (w) { return w.replace(/^[-+!/]+(?=.)/, ''); })
      .filter(function (w) { return !/^[-+!&|/]+$/.test(w); });
    while (words.length && /^(AND|OR|NOT)$/.test(words[0])) words.shift();
    while (words.length && /^(AND|OR|NOT)$/.test(words[words.length - 1])) words.pop();
    return words.length ? strict(words.join(' ')) : '';
  };

  /**
   * A wildcard pattern the user asked for (RQL_VALUES.md rule A5): `*` matches any run of characters and `?` exactly one.
   * Sent unquoted, with the wildcards as %2A / %3F and everything else strictly encoded. Quoting a pattern would make the
   * wildcard a literal character, so a literal value is rqlValue(), never this.
   *
   * It refuses what cannot work, because none of it is an error from the API, only silently wrong rows:
   *   - no * or ?          not a pattern (use rqlValue)
   *   - white space        a pattern is one token
   *   - on a string_ci field (product, gene, genome_name, taxon_name) punctuation: the analyzer splits the stored value into
   *     word parts and a pattern matches within one, so `ammonia-lyase*` matches nothing. Letters, digits (and non-ASCII
   *     letters) only.
   * On a string field (pdb_id, feature_type) the whole value is matched, case-sensitively, and punctuation is fine.
   *   pattern('lyase*', { fieldType: 'string_ci' })  ->  lyase%2A      pattern('*RNA')  ->  %2ARNA
   */
  rqlValue.pattern = function (s, opts) {
    s = String(s);
    if (!/[*?]/.test(s)) throw new Error('rqlValue.pattern: no * or ?; use rqlValue() for a literal value');
    if (/\s/.test(s)) throw new Error('rqlValue.pattern: a pattern cannot contain white space');
    if (opts && opts.fieldType === 'string_ci' && /[^A-Za-z0-9*?\u0080-\uFFFF]/.test(s)) {
      throw new Error('rqlValue.pattern: on a string_ci field punctuation makes a pattern match nothing');
    }
    return s.split(/([*?])/).map(function (p) {
      return p === '*' ? '%2A' : p === '?' ? '%3F' : strict(p);
    }).join('');
  };

  return rqlValue;
});
