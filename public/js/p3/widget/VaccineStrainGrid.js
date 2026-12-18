define([
  'dojo/_base/declare',
  './PriorityPathogenGrid',
  '../util/pathogenLookups'
], function (
  declare,
  PriorityPathogenGrid, pathogenLookups) {

  // The genome behind an accession is found by util/pathogenLookups, which batches the lookups of all the cells
  // rendered at once.
  function lookupGenomeId(accession) {
    return pathogenLookups.genomeId(accession);
  }

  var ACCESSION_HEADER_RE = /genbank accession/i;

  function renderAccessionCell(object, value) {
    var wrapper = document.createElement('span');
    if (!value || !value.trim()) {
      return wrapper;
    }
    wrapper.title = value.trim();

    // Cells may hold one or more accessions: "KF356051" or "AF008668; CY113469"
    var parts = value.split(';');
    parts.forEach(function (part, i) {
      part = part.trim();
      if (!part) { return; }

      if (i > 0) {
        wrapper.appendChild(document.createTextNode('; '));
      }

      var node = document.createElement('span');
      node.textContent = part;
      wrapper.appendChild(node);

      lookupGenomeId(part).then(function (genomeId) {
        if (!genomeId || !node.parentNode) { return; }
        var a = document.createElement('a');
        a.href = 'https://www.bv-brc.org/view/Genome/' + genomeId;
        a.textContent = part;
        a.title = part;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        node.parentNode.replaceChild(a, node);
      });
    });

    return wrapper;
  }

  return declare([PriorityPathogenGrid], {
    _postProcessColumn: function (colDef, rank, header /* , key */) {
      this.inherited(arguments);
      if (ACCESSION_HEADER_RE.test(header)) {
        colDef.renderCell = renderAccessionCell;
      }
    }
  });
});
