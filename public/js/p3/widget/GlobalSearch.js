define([
  'dojo/_base/declare', 'dijit/_WidgetBase', 'dojo/on', 'dojo/dom-construct',
  'dojo/dom-class', 'dijit/_TemplatedMixin', 'dijit/_WidgetsInTemplateMixin',
  'dojo/text!./templates/GlobalSearch.html', './Button', 'dijit/registry', 'dojo/_base/lang',
  'dojo/dom', 'dojo/topic', 'dijit/form/TextBox', 'dojo/keys', 'dijit/_FocusMixin', 'dijit/focus',
  '../util/searchToQuery', '../util/searchToQueryWithOr', '../util/searchToQueryWithQuoteOr', '../util/searchToQueryWithQuoteAnd'
], function (
  declare, WidgetBase, on, domConstruct,
  domClass, Templated, WidgetsInTemplate,
  template, Button, Registry, lang,
  dom, Topic, TextBox, keys, FocusMixin, focusUtil,
  searchToQuery, searchToQueryWithOr, searchToQueryWithQuoteOr, searchToQueryWithQuoteAnd
) {

  function processQuery(query, searchOption) {
    // console.log("processQuery query: ", query, "searchOption: ", searchOption);
    // replace some special characters
    // An apostrophe inside a word is data (Bird's-foot, Cote d'Ivoire, O'Brien): keep it, the terms are strictly encoded below.
    // A stray one standing alone, or the quotes around 'a term', add nothing and would only make an empty term.
    query = query.replace(/(^|\s)'+(?=\s|$)/g, ' ').replace(/:/g, ' ');
    // Solr reads ~ (fuzzy) and ^ (boost) as operators and answers 400 to a bare one, and a quote with no partner. Nobody
    // types these to mean the operator, so they become spaces; a lone quote is dropped.
    query = query.replace(/[~^]/g, ' ');
    if ((query.match(/"/g) || []).length % 2) { query = query.replace(/"/g, ' '); }
    // An operator with nothing on one side (`coli OR`, `coli NOT`, a lone `OR`) is a Solr syntax error, so it is dropped.
    // A leading NOT is kept: `NOT phage coli` is a real search.
    query = query.replace(/^(\s*(or|and)(?=\s|$))+/i, '').replace(/(\s+(or|and|not))+\s*$/i, '').trim();
    if (!query.match(/[a-z0-9]/i) || /^not$/i.test(query)) { return ''; }
    // A hyphen between letters or digits is part of the word (K-12, H3N2-like, 5-HT): hold it aside so it survives the clean-up below.
    query = query.replace(/([A-Za-z0-9])-(?=[A-Za-z0-9])/g, '$1\u0001');
    // console.log("query", query);

    // replace special words/characters: (+), (-), +, - , <, >, /, \ with a space as they are causing solr query problems when included in the keywords
    query =  query.replace(/\(\+\)/g, ' ').replace(/\(-\)/g, ' ').replace(/,|\+|-|=|<|>|\\|\//g, ' ');
    // console.log("query", query);

    // When query phrase is quoted, the whole phrase should be search as one keyword unless it contains (), {}, []
    // e.g. "EC 2.1.1.1" should be search as "EC 3.2.1.1" not "EC AND 3.2.1.1"
    // However if user specify "amylase (EC 3.2.1.1)", "amylase (EC 3.2.1.1)" can not be submitted as solr query as it contains ()
    if (query.charAt(0) == '"' && query.match(/\(|\)|\[|\]|\{|\}/)) {
      query =  query.replace(/"/g, '');
    }

    // This handles special implementation of doing exact search for possible ids such as fig id, EC number etc.
    // When these id patterns are detected, quotes will be added for them in the search term
    if (query.charAt(0) != '"' || query.match(/\(|\)|\[|\]|\{|\}/)) {

      // keywords should not include {}, [] or () characters
      var keywords = query.split(/\s|\(|\)|\[|\]|\{|\}/);
      // console.log("keywords", keywords);

      // Add quotes for IDs: handle fig id (e.g. fig|83332.12.peg.1),  genome id (e.g. 83332.12), EC number (e.g. 2.1.1.1), other ids with number.number, number only, IDs ending with numbers (at least 1 digit).
      for (var i = 0; i < keywords.length; i++) {
        if (keywords[i].charAt(0) != '"' && keywords[i].charAt(keywords[i].length - 1) != '"') { // if not already quoted
          // if (keywords[i].match(/^fig\|[0-9]+/) != null || keywords[i].match(/[0-9]+\.[0-9]+/) != null || keywords[i].match(/^[0-9]+$/) != null || keywords[i].match(/[0-9]+$/) != null){
          if (keywords[i].match(/^fig\|[0-9]+/) != null || keywords[i].match(/[0-9]+\.[0-9]+/) != null || keywords[i].match(/[0-9]+$/) != null || keywords[i].indexOf('\u0001') != -1) {
            keywords[i] = '"' + keywords[i] + '"';
          }
        }
      }
      query = keywords.join(' ');
    }
    query = query.replace(/\u0001/g, '-');
    var q = searchToQuery(query);

    if (searchOption == 'option_or') {
      q = searchToQueryWithOr(query);
    }
    else if (searchOption == 'option_or2') {
      q = searchToQueryWithQuoteOr(query);
    }
    else if (searchOption == 'option_and2') {
      q = searchToQueryWithQuoteAnd(query);
    }

    return q;
  }

  return declare([WidgetBase, Templated, WidgetsInTemplate, FocusMixin], {
    templateString: template,
    baseClass: 'GlobalSearch',
    disabled: false,
    value: '',
    _setValueAttr: function (q) {
      this.query = q;
      this.searchInput.set('value', q);
    },

    onKeypress: function (evt) {
      if (evt.charOrCode == keys.ENTER) {
        var query = this.searchInput.get('value').replace(/^\s+|\s+$/g, '');
        var searchFilter = this.searchFilter.get('value');
        var searchOption = this.searchOption.get('value');
        if (!query || !query.match(/[a-z0-9]/i)) {
          return;
        }

        console.log('Search Filter: ', searchFilter, 'searchOption=', searchOption);
        var q = processQuery(query, searchOption);
        console.log('Search query q=: ', q);
        if (!q) { return; }

        // var clear = false;
        switch (searchFilter) {
          case 'everything':
            Topic.publish('/navigate', { href: '/search/?' + q });
            // clear = true;
            break;
          case 'sp_genes':
            Topic.publish('/navigate', { href: '/view/SpecialtyGeneList/?' + q });
            // clear = true;
            break;
          case 'genome_features':
            Topic.publish('/navigate', { href: '/view/FeatureList/?' + q + '#view_tab=features&defaultSort=-score' });
            // clear = true;
            break;
          case 'proteins':
            Topic.publish('/navigate', { href: '/view/ProteinList/?' + q + '#view_tab=proteins&defaultSort=-score' });
            // clear = true;
            break;
          case 'genome_sequences':
            Topic.publish('/navigate', { href: '/view/SequenceList/?' + q });
            // clear = true;
            break;
          case 'strains':
            Topic.publish('/navigate', { href: '/view/StrainList/?' + q });
            break;
          case 'genomes':
            Topic.publish('/navigate', { href: '/view/GenomeList/?' + q + '#view_tab=genomes&defaultSort=-score' });
            // clear = true;
            break;
          case 'protein_features':
            Topic.publish('/navigate', { href: '/view/ProteinFeaturesList/?' + q });
            break;
          case 'protein_structures':
            Topic.publish('/navigate', { href: '/view/ProteinStructureList/?' + q });
            break;
          case 'pathways':
            Topic.publish('/navigate', { href: '/view/PathwayList/?' + q });
            break;
          case 'subsystems':
            Topic.publish('/navigate', { href: '/view/SubsystemList/?' + q });
            break;
          case 'surveillance':
            Topic.publish('/navigate', { href: '/view/SurveillanceList/?' + q });
            break;
          case 'serology':
            Topic.publish('/navigate', { href: '/view/SerologyList/?' + q });
            break;
          case 'experiments':
            Topic.publish('/navigate', { href: '/view/ExperimentList/?' + q });
            // clear = true;
            break;
          case 'taxonomy':
            Topic.publish('/navigate', { href: '/view/TaxonList/?' + q });
            // clear = true;
            break;
          case 'antibiotic':
            Topic.publish('/navigate', { href: '/view/AntibioticList/?' + q });
            // clear = true;
            break;
          case 'epitope':
            Topic.publish('/navigate', { href: '/view/EpitopeList/?' + q });
            // clear = true;
            break;
          case 'feature_id':
            // Extract all fig| IDs from the query text
            var figIds = query.match(/fig\|[0-9]+\.[0-9]+\.[^.\s]+\.[0-9]+/g) || [];
            if (figIds.length === 1) {
              // Single feature ID - go to feature page
              Topic.publish('/navigate', { href: '/view/Feature/' + encodeURIComponent(figIds[0]) });
            } else if (figIds.length > 1) {
              // Multiple feature IDs - go to feature list with in() query
              // Escape | as %7C for the query
              var escapedIds = figIds.map(function(id) { return id.replace(/\|/g, '%7C'); });
              var featureQuery = 'in(patric_id,(' + escapedIds.join(',') + '))';
              Topic.publish('/navigate', { href: '/view/FeatureList/?' + featureQuery });
            }
            break;
          case 'genome_id':
            // Extract all genome IDs (number.number pattern) from the query text
            var genomeIds = query.match(/\b[0-9]+\.[0-9]+\b/g) || [];
            // Filter out duplicates
            genomeIds = genomeIds.filter(function(id, index, self) {
              return self.indexOf(id) === index;
            });
            if (genomeIds.length === 1) {
              // Single genome ID - go to genome page
              Topic.publish('/navigate', { href: '/view/Genome/' + genomeIds[0] });
            } else if (genomeIds.length > 1) {
              // Multiple genome IDs - go to genome list with in() query
              var genomeQuery = 'in(genome_id,(' + genomeIds.join(',') + '))';
              Topic.publish('/navigate', { href: '/view/GenomeList/?' + genomeQuery });
            }
            break;
          default:
            console.log('Do Search: ', searchFilter, query);
        }

        // disabled for now per #978
        // if(clear){
        // this.searchInput.set("value", '');
        // }

        on.emit(this.domNode, 'dialogAction', { action: 'close', bubbles: true });

        // console.log("Do Search: ", searchFilter, query);
      }
    },
    onClickAdvanced: function (evt) {
      var query = this.searchInput.get('value').replace(/^\s+|\s+$/g, '');
      var searchFilter = this.searchFilter.get('value');
      var searchOption = this.searchOption.get('value');

      if (!query || !query.match(/[a-z0-9]/i)) {
        return;
      }

      var q = processQuery(query, searchOption);
      if (!q) { return; }
      switch (searchFilter) {
        case 'everything':
          Topic.publish('/navigate', { href: '/search/?' + q });
          break;
        case 'sp_genes':
          Topic.publish('/navigate', { href: '/view/SpecialtyGeneList/?' + q });
          break;
        case 'genome_features':
          Topic.publish('/navigate', { href: '/view/FeatureList/?' + q + '#view_tab=features&defaultSort=-score' });
          break;
        case 'proteins':
          Topic.publish('/navigate', { href: '/view/ProteinList/?' + q + '#view_tab=proteins&defaultSort=-score' });
          break;
        case 'genome_sequences':
          Topic.publish('/navigate', { href: '/view/SequenceList/?' + q });
          break;
        case 'strains':
          Topic.publish('/navigate', { href: '/view/StrainList/?' + q });
          break;
        case 'genomes':
          Topic.publish('/navigate', { href: '/view/GenomeList/?' + q });
          break;
        case 'protein_features':
          Topic.publish('/navigate', { href: '/view/ProteinFeaturesList/?' + q });
          break;
        case 'protein_structures':
          Topic.publish('/navigate', { href: '/view/ProteinStructureList/?' + q });
          break;
        case 'pathways':
          Topic.publish('/navigate', { href: '/view/PathwayList/?' + q });
          break;
        case 'subsystems':
          Topic.publish('/navigate', { href: '/view/SubsystemList/?' + q });
          break;
        case 'surveillance':
          Topic.publish('/navigate', { href: '/view/SurveillanceList/?' + q });
          break;
        case 'serology':
          Topic.publish('/navigate', { href: '/view/SerologyList/?' + q });
          break;
        case 'experiments':
          Topic.publish('/navigate', { href: '/view/ExperimentList/?' + q });
          break;
        case 'taxonomy':
          Topic.publish('/navigate', { href: '/view/TaxonList/?' + q });
          break;
        case 'antibiotic':
          Topic.publish('/navigate', { href: '/view/AntibioticList/?' + q });
          break;
        case 'epitope':
          Topic.publish('/navigate', { href: '/view/EpitopeList/?' + q });
          break;
        case 'feature_id':
          // Extract all fig| IDs from the query text
          var figIds = query.match(/fig\|[0-9]+\.[0-9]+\.[^.\s]+\.[0-9]+/g) || [];
          if (figIds.length === 1) {
            // Single feature ID - go to feature page
            Topic.publish('/navigate', { href: '/view/Feature/' + encodeURIComponent(figIds[0]) });
          } else if (figIds.length > 1) {
            // Multiple feature IDs - go to feature list with in() query
            // Escape | as %7C for the query
            var escapedIds = figIds.map(function(id) { return id.replace(/\|/g, '%7C'); });
            var featureQuery = 'in(patric_id,(' + escapedIds.join(',') + '))';
            Topic.publish('/navigate', { href: '/view/FeatureList/?' + featureQuery });
          }
          break;
        case 'genome_id':
          // Extract all genome IDs (number.number pattern) from the query text
          var genomeIds = query.match(/\b[0-9]+\.[0-9]+\b/g) || [];
          // Filter out duplicates
          genomeIds = genomeIds.filter(function(id, index, self) {
            return self.indexOf(id) === index;
          });
          if (genomeIds.length === 1) {
            // Single genome ID - go to genome page
            Topic.publish('/navigate', { href: '/view/Genome/' + genomeIds[0] });
          } else if (genomeIds.length > 1) {
            // Multiple genome IDs - go to genome list with in() query
            var genomeQuery = 'in(genome_id,(' + genomeIds.join(',') + '))';
            Topic.publish('/navigate', { href: '/view/GenomeList/?' + genomeQuery });
          }
          break;
        default:
          Topic.publish('/navigate', { href: '/search/' + (q ? ('?' + q) : '') });
          // console.log('Do Search: ', searchFilter, query);
      }

      // this.searchInput.set("value", '');
    },
    onInputChange: function (val) {

    }
  });
});

