define([
  'dojo/_base/declare',
  'dojo/_base/lang',
  './SearchBase',
  'dojo/text!./templates/SubsystemSearch.html',
  './FacetStoreBuilder',
  './PathogenGroups',
  'p3/util/rqlValue',
], function (
  declare,
  lang,
  SearchBase,
  template,
  storeBuilder,
  pathogenGroupStore,
  rqlValue,
) {

  function sanitizeInput(str) {
    return str.replace(/\(|\)|\.|\*|\||\[|\]/g, '')
  }

  return declare([SearchBase], {
    templateString: template,
    searchAppName: 'Subsystem Search',
    pageTitle: 'Subsystem Search | BV-BRC',
    dataKey: 'subsystem',
    resultUrlBase: '/view/SubsystemList/?',
    resultUrlHash: '#view_tab',
    postCreate: function () {
      this.inherited(arguments)

      this.pathogenGroupNode.store = pathogenGroupStore
      storeBuilder('subsystem_ref', 'subsystem_id').then(lang.hitch(this, (store) => {
        this.subsystemIDNode.store = store
      }))
      storeBuilder('subsystem_ref', 'subsystem_name').then(lang.hitch(this, (store) => {
        this.subsystemNameNode.store = store
      }))
    },
    buildQuery: function () {
      let queryArr = []
      let genomeQuery = ''

      // genome metadata
      let genomeQueryArr = []

      const pathogenGroupValue = this.pathogenGroupNode.get('value')
      if (pathogenGroupValue !== '') {
        genomeQueryArr.push(`eq(taxon_lineage_ids,${sanitizeInput(pathogenGroupValue)})`)
      }

      const taxonNameValue = this.taxonNameNode.get('value')
      if (taxonNameValue !== '') {
        genomeQueryArr.push(`eq(taxon_lineage_ids,${sanitizeInput(taxonNameValue)})`)
      }

      if (genomeQueryArr.length > 0) {
        genomeQuery = `genome(${genomeQueryArr.join(',')})`
      }

      // subsystem specific search
      const keywordValue = this.keywordNode.get('value')
      const keywordTerm = rqlValue.keyword(keywordValue)
      if (keywordTerm !== '') {
        queryArr.push(`keyword(${keywordTerm})`)
      }

      const genomeIDValue = this.genomeIDNode.get('value')
      if (genomeIDValue !== '') {
        queryArr.push(`eq(genome_id,${rqlValue.encode(genomeIDValue.trim())})`)
      }

      const brcIDValue = this.brcIDNode.get('value')
      if (brcIDValue !== '') {
        queryArr.push(`eq(patric_id,${rqlValue.encode(brcIDValue.trim())})`)
      }

      const subsystemIDValue = this.subsystemIDNode.get('value')
      if (subsystemIDValue !== '') {
        queryArr.push(`eq(subsystem_id,"${sanitizeInput(subsystemIDValue)}")`)
      }

      const subsystemNameValue = this.subsystemNameNode.get('value')
      if (subsystemNameValue !== '') {
        queryArr.push(`eq(subsystem_name,${rqlValue(subsystemNameValue)})`)
      }

      const subsystemRoleValue = this.subsystemRoleNode.get('value')
      if (subsystemRoleValue !== '') {
        // The collection's field is role_name (there is no subsystem_role: every search with this box was a 400). It holds
        // the whole role name, exactly and case-sensitively, e.g. "Shikimate kinase I (EC 2.7.1.71)", so it is a quoted value.
        queryArr.push(`eq(role_name,${rqlValue(subsystemRoleValue.trim())})`)
      }

      const advancedQueryArr = this._buildAdvancedQuery()
      if (advancedQueryArr.length > 0) {
        queryArr = queryArr.concat(advancedQueryArr)
      }

      const query = queryArr.join('&')
      if (genomeQuery !== '') {
        return query + genomeQuery
      } else {
        return query
      }
    }
  })
})
