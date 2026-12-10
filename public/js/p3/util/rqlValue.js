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

  return rqlValue;
});
