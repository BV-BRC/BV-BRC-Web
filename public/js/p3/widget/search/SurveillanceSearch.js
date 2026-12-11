define([
  'dojo/_base/declare',
  'dojo/_base/lang',
  './SearchBase',
  'dojo/text!./templates/SurveillanceSearch.html',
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

  return declare([SearchBase], {
    templateString: template,
    searchAppName: 'Surveillance Search',
    pageTitle: 'Surveillance Search | BV-BRC',
    dataKey: 'surveillance',
    resultUrlBase: '/view/SurveillanceList/?',
    resultUrlHash: '#view_tab=surveillance',
    postCreate: function () {
      this.inherited(arguments);

      storeBuilder('surveillance', 'pathogen_test_type').then(lang.hitch(this, (store) => {
        this.pathogenTestTypeNode.store = store
      }))

      storeBuilder('surveillance', 'pathogen_type').then(lang.hitch(this, (store) => {
        this.pathogenTypeNode.store = store;
      }));

      storeBuilder('surveillance', 'pathogen_test_result').then(lang.hitch(this, (store) => {
        this.pathogenTestResultNode.store = store
      }))

      storeBuilder('surveillance', 'subtype').then(lang.hitch(this, (store) => {
        this.subtypeNode.store = store
      }))

      storeBuilder('surveillance', 'host_group').then(lang.hitch(this, (store) => {
        this.hostGroupNode.store = store
      }))

      storeBuilder('surveillance', 'host_common_name').then(lang.hitch(this, (store) => {
        this.hostCommonNameNode.store = store
      }))

      storeBuilder('surveillance', 'host_species').then(lang.hitch(this, (store) => {
        this.hostSpeciesNode.store = store
      }))

      storeBuilder('surveillance', 'geographic_group').then(lang.hitch(this, (store) => {
        this.geographicGroupNode.store = store
      }))

      storeBuilder('surveillance', 'collection_country').then(lang.hitch(this, (store) => {
        this.collectionCountryNode.store = store
      }))

    },
    buildQuery: function () {
      let queryArr = []

      const keywordValue = this.keywordNode.get('value')
      const keywordTerm = rqlValue.keyword(keywordValue)
      if (keywordTerm !== '') {
        queryArr.push(`keyword(${keywordTerm})`)
      }

      const pathogenTestTypeValue = this.pathogenTestTypeNode.get('value')
      if (pathogenTestTypeValue !== '') {
        queryArr.push(`eq(pathogen_test_type,${rqlValue(pathogenTestTypeValue.trim())})`)
      }

      const pathogenTypeValue = this.pathogenTypeNode.get('value');
      if (pathogenTypeValue !== '') {
        queryArr.push(`eq(pathogen_type,${rqlValue(pathogenTypeValue.trim())})`);
      }

      const pathogenTestResultValue = this.pathogenTestResultNode.get('value')
      if (pathogenTestResultValue !== '') {
        queryArr.push(`eq(pathogen_test_result,${rqlValue(pathogenTestResultValue.trim())})`)
      }

      const subtypeValue = this.subtypeNode.get('value')
      if (subtypeValue !== '') {
        queryArr.push(`eq(subtype,${rqlValue(subtypeValue.trim())})`)
      }

      const hostGroupValue = this.hostGroupNode.get('value')
      if (hostGroupValue !== '') {
        queryArr.push(`eq(host_group,${rqlValue(hostGroupValue.trim())})`)
      }

      const hostCommonNameValue = this.hostCommonNameNode.get('value')
      if (hostCommonNameValue !== '') {
        queryArr.push(`eq(host_common_name,${rqlValue(hostCommonNameValue.trim())})`)
      }

      const hostSpeciesValue = this.hostSpeciesNode.get('value')
      if (hostSpeciesValue !== '') {
        queryArr.push(`eq(host_species,${rqlValue(hostSpeciesValue.trim())})`)
      }

      const geographicGroupValue = this.geographicGroupNode.get('value')
      if (geographicGroupValue !== '') {
        queryArr.push(`eq(geographic_group,${rqlValue(geographicGroupValue.trim())})`)
      }

      const collectionCountryValue = this.collectionCountryNode.get('value')
      if (collectionCountryValue !== '') {
        queryArr.push(`eq(collection_country,${rqlValue(collectionCountryValue.trim())})`)
      }

      const collectionYearFromValue = parseInt(this.collectionYearFromNode.get('value'))
      const collectionYearToValue = parseInt(this.collectionYearToNode.get('value'))
      if (!isNaN(collectionYearFromValue) && !isNaN(collectionYearToValue)) {
        // between
        queryArr.push(`between(collection_year,${collectionYearFromValue},${collectionYearToValue})`)
      } else if (!isNaN(collectionYearFromValue)) {
        // gt
        queryArr.push(`between(collection_year,${collectionYearFromValue},*)`)
      } else if (!isNaN(collectionYearToValue)) {
        // lt
        queryArr.push(`between(collection_year,*,${collectionYearToValue})`)
      }

      const advancedQueryArr = this._buildAdvancedQuery()
      if (advancedQueryArr.length > 0) {
        queryArr = queryArr.concat(advancedQueryArr)
      }

      if (queryArr.length === 0) {
        return 'eq(id,*)'
      } else {
        return queryArr.join('&')
      }
    }
  })
})
