define([
  'dojo/_base/declare', 'dojo/topic', 'dojo/_base/lang', 'dojo/on', 'dojo/dom-class', 'dojo/dom-construct', 'dojo/dom-style',
  'dojo/text!./templates/ViralAssembly.html', 'dojo/store/Memory', 'dijit/popup', 'dijit/TooltipDialog', 'dijit/Dialog',
  './AppBase', '../../WorkspaceManager', 'dojo/request', '../../auth/authHeaders'
], function (
  declare, Topic, lang, on, domClass, domConstruct, domStyle,
  Template, Memory, popup, TooltipDialog, Dialog,
  AppBase, WorkspaceManager, xhr,
  authHeader) {

  return declare([AppBase], {
    baseClass: 'ViralAssembly',
    pageTitle: 'Viral Assembly Service (BETA) | BV-BRC',
    templateString: Template,
    applicationName: 'ViralAssembly',
    requireAuth: true,
    applicationLabel: 'Viral Assembly - BETA',
    applicationDescription: 'The Viral Assembly Service utilizes IRMA (Iterative Refinement Meta-Assembler) to assemble viral genomes. Users must select the virus genome for processing. This service is currently in beta, any feedback or improvement is welcomed.',
    applicationHelp: '',
    tutorialLink: 'tutorial/viral_assembly/assembly.html',
    defaultPath: '',
    // Selected Libraries holds the job's one read library.
    startingRows: 9,
    libCreated: 0,
    _autoReferenceGenomeId: null,
    _autoReferenceCache: null,  // { path, genomeId, name, distance, pvalue, taxon }

    irmaModuleDescriptions: {
      'FLU': 'Standard influenza assembly workflow (default)',
      'FLU_AD': 'Broad influenza workflow supporting all types (A, B, C & D)',
      'FLU-alt': 'Alternative parameters for difficult or atypical datasets',
      'FLU-avian': 'Optimized for avian influenza strains',
      'FLU-avian-residual': 'Captures low-abundance or leftover avian influenza reads',
      'FLU-fast': 'Faster runtime for high-quality datasets',
      'FLU-lowQC': 'Designed for lower-quality or noisy sequencing data',
      'FLU-minion': 'Optimized for ONT long-read sequencing',
      'FLU-pacbio': 'Optimized for PacBio long-read sequencing',
      'FLU-pgm': 'Optimized for Ion Torrent sequencing data',
      'FLU-roche': 'Legacy support for Roche/454 sequencing',
      'FLU-secondary': 'Secondary refinement after initial assembly',
      'FLU-sensitive': 'Increased sensitivity for minor variant detection',
      'FLU-utr': 'Improved recovery of 5′ and 3′ untranslated regions',
      'CoV': 'Coronavirus assembly workflows (SARS-CoV-2 & MERS-CoV)',
      'RSV': 'Respiratory Syncytial Virus assembly (A & B groups)',
      'EBOLA_NON': 'Lloviu Virus and Marburg Virus',
      'EBOLA': 'Zaire, Sudan, Bundibugyo, Reston & Taï Forest Ebolaviruses'
    },

    constructor: function () {
      this.paramToAttachPt = ['strategy', 'output_path', 'output_file', 'module'];
      this.addedLibs = { counter: 0 };
      this.pairToAttachPt = ['read1', 'read2'];
      this.singleToAttachPt = ['single_end_libsWidget'];
      this.libraryStore = new Memory({ data: [], idProperty: '_id' });
    },

    startup: function () {
      if (this._started) {
        return;
      }
      if (this.requireAuth && (window.App.authorizationToken === null || window.App.authorizationToken === undefined)) {
        return;
      }
      this.inherited(arguments);
      const _self = this;
      _self.defaultPath = WorkspaceManager.getDefaultFolder() || _self.activeWorkspacePath;
      if (_self.output_path) {
        _self.output_path.set('value', _self.defaultPath);
      }
      for (let i = 0; i < this.startingRows; i++) {
        this.addEmptyLibRow(0);
      }
      this.numlibs.startup();
      this.pairToAttachPt.concat(this.singleToAttachPt).forEach(lang.hitch(this, function (attachname) {
        this[attachname].searchBox.validator = lang.hitch(this[attachname].searchBox, function (value, constraints) {
          return (new RegExp('^(?:' + this._computeRegexp(constraints) + ')' + (this.required ? '' : '?') + '$')).test(value)
            && (!this._isEmpty(value))
            && (this._isEmpty(value) || this.parse(value, constraints) !== undefined);
        });
      }));
      this.onStrategyChange();
      this.onModuleChange();
      this._started = true;
      this.form_flag = false;
      try {
        this.intakeRerunForm();
      } catch (error) {
        console.error(error);
      }
    },

    getReferenceMode: function () {
      if (this.reference_mode_auto && this.reference_mode_auto.get('checked')) return 'auto';
      if (this.reference_mode_genbank && this.reference_mode_genbank.get('checked')) return 'genbank';
      if (this.reference_mode_fasta && this.reference_mode_fasta.get('checked')) return 'fasta';
      return 'genome';
    },

    onReferenceModeChange: function () {
      const mode = this.getReferenceMode();
      if (this.reference_genome_row) this.reference_genome_row.style.display = (mode === 'genome') ? 'block' : 'none';
      if (this.reference_auto_row) this.reference_auto_row.style.display = (mode === 'auto') ? 'block' : 'none';
      if (this.reference_genbank_row) this.reference_genbank_row.style.display = (mode === 'genbank') ? 'block' : 'none';
      if (this.reference_fasta_row) this.reference_fasta_row.style.display = (mode === 'fasta') ? 'block' : 'none';
      if (mode === 'auto') {
        this.runAutoReferenceSearch();
      } else {
        this._autoReferenceGenomeId = null;
      }
      this.checkParameterRequiredFields();
    },

    onSuggestNameChange: function () {
      this.checkParameterRequiredFields();
    },

    onReferenceFieldChange: function () {
      this.checkParameterRequiredFields();
    },

    validateGenbankAccession: function (accession) {
      if (!accession) return false;
      const value = String(accession).trim().toUpperCase();
      if (!value) return false;
      const accessionPattern = /^[A-Z]{1,4}_?[A-Z]{0,4}\d+(?:\.\d+)?$/;
      return value.split(';').every(function (item) {
        const token = item.trim();
        return token && accessionPattern.test(token);
      });
    },

    validateReferenceFastaPath: function (pathValue) {
      if (!pathValue) return false;
      return /\.(fa|fna|fasta)$/i.test(String(pathValue).trim());
    },

    // Called when the selected library is added or removed.
    onLibraryChange: function () {
      this._autoReferenceCache = null;
      if (this.getReferenceMode() === 'auto') {
        this.runAutoReferenceSearch();
      }
      this.checkParameterRequiredFields();
    },

    getSimilarReferenceInputPath: function () {
      const lib = this.libraryStore.data[0];
      if (!lib) return null;
      return lib.read1 || lib.read || null;
    },

    runAutoReferenceSearch: function () {
      this._autoReferenceGenomeId = null;
      if (this.autoRefResult) this.autoRefResult.style.display = 'none';

      const path = this.getSimilarReferenceInputPath();
      if (!path) {
        if (this.autoRefStatus) this.autoRefStatus.innerHTML = 'Add a read library to Selected Libraries to auto-detect the reference genome.';
        this.checkParameterRequiredFields();
        return;
      }

      if (this._autoReferenceCache && this._autoReferenceCache.path === path) {
        this.renderAutoReferenceResult(this._autoReferenceCache);
        return;
      }

      if (this.autoRefStatus) this.autoRefStatus.innerHTML = 'Searching BV-BRC for a matching reference genome...';

      const rpc = {
        method: 'Minhash.compute_genome_distance_for_fasta2',
        params: [path, 1, 1, 1, 0, 0, 0, 1],
        version: '1.1',
        id: String(Math.random()).slice(2)
      };

      xhr.post(window.App.genomedistanceServiceURL, {
        headers: { Authorization: authHeader(), Accept: 'application/json' },
        handleAs: 'json',
        data: JSON.stringify(rpc)
      }).then(lang.hitch(this, function (res) {
        if (res && res.error) {
          if (this.autoRefStatus) this.autoRefStatus.innerHTML = 'Search error: ' + (res.error.message || JSON.stringify(res.error));
          this.checkParameterRequiredFields();
          return;
        }
        const hits = (res && res.result && res.result[0]) || [];
        if (!hits.length) {
          if (this.autoRefStatus) this.autoRefStatus.innerHTML = 'No matching reference genome found.';
          this.checkParameterRequiredFields();
          return;
        }
        this.displayAutoReferenceHit(hits[0]);
      }), lang.hitch(this, function () {
        if (this.autoRefStatus) this.autoRefStatus.innerHTML = 'Search failed. Please try again.';
        this.checkParameterRequiredFields();
      }));
    },

    displayAutoReferenceHit: function (hit) {
      const path = this.getSimilarReferenceInputPath();
      const genomeId = hit[0];
      const distance = parseFloat(hit[1]);
      const pvalue = parseFloat(hit[2]);

      xhr.post(window.App.dataAPI + 'genome/', {
        headers: {
          Authorization: authHeader(),
          Accept: 'application/json',
          'Content-Type': 'application/solrquery+x-www-form-urlencoded',
          'X-Requested-With': null
        },
        handleAs: 'json',
        data: { rows: 1, q: 'genome_id:(' + genomeId + ')' }
      }).then(lang.hitch(this, function (res) {
        const meta = (res && res[0]) || {};
        const result = {
          path: path,
          genomeId: genomeId,
          name: meta.genome_name || genomeId,
          distance: distance,
          pvalue: pvalue,
          taxon: meta.taxon_lineage_names ? meta.taxon_lineage_names.join(' > ') : ''
        };
        this._autoReferenceCache = result;
        this.renderAutoReferenceResult(result);
      }), lang.hitch(this, function () {
        const result = {
          path: path,
          genomeId: genomeId,
          name: genomeId,
          distance: distance,
          pvalue: pvalue,
          taxon: ''
        };
        this._autoReferenceCache = result;
        this.renderAutoReferenceResult(result);
      }));
    },

    renderAutoReferenceResult: function (result) {
      this._autoReferenceGenomeId = result.genomeId;
      if (this.autoRefStatus) this.autoRefStatus.innerHTML = 'Best match found:';
      if (this.autoRefResultName) this.autoRefResultName.innerHTML = result.name;
      if (this.autoRefResultDetails) {
        this.autoRefResultDetails.innerHTML =
          'Genome ID: ' + result.genomeId +
          ' &nbsp;|&nbsp; Distance: ' + result.distance.toFixed(4) +
          ' &nbsp;|&nbsp; P-value: ' + result.pvalue.toFixed(4) +
          (result.taxon ? '<br>' + result.taxon : '');
      }
      if (this.autoRefResult) this.autoRefResult.style.display = 'block';
      this.checkParameterRequiredFields();
    },

    openJobsList: function () {
      Topic.publish('/navigate', { href: '/job/' });
    },

    getValues: function () {
      let values = this.inherited(arguments);

      let assemblyValues = {
        strategy: values.strategy,
        output_path: values.output_path,
        output_file: values.output_file
      };

      if (values.strategy === 'irma') {
        assemblyValues.module = values.module.startsWith('EBOLA') ? 'EBOLA' : values.module;
      } else if (values.strategy === 'reference-guided') {
        const mode = this.getReferenceMode();
        assemblyValues.strategy = 'reference_guided';
        assemblyValues.reference_type = mode;
        if (mode === 'genome') {
          assemblyValues.reference_genome_id = values.reference_genome_id;
        } else if (mode === 'auto') {
          assemblyValues.reference_genome_id = this._autoReferenceGenomeId;
        } else if (mode === 'genbank') {
          assemblyValues.reference_genbank_accession = values.reference_genbank_accession;
        } else if (mode === 'fasta') {
          assemblyValues.reference_fasta_file = values.reference_fasta_file;
        }
      }

      // The job takes one library, as a single object (not a list).
      const lib = this.libraryStore.data[0];
      if (!lib) {
        return false;
      }
      if (lib._type === 'paired') {
        assemblyValues.paired_end_lib = { read1: lib.read1, read2: lib.read2 };
      } else if (lib._type === 'single') {
        assemblyValues.single_end_lib = { read: lib.read };
      } else {
        assemblyValues.sra_id = lib.srr_accession;
      }

      return assemblyValues;
    },

    onReset: function () {
      domClass.remove(this.domNode, 'Working');
      domClass.remove(this.domNode, 'Error');
      domClass.remove(this.domNode, 'Submitted');
      this.libraryStore.data.map(function (lrec) { return lrec._id; }).forEach(lang.hitch(this, function (id) {
        this.destroyLibRow(id, '_id');
      }));
    },

    // ---- Selected Libraries (one library per job) ----

    // Only one library: refuse a send when one is already selected, or when
    // more than one kind of read input is filled in.
    onAddReads: function () {
      const value = function (w) {
        return w ? (w.searchBox || w).get('value') : '';
      };
      const message = this.submit_selected_libs_validation_message;
      if (this.libraryStore.data.length) {
        message.innerHTML = ' <br> Viral Assembly takes one library.<br>Hint: Remove the selected library with the \'x\' to add a different one.';
        return;
      }
      const filled = [
        value(this.read1) || value(this.read2),
        value(this.single_end_libsWidget),
        value(this.srr_accession)
      ].filter(Boolean).length;
      if (filled > 1) {
        message.innerHTML = ' <br> Viral Assembly takes one library.<br>Hint: Fill in only one of Paired Read Library, Single Read Library or SRA Run Accession.';
        return;
      }
      this.inherited(arguments);
    },

    addEmptyLibRow: function (index) {
      const tr = this.libsTable.insertRow(index);
      for (let i = 0; i < 3; i++) {
        domConstruct.create('td', { innerHTML: "<div class='emptyrow'></div>" }, tr);
      }
    },

    ingestAttachPoints: function (input_pts, target, req) {
      req = typeof req !== 'undefined' ? req : true;
      let success = 1;
      let duplicate = false;
      if (target._type) {
        target._id = this.makeLibraryID(target._type);
        duplicate = target._id in this.libraryStore.index;
      }
      input_pts.forEach(function (attachname) {
        const isSelector = attachname === 'read1' || attachname === 'read2' || attachname === 'single_end_libsWidget';
        const cur_value = isSelector ? this[attachname].searchBox.value : this[attachname].value;
        const alias = attachname === 'single_end_libsWidget' ? 'read' : attachname;
        target[alias] = typeof cur_value === 'string' ? cur_value.trim() : cur_value;
        if (req && (duplicate || !target[alias])) {
          if (isSelector) {
            this[attachname].searchBox.validate();
            this[attachname].searchBox._set('state', 'Error');
          }
          success = 0;
        } else {
          this[attachname]._set('state', '');
        }
        target[alias] = target[alias] || undefined;
      }, this);
      return success;
    },

    shortName: function (fn, maxName) {
      if (fn.length > maxName) {
        return fn.substr(0, (maxName / 2) - 2) + '...' + fn.substr((fn.length - (maxName / 2)) + 2);
      }
      return fn;
    },

    makeLibraryName: function (mode) {
      switch (mode) {
        case 'paired':
          return 'P(' + this.shortName(this.read1.searchBox.get('displayedValue'), 14) + ', '
            + this.shortName(this.read2.searchBox.get('displayedValue'), 14) + ')';
        case 'single':
          return 'S(' + this.shortName(this.single_end_libsWidget.searchBox.get('displayedValue'), 24) + ')';
        case 'srr_accession':
          return '' + this.srr_accession.get('value');
        default:
          return '';
      }
    },

    makeLibraryID: function (mode) {
      switch (mode) {
        case 'paired':
          return this.read1.searchBox.get('value') + this.read2.searchBox.get('value');
        case 'single':
          return this.single_end_libsWidget.searchBox.get('value');
        case 'srr_accession':
          return this.srr_accession.get('value');
        default:
          return false;
      }
    },

    increaseRows: function (targetTable, counter, counterWidget) {
      counter.counter += 1;
      if (typeof counterWidget !== 'undefined') {
        counterWidget.set('value', Number(counter.counter));
      }
    },

    decreaseRows: function (targetTable, counter, counterWidget) {
      counter.counter -= 1;
      if (typeof counterWidget !== 'undefined') {
        counterWidget.set('value', Number(counter.counter));
      }
    },

    onAddPair: function () {
      if (this.read1.searchBox.get('value') === this.read2.searchBox.get('value')) {
        new Dialog({ title: 'Notice', content: 'Read file 1 and Read file 2 cannot be the same.' }).show();
        return;
      }
      const lrec = { _type: 'paired' };
      if (this.ingestAttachPoints(this.pairToAttachPt, lrec)) {
        this.addLibraryRow(lrec, {
          read1: { label: 'Read1', value: 1 },
          read2: { label: 'Read2', value: 1 }
        }, 'pairdata');
      }
    },

    onAddSingle: function () {
      const lrec = { _type: 'single' };
      if (this.ingestAttachPoints(this.singleToAttachPt, lrec)) {
        this.addLibraryRow(lrec, { read: { label: 'Read File', value: 1 } }, 'singledata');
      }
    },

    destroyLibRow: function (query_id, id_type) {
      const query_obj = {};
      query_obj[id_type] = query_id;
      this.libraryStore.query(query_obj).forEach(function (obj) {
        domConstruct.destroy(obj._row);
        this.decreaseRows(this.libsTable, this.addedLibs, this.numlibs);
        if (this.addedLibs.counter < this.startingRows) {
          this.addEmptyLibRow(-1);
        }
        obj._handle.remove();
        this.libraryStore.remove(obj._id);
      }, this);
      this.onLibraryChange();
    },

    addLibraryRow: function (lrec, infoLabels, mode) {
      // An SRA experiment can expand to several runs; keep only the first.
      if (this.libraryStore.data.length) {
        throw new Error('Viral Assembly takes one library.');
      }
      const tr = this.libsTable.insertRow(0);
      lrec._row = tr;
      const td = domConstruct.create('td', { 'class': 'textcol ' + mode, libID: this.libCreated, innerHTML: '' }, tr);
      const advInfo = [];
      const names = { pairdata: ['paired', 'Paired Library'], singledata: ['single', 'Single Library'], srrdata: ['srr_accession', 'SRA run accession'] };
      td.innerHTML = "<div class='libraryrow'>" + this.makeLibraryName(names[mode][0]) + '</div>';
      advInfo.push(names[mode][1]);
      Object.keys(infoLabels).forEach(function (key) {
        if (lrec[key] && lrec[key] !== 'false') {
          advInfo.push(infoLabels[key].value ? infoLabels[key].label + ':' + lrec[key] : infoLabels[key].label);
        }
      });
      const tdinfo = domConstruct.create('td', { innerHTML: "<i class='fa icon-info fa-1' />" }, tr);
      const ihandle = new TooltipDialog({
        content: advInfo.join('</br>'),
        onMouseLeave: function () {
          popup.close(ihandle);
        }
      });
      on(tdinfo, 'mouseover', function () {
        popup.open({ popup: ihandle, around: tdinfo });
      });
      on(tdinfo, 'mouseout', function () {
        popup.close(ihandle);
      });
      const td2 = domConstruct.create('td', { innerHTML: "<i class='fa icon-x fa-1x' />" }, tr);
      if (this.addedLibs.counter < this.startingRows) {
        this.libsTable.deleteRow(-1);
      }
      lrec._handle = on(td2, 'click', lang.hitch(this, function () {
        this.destroyLibRow(lrec._id, '_id');
      }));
      this.libraryStore.put(lrec);
      this.increaseRows(this.libsTable, this.addedLibs, this.numlibs);
      this.onLibraryChange();
    },

    checkParameterRequiredFields: function () {
      const hasOutputPath = this.output_path.get('value');
      const hasOutputName = this.output_file.get('displayedValue');
      const strategy = this.strategy && this.strategy.get('value');

      // Exactly one library in Selected Libraries
      const hasReads = this.libraryStore.data.length === 1;

      let hasReference = true;

      if (strategy === 'reference-guided') {
        if (this.reference_section) {
          this.reference_section.style.display = 'block';
        }
        if (this.irma_module_row) {
          this.irma_module_row.style.display = 'none';
        }
        const mode = this.getReferenceMode();
        if (mode === 'genome') {
          hasReference = !!(this.reference_genome_nameWidget && this.reference_genome_nameWidget.get('value'));
        } else if (mode === 'auto') {
          hasReference = !!this._autoReferenceGenomeId;
        } else if (mode === 'genbank') {
          const accession = this.reference_genbank_accession && this.reference_genbank_accession.get('value');
          hasReference = this.validateGenbankAccession(accession);
          if (this.reference_genbank_accession) {
            this.reference_genbank_accession.set('state', hasReference || !accession ? '' : 'Error');
          }
        } else if (mode === 'fasta') {
          const fastaPath = this.reference_fasta_file && this.reference_fasta_file.get('value');
          hasReference = this.validateReferenceFastaPath(fastaPath);
        }
      } else {
        if (this.reference_section) {
          this.reference_section.style.display = 'none';
        }
        if (this.irma_module_row) {
          this.irma_module_row.style.display = 'block';
        }
      }

      if (hasOutputPath && hasOutputName && hasReads && hasReference) {
        this.validate();
      } else {
        if (this.submitButton) {
          this.submitButton.set('disabled', true);
        }
      }
    },

    onOutputPathChange: function (val) {
      this.inherited(arguments);
      this.checkParameterRequiredFields();
    },

    checkOutputName: function (val) {
      this.inherited(arguments);
      this.checkParameterRequiredFields();
    },

    onStrategyChange: function () {
      if (this.strategy.get('value') === 'reference-guided') {
        this.onReferenceModeChange();
      }
      this.checkParameterRequiredFields();
    },

    onModuleChange: function () {
      if (!this.module_description) return;
      const val = this.module && this.module.get('value');
      const desc = (val && this.irmaModuleDescriptions[val]) || '';
      this.module_description.innerHTML = desc;
    },

    setStrategy: function (strategy) {
      this.strategy.set('value', strategy);
    },

    intakeRerunForm: function () {
      // assuming only one key
      const service_fields = window.location.search.replace('?', '');
      const rerun_fields = service_fields.split('=');
      let rerun_key;
      if (rerun_fields.length > 1) {
        rerun_key = rerun_fields[1];
        const sessionStorage = window.sessionStorage;
        if (sessionStorage.hasOwnProperty(rerun_key)) {
          try {
            const jobData = JSON.parse(sessionStorage.getItem(rerun_key));

            if (jobData['strategy']) {
              const strategyValue = jobData['strategy'] === 'reference_guided' ? 'reference-guided' : jobData['strategy'];
              this.strategy.set('value', strategyValue);
            }
            if (jobData['module']) {
              this.module.set('value', jobData['module']);
            }
            if (jobData['output_path']) {
              this.output_path.set('value', jobData['output_path']);
            }
            if (jobData['reference_type'] === 'auto' && this.reference_mode_auto) {
              this.reference_mode_auto.set('checked', true);
            } else if (jobData['reference_type'] === 'genome' && this.reference_mode_genome) {
              this.reference_mode_genome.set('checked', true);
            } else if (jobData['reference_type'] === 'genbank' && this.reference_mode_genbank) {
              this.reference_mode_genbank.set('checked', true);
            } else if (jobData['reference_type'] === 'fasta' && this.reference_mode_fasta) {
              this.reference_mode_fasta.set('checked', true);
            }
            if (jobData['reference_genome_id'] && this.reference_genome_nameWidget) {
              this.reference_genome_nameWidget.set('value', jobData['reference_genome_id']);
            }
            if (jobData['reference_genbank_accession'] && this.reference_genbank_accession) {
              this.reference_genbank_accession.set('value', jobData['reference_genbank_accession']);
            }
            if (jobData['reference_fasta_file'] && this.reference_fasta_file) {
              this.reference_fasta_file.set('value', jobData['reference_fasta_file']);
            }
            // Put the job's one library back in Selected Libraries.
            const srrId = jobData['srr_id'] || jobData['sra_id'];
            this.loadLibrary({
              paired_end_libs: !srrId && jobData['paired_end_lib'] ? [jobData['paired_end_lib']] : [],
              single_end_libs: !srrId && !jobData['paired_end_lib'] && jobData['single_end_lib'] ? [jobData['single_end_lib']] : [],
              sra_libs: srrId ? [{ srr_accession: srrId }] : []
            });
            this.onLibraryChange();
            this.form_flag = true;
          } catch (error) {
            console.log('Error during intakeRerunForm: ', error);
          } finally {
            sessionStorage.removeItem(rerun_key);
          }
        }
      }
    }
  });
});
