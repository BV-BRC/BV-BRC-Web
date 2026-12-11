define([
  'dojo/_base/declare', 'dojo/_base/lang',
  'dojo/dom-construct', 'dojo/request',
  './TabViewerBase', 'dijit/Dialog',
  '../GenomeOverview', '../AMRPanelGridContainer', '../Phylogeny',
  '../GenomeBrowser', '../CircularViewerContainer', '../SequenceGridContainer',
  '../FeatureGridContainer', '../ProteinGridContainer', '../ProteinStructureGridContainer', '../SpecialtyGeneGridContainer', '../ProteinFeaturesGridContainer', '../ProteinFamiliesContainer',
  '../PathwaysContainer', '../SubSystemsContainer', '../ExperimentsContainer', '../InteractionContainer',
  '../../util/PathJoin', '../../auth/authHeaders',
  '../../util/rqlValue'
], function (
  declare, lang,
  domConstruct, xhr,
  TabViewerBase, Dialog,
  GenomeOverview, AMRPanelGridContainer, Phylogeny,
  GenomeBrowser, CircularViewerContainer, SequenceGridContainer,
  FeatureGridContainer, ProteinGridContainer, ProteinStructureGridContainer, SpecialtyGeneGridContainer, ProteinFeaturesGridContainer, ProteinFamiliesContainer,
  PathwaysContainer, SubSystemsContainer, ExperimentsContainer, InteractionsContainer,
  PathJoin,
  authHeader, rqlValue) {
  return declare([TabViewerBase], {
    baseClass: 'GenomeGroup',
    disabled: false,
    containerType: 'genome_group',
    genome_id: '',
    context: 'bacteria',
    perspectiveLabel: 'Genome View',
    perspectiveIconClass: 'icon-selection-Genome',
    apiServiceUrl: window.App.dataAPI,

    _setGenome_idAttr: function (id) {
      if (!id) {
        return;
      }

      if (this.genome_id == id) {
        // console.log("Genome ID Already Set");
        return;
      }

      this.genome_id = this.state.genome_id = id;
      this.state.genome_ids = [id];

      xhr.get(PathJoin(this.apiServiceUrl, 'genome', id), {
        headers: {
          accept: 'application/json',
          'X-Requested-With': null,
          Authorization: authHeader()
        },
        handleAs: 'json'
      }).then(lang.hitch(this, function (genome) {
        this.set('genome', genome);
      }), lang.hitch(this, function (error) {
        if (error.response.status == 404) {
          new Dialog({
            content: 'Genome <i>' + this.genome_id + '</i> was not found.  This could be because it' +
              ' is currently being indexed in the PATRIC database, it' +
              ' does not exist, or' +
              ' you do not have read privileges.',
            title: 'Genome not found',
            style: 'width: 400px;'
          }).show();
          this.set('genome', null);
        }
      }));

    },

    setActivePanelState: function () {
      var activeQueryState;
      // console.log("Set ActivePanelState: ", JSON.stringify(this.state,null,4));
      if (this.state.genome_id) {
        activeQueryState = lang.mixin({}, this.state, { search: 'eq(genome_id,' + this.state.genome_id + ')' });
      }
      var active = (this.state && this.state.hashParams && this.state.hashParams.view_tab) ? this.state.hashParams.view_tab : 'overview';
      var activeTab = this[active];
      // console.log("Active Panel: ", active);

      switch (active) {
        case 'phylogeny':
        case 'overview':
          if (this.state.genome) {
            activeTab.set('state', lang.mixin({}, this.state));
          }
          break;
        case 'features':
          // check whether genome is a host genome and set default filter condition
          if (this.state.genome) {
            if (!this.state.hashParams.filter) {

              if (this.state.genome.taxon_lineage_ids && this.state.genome.taxon_lineage_ids.indexOf('2759') > -1) {

                activeQueryState = lang.mixin({}, this.state, {
                  search: 'eq(genome_id,' + this.state.genome.genome_id + ')',
                  hashParams: lang.mixin({}, this.state.hashParams, {
                    filter: 'eq(feature_type,%22CDS%22)'
                  })
                });
              }
            }

            activeTab.set('state', activeQueryState);
          }
          break;

        case 'proteins':
          // check whether genome is a host genome and set default filter condition
          if (this.state.genome) {
            if (!this.state.hashParams.filter) {

              if (this.state.genome.taxon_lineage_ids && this.state.genome.taxon_lineage_ids.indexOf('2759') > -1) {

                activeQueryState = lang.mixin({}, this.state, {
                  search: 'eq(genome_id,' + this.state.genome.genome_id + ')',
                  hashParams: lang.mixin({}, this.state.hashParams, {
                    filter: 'and(or(eq(feature_type,CDS),eq(feature_type,mat_peptide)),eq(annotation,PATRIC))'
                  })
                });
              }
            }

            activeTab.set('state', activeQueryState);
          }
          break;

        // case 'experiments':
        //   activeTab.set('state', lang.mixin({}, this.state, { search: 'eq(genome_ids,' + this.genome_id + ')' }));
        //   break;
        case 'proteinFamilies':
          // do not set state, the container is built by setVisible already
          break;
        case 'interactions':
          activeTab.set('state', lang.mixin({}, this.state, {
            search: 'or(eq(genome_id_a,' + rqlValue.encode(this.genome_id) + '),eq(genome_id_b,' + rqlValue.encode(this.genome_id) + '))'
          }));
          break;

        case 'structures':
          activeTab.set('state', lang.mixin({}, this.state, {
            search: 'eq(genome_id,' + this.state.genome.genome_id + ')'
          }));
          break;

        case 'proteinFeatures':
          activeTab.set('state', lang.mixin({}, this.state, {
            search: 'eq(genome_id,' + this.state.genome.genome_id + ')'
          }));
          break;

        default:
          if (activeQueryState) {
            // console.log("Using Default ActiveQueryState: ", activeQueryState);
            activeTab.set('state', activeQueryState);
          } else {
            console.log('Missing Active Query State for: ', active);
          }
          break;
      }

      if (this.genome) {
        var pageTitle = this.genome.genome_name + '::Genome ' + activeTab.title;
        // console.log("Genome setActivePanelState: ", pageTitle);
        if (window.document.title !== pageTitle) {
          window.document.title = pageTitle;
        }
      }
    },

    buildHeaderContent: function (genome) {
      if (!genome) {
        return;
      }

      xhr.get(PathJoin(this.apiServiceUrl, 'taxonomy', genome.taxon_id), {
        headers: {
          accept: 'application/json'
        },
        handleAs: 'json'
      }).then(lang.hitch(this, function (taxon) {
        var taxon_lineage_names = taxon.lineage_names;
        var taxon_lineage_ids = taxon.lineage_ids;
        var taxon_lineage_ranks = taxon.lineage_ranks;

        var visibleRanks = ['superkingdom', 'phylum', 'class', 'order', 'family', 'genus', 'species'];
        var visibleIndexes = taxon_lineage_ranks.filter(function (rank) {
          return visibleRanks.indexOf(rank) > -1;
        }).map(function (rank) {
          return taxon_lineage_ranks.indexOf(rank);
        });

        // Clear queryNode and build breadcrumb safely with DOM construction
        domConstruct.empty(this.queryNode);

        // Add taxonomy links
        visibleIndexes.forEach(function (idx, i) {
          if (i > 0) {
            domConstruct.place(document.createTextNode(' » '), this.queryNode, 'last');
          }
          var link = domConstruct.create('a', {
            'class': 'navigationLink',
            href: '/view/Taxonomy/' + taxon_lineage_ids[idx],
            textContent: taxon_lineage_names[idx]
          }, this.queryNode, 'last');
        }, this);

        // Add separator before current genome
        domConstruct.place(document.createTextNode(' » '), this.queryNode, 'last');

        // Add current genome name (not a link)
        domConstruct.create('span', {
          'class': 'current',
          textContent: genome.genome_name
        }, this.queryNode, 'last');
      }), (err) => {
        // on reject
        this.queryNode.textContent = 'unable to load taxonomy';
        console.error(err.message)
      });
    },

    changeToVirusContext: function () {
      this.overview.set('context', 'virus');

      this.viewer.removeChild(this.phylogeny);
      this.viewer.removeChild(this.amr);
      this.viewer.removeChild(this.circular);
      this.viewer.removeChild(this.specialtyGenes);
      this.viewer.removeChild(this.proteinFamilies);
      this.viewer.removeChild(this.pathways);
      this.viewer.removeChild(this.subsystems);
      // this.viewer.removeChild(this.experiments);
      // this.viewer.removeChild(this.interactions);
    },

    _setGenomeAttr: function (genome) {
      this.state.genome = genome;

      this.buildHeaderContent(genome);
      domConstruct.empty(this.totalCountNode);

      this._set('genome', genome);

      // check host genomes. remove the circular viewer tab if it's a host genome
      if (genome && genome.taxon_lineage_ids) {
        // console.log("this genome: ", genome);
        if (genome.taxon_lineage_ids.length > 1 && genome.taxon_lineage_ids[1] == '2759') {
          this.viewer.removeChild(this.circular);
        }
      }

      if (genome && genome.taxon_lineage_names && genome.taxon_lineage_names.includes('Viruses') && this.context === 'bacteria') {
        this.set('context', 'virus')
        this.changeToVirusContext();
      }

      this.setActivePanelState();
      this.resize();
    },

    onSetState: function (attr, oldState, state) {
      if (!state) {
        return;
      }

      var parts = state.pathname.split('/');
      this.set('genome_id', parts[parts.length - 1]);
      state.genome_id = parts[parts.length - 1];
      state.genome_ids = [state.genome_id];


      // console.log("Genome: ", state.genome, state.genome_id)

      if (state && state.genome_id && !state.genome) {
        // console.log("No state.genome.  state.genome_id: ", state.genome_id);
        if (oldState && oldState.genome_id) {
          // console.log("oldState.genome_id: ", oldState.genome_id)

          if ((state.genome_id == oldState.genome_id)) {
            if (oldState.genome || this.genome) {
              // console.log("oldState Genome: ", oldState.genome || this.genome);
              state.genome = oldState.genome || this.genome;
            } else {
              console.log('oldState missing Genome');
            }
          }
        }
      }

      if (state.hashParams && state.hashParams.view_tab) {

        if (this[state.hashParams.view_tab]) {
          var vt = this[state.hashParams.view_tab];

          if (state.hashParams.view_tab === 'proteinFamilies') {

            this.proteinFamilies.state = lang.mixin({}, state, {
              hashParams: lang.mixin({}, state.hashParams, {
                params: encodeURIComponent(JSON.stringify({ family_type: 'plfam' }))
              })
            });
          }

          vt.set('visible', true);
          this.viewer.selectChild(vt);
        } else {
          // console.log("No view-tab supplied in State Object");
        }
      }

      if (!oldState) {
        //
      } else {
        this.setActivePanelState();
      }

      // console.log("viewer/Genome onSetState() after set genome_id")
    },

    postCreate: function () {
      if (!this.state) {
        this.state = {};
      }

      this.inherited(arguments);

      this.overview = new GenomeOverview({
        title: 'Overview',
        id: this.viewer.id + '_overview',
        // state: this.state
      });

      this.phylogeny = new Phylogeny({
        title: 'Phylogeny',
        id: this.viewer.id + '_phylogeny'
      });

      this.sequences = new SequenceGridContainer({
        title: 'Sequences',
        id: this.viewer.id + '_sequences',
        state: lang.mixin({}, this.state, { search: (this.genome_id ? '?eq(genome_id,' + this.genome_id + ')' : '?ne(genome_id,*)' ) })
      });

      this.amr = new AMRPanelGridContainer({
        title: 'AMR Phenotypes',
        id: this.viewer.id + '_amr'
      });

      this.features = new FeatureGridContainer({
        title: 'Features',
        id: this.viewer.id + '_features'
      });

      this.proteins = new ProteinGridContainer({
        title: 'Proteins',
        id: this.viewer.id + '_proteins',
        disabled: false
      });

      this.structures = new ProteinStructureGridContainer({
        title: 'Protein Structures',
        id: this.viewer.id + '_structures'
      });

      this.browser = new GenomeBrowser({
        title: 'Genome Browser',
        id: this.viewer.id + '_browser',
        state: lang.mixin({}, this.state),
        tooltip: 'The "Browser" tab shows genome sequence and genomic features using linear genome browser'
      });

      this.circular = new CircularViewerContainer({
        title: 'Circular Viewer',
        id: this.viewer.id + '_circular',
        state: lang.mixin({}, this.state)
      });

      this.specialtyGenes = new SpecialtyGeneGridContainer({
        title: 'Specialty Genes',
        id: this.viewer.id + '_specialtyGenes',
        state: lang.mixin({}, this.state, { search: (this.genome_id ? '?eq(genome_id,' + this.genome_id + ')' : '?ne(genome_id,*)' ) })
      });

      this.proteinFeatures = new ProteinFeaturesGridContainer({
        title: 'Domains and Motifs',
        id: this.viewer.id + '_proteinFeatures'
      });

      this.pathways = new PathwaysContainer({
        apiServer: this.apiServiceUrl,
        title: 'Pathways',
        id: this.viewer.id + '_pathways'
      });

      this.subsystems = new SubSystemsContainer({
        title: 'Subsystems',
        id: this.viewer.id + '_subsystems'
      });

      this.proteinFamilies = new ProteinFamiliesContainer({
        title: 'Protein Families',
        id: this.viewer.id + '_proteinFamilies',
        state: this.state
      });

      this.experiments = new ExperimentsContainer({
        title: 'Experiments',
        id: this.viewer.id + '_experiments',
        state: this.state
      });

      this.interactions = new InteractionsContainer({
        title: 'Interactions',
        id: this.viewer.id + '_interactions',
        state: this.state
      });

      this.viewer.addChild(this.overview);
      this.viewer.addChild(this.amr);
      this.viewer.addChild(this.phylogeny);
      this.viewer.addChild(this.browser);
      this.viewer.addChild(this.circular);
      this.viewer.addChild(this.sequences);
      this.viewer.addChild(this.features);
      this.viewer.addChild(this.proteins);
      this.viewer.addChild(this.structures);
      this.viewer.addChild(this.specialtyGenes);
      this.viewer.addChild(this.proteinFeatures);
      this.viewer.addChild(this.proteinFamilies);
      this.viewer.addChild(this.pathways);
      this.viewer.addChild(this.subsystems);
      this.viewer.addChild(this.experiments);
      this.viewer.addChild(this.interactions);
    }
  });
});
