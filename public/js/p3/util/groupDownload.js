define([
  './QueryDescriptor',
  './rqlValue'
], function (
  QueryDescriptor,
  rqlValue
) {
  /**
   * Download the members of selected workspace groups through the download wizard.
   *
   * A selected genome group is a set of genomes and a feature group a set of
   * features, so the download is what the wizard gives for that set "showing":
   * the same formats, FASTA headers and column choices as any genome or feature
   * table. Several groups of the same kind download as one set, the union of
   * their members. Groups of different kinds cannot share a download (genomes
   * and features are different collections), so a mixed selection has no
   * descriptor and the action is not offered for it.
   *
   * The query is RQL against the data API's group macros:
   *
   *   in(genome_id,GenomeGroup(<path>))                one group
   *   or(in(genome_id,GenomeGroup(<a>)),in(...<b>))    several (a union)
   *
   * Do NOT write several groups as in(genome_id,(GenomeGroup(a),GenomeGroup(b))):
   * the API accepts it and silently matches nothing (measured: 0 rows against two
   * groups of 8 and 2).
   *
   * The path is encoded strictly inside the macro and never quoted (RQL_VALUES.md rule A6):
   * a group name may contain ( ) ' and RQL would otherwise end the argument there.
   */
  var KINDS = {
    genome_group: { dataType: 'genome', primaryKey: 'genome_id', macro: 'GenomeGroup', noun: 'Genome group', plural: 'genome groups' },
    feature_group: { dataType: 'genome_feature', primaryKey: 'feature_id', macro: 'FeatureGroup', noun: 'Feature group', plural: 'feature groups' }
  };

  function encodePath(path) {
    return rqlValue.encode(path);
  }

  function baseName(path) {
    var parts = String(path || '').replace(/\/+$/, '').split('/');
    return parts[parts.length - 1] || path;
  }

  /**
   * @param {Array} groups  selected workspace objects ({type, path, ...})
   * @returns {{kind:Object, paths:Array, rqlQuery:string}|null}
   *   null when nothing usable is selected or the groups are not all one kind
   */
  function plan(groups) {
    if (!groups || !groups.length) return null;
    var kind = KINDS[groups[0].type];
    if (!kind) return null;
    var paths = [];
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      if (!g || g.type !== groups[0].type || !g.path) return null;
      if (paths.indexOf(g.path) === -1) paths.push(g.path);
    }
    var terms = paths.map(function (p) {
      // rql-reviewed: kind is one of the two fixed KINDS entries; only the path is data, and it is strictly encoded
      return 'in(' + kind.primaryKey + ',' + kind.macro + '(' + rqlValue.encode(String(p).replace(/^\/public(?=\/)/, '')) + '))';
    });
    return {
      kind: kind,
      paths: paths,
      rqlQuery: terms.length === 1 ? terms[0] : 'or(' + terms.join(',') + ')'
    };
  }

  /** Whether the download action applies to this selection. */
  function canDownload(groups) {
    return plan(groups) !== null;
  }

  /**
   * A QueryDescriptor for the wizard, with nothing selected so that the
   * wizard's record scope is the whole set.
   */
  function descriptorFor(groups) {
    var p = plan(groups);
    if (!p) return null;
    var name = p.paths.length === 1
      ? p.kind.noun + ': ' + baseName(p.paths[0])
      : p.paths.length + ' ' + p.kind.plural;
    return QueryDescriptor.create({
      dataType: p.kind.dataType,
      primaryKey: p.kind.primaryKey,
      rqlQuery: p.rqlQuery,
      name: name,
      source: 'workspace_group'
    });
  }

  return {
    plan: plan,
    canDownload: canDownload,
    descriptorFor: descriptorFor,
    encodePath: encodePath
  };
});
