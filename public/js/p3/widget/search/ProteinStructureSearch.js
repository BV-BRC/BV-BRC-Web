define([
  'dojo/_base/declare',
  'dojo/_base/lang',
  './SearchBase',
  'dojo/text!./templates/ProteinStructureSearch.html',
  './FacetStoreBuilder',
  'p3/util/rqlValue',
], function (
  declare,
  lang,
  SearchBase,
  template,
  storeBuilder,
  rqlValue,
) {

  function sanitizeInput(str) {
    return str.replace(/\(|\)|\.|\*|\||\[|\]/g, '')
  }

  return declare([SearchBase], {
    templateString: template,
    searchAppName: 'Protein Structure Search',
    pageTitle: 'Protein Structure Search | BV-BRC',
    dataKey: 'protein_structure',
    resultUrlBase: '/view/ProteinStructureList/?',
    resultUrlHash: '#view_tab=structures',
    postCreate: function () {
      this.inherited(arguments);

      storeBuilder('protein_structure', 'method').then(lang.hitch(this, (store) => {
        this.methodNode.store = store
      }))
    },
    buildQuery: function () {
      let queryArr = []

      const keywordValue = this.keywordNode.get('value')
      const keywordTerm = rqlValue.keyword(keywordValue)
      if (keywordTerm !== '') {
        queryArr.push(`keyword(${keywordTerm})`)
      }

      const taxonNameValue = this.taxonNameNode.get('value')
      if (taxonNameValue !== '') {
        queryArr.push(`eq(taxon_lineage_ids,${sanitizeInput(taxonNameValue)})`)
      }

      const pdbIDValue = this.pdbIDNode.get('value')
      if (pdbIDValue !== '') {
        queryArr.push(`eq(pdb_id,${rqlValue(pdbIDValue)})`)
      }

      const genomeIDValue = this.genomeIDNode.get('value')
      if (genomeIDValue !== '') {
        queryArr.push(`eq(genome_id,${rqlValue.encode(genomeIDValue.trim())})`)
      }

      const brcIDValue = this.brcIDNode.get('value')
      if (brcIDValue !== '') {
        queryArr.push(`eq(patric_id,${rqlValue.encode(brcIDValue.trim())})`)
      }

      const descriptionValue = this.descriptionNode.get('value')
      if (descriptionValue !== '') {
        // The collection's field is title (there is no description: every search with this box was a 400)
        queryArr.push(rqlValue.words('title', descriptionValue))
      }

      const geneValue = this.geneNode.get('value')
      if (geneValue !== '') {
        queryArr.push(rqlValue.words('gene', geneValue))
      }

      const productValue = this.productNode.get('value')
      if (productValue !== '') {
        queryArr.push(rqlValue.words('product', productValue))
      }

      const methodValue = this.methodNode.get('value')
      if (methodValue !== '') {
        queryArr.push(`eq(method,${rqlValue(methodValue)})`)
      }

      const advancedQueryArr = this._buildAdvancedQuery()
      if (advancedQueryArr.length > 0) {
        queryArr = queryArr.concat(advancedQueryArr)
      }

      return queryArr.join('&')
    }
  })
})
