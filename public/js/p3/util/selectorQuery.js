define(['./rqlValue'], function (rqlValue) {
  /**
   * The RQL that the type-ahead selectors (GenomeNameSelector, StructureIdSelector, TaxIDSelector, UserSelector) build from what a person is typing. Each searches with a wildcard or a regular expression on purpose, so
   * the typed text cannot simply be quoted: it is cleaned for what that kind of match allows, then strictly encoded
   * (RQL_VALUES.md rules A2 and A5). Before, it was dropped into the query as typed, so a ( ) ' & , or a space in the text
   * broke the request, and for UserSelector a ( or [ was a regular-expression error (500 from the user service).
   *
   * Each function returns '' (or [] for clauses) when nothing searchable is left; the widget then does not query.
   */

  // letters and digits only: ASCII punctuation, white space and control characters out, non-ASCII letters kept
  var NOT_WORD = /[^A-Za-z0-9\u0080-\uFFFF]/g;

  function wordChars(text) {
    return String(text).replace(NOT_WORD, '');
  }

  /**
   * `*text*` for a string_ci field (genome_name). The index holds a name with its words joined as well as split, so the
   * words are joined too: "Escherichia coli" is *Escherichiacoli* (119,767 genomes), the way this selector always searched.
   * Everything but letters and digits is dropped, which is what a pattern on a string_ci field needs; the old blacklist missed
   * . / \ [ ] { }, so "E. coli" became *E.coli*, which matches nothing.
   */
  function containsPattern(text) {
    var w = wordChars(text);
    return w ? rqlValue.pattern('*' + w + '*', { fieldType: 'string_ci' }) : '';
  }

  /**
   * `*text*` for a string field (genome_id, searched alongside genome_name): the match is on the whole value, so punctuation is
   * part of it and is kept, encoded (83332.12 must stay 83332.12); white space and the wildcards go, a pattern being one token.
   */
  function containsStringPattern(text) {
    var w = String(text).replace(/[\\*?\s]/g, '');
    return w ? rqlValue.pattern('*' + w + '*', { fieldType: 'string' }) : '';
  }

  /**
   * `TEXT*` for a string field holding an upper-case id (pdb_id). The match is on the whole value and case-sensitive, so the
   * text is upper-cased; a pattern is one token, so white space goes; the wildcards dijit puts a backslash in front of, and the
   * ones typed, go (the trailing * is the prefix match). Punctuation stays: AF-A0... is a real id.
   */
  function prefixPattern(text) {
    var w = String(text).replace(/[\\*?\s]/g, '').toUpperCase();
    return w ? rqlValue.pattern(w + '*', { fieldType: 'string' }) : '';
  }

  /** A taxon id typed into a box: strictly encoded, so text that is not an id finds nothing instead of breaking the query. */
  function exactId(text) {
    var t = String(text).trim();
    return t ? rqlValue.encode(t) : '';
  }

  /**
   * The value for the user service, which matches names with a regular expression: `re:^typed`. The typed text is escaped so
   * ( [ . + ? etc. are literal (an unescaped ( or [ is a 500), and strictly encoded. dijit puts a backslash in front of a typed
   * * ? or \ ; that is undone first. A value that is not the re: form is an exact lookup by id, and is only encoded.
   */
  function userValue(raw) {
    var typed = String(raw);
    var prefix = /^re:%5e/i;
    if (!prefix.test(typed)) return rqlValue.encode(typed);
    typed = typed.replace(prefix, '').replace(/\\([\\*?])/g, '$1');
    return 're:%5E' + rqlValue.encode(typed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  }

  return {
    containsPattern: containsPattern,
    containsStringPattern: containsStringPattern,
    prefixPattern: prefixPattern,
    exactId: exactId,
    userValue: userValue
  };
});
