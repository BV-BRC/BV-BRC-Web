define([
  'dojo/_base/declare', 'dijit/_WidgetBase', 'dojo/on',
  'dojo/dom-class', 'dijit/_TemplatedMixin', 'dijit/_WidgetsInTemplateMixin',
  'dojo/text!./templates/AppLogin.html', 'dijit/form/Form', 'p3/widget/WorkspaceObjectSelector', 'dojo/topic', 'dojo/_base/lang',
  '../../util/PathJoin', 'dojox/xml/parser',
  'dijit/Dialog', 'dojo/request', 'dojo/dom-construct', 'dojo/query', 'dijit/TooltipDialog', 'dijit/popup', 'dijit/registry', 'dojo/dom',
  '../../JobManager', '../../util/loading', 'dojo/when'
], function (
  declare, WidgetBase, on,
  domClass, Templated, WidgetsInTemplate,
  LoginTemplate, FormMixin, WorkspaceObjectSelector, Topic, lang,
  PathJoin, xmlParser,
  Dialog, xhr, domConstruct, query, TooltipDialog, popup, registry, dom,
  JobManager, Loading, when
) {
  return declare([WidgetBase, FormMixin, Templated, WidgetsInTemplate], {
    baseClass: 'App Sleep',
    templateString: '',
    docsServiceURL: window.App.docsServiceURL,
    path: '',
    applicationName: 'Date',
    requireAuth: false,
    applicationLabel: '',
    applicationDescription: '',
    showCancel: false,
    activeWorkspace: '',
    activeWorkspacePath: '',
    lookaheadJob: false,
    lookaheadCallback: null,
    lookaheadError: null,
    lookaheadGif: null,
    maxFastaText: 64000,
    ignoreMaxFastaTextLimit: false,
    help_doc: null,
    activeUploads: [],
    // srrValidationUrl: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?retmax=1&db=sra&field=accn&term={0}&retmode=json',
    srrValidationUrl: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?retmax=10&db=sra&id={0}', // the data we need is in xml string no matter what.

    // common JSON parameters for each of the services: not all are used in each service, but these are the most common
    single_end_libs: [],
    paired_end_libs: [],
    sra_libs: [], // srr_libs in some services
    contigs: '', // as far as I can tell none of the services have a list of contigs files: TODO (recheck)
    target_genome_id: '', // referred to as taxon_id or target_genome. The reference genome for most services.
    // Is a list in GenomeAlignment.js
    taxon_name: '', // name associated with the target_genome_id
    genome_group: '', // TODO: not sure if this is necessary: user can specify either the name to assign the group or the name of the group to be used in the service
    strategy: '', // controls the 'program', 'workflow', or 'algorithm' a service will use. Sometimes referred to as 'recipe'
    output_name: '', // name of the output file/folder. Some services do not have this field
    output_folder: '', // location where the output_name will be placed in the user's workspace. Some services do not have this field

    postMixInProperties: function () {
      // use AppLogin.html when requireAuth & user is not logged in
      if (this.requireAuth && (window.App.authorizationToken === null || window.App.authorizationToken === undefined)) {

        // also, if this is a bv-brc specific app, the docs are
        // on the same site, so don't preapend docsServiceURL, and use newer urls
        if (this.isBVBRC) {
          this.templateString = LoginTemplate
            .replace(/\$\{docsServiceURL\}\$\{applicationHelp\}/g, '${bvbrcHelpURL}')
            .replace(/\${docsServiceURL\}\${tutorialLink\}/g, '${bvbrcTutorialURL}');
          return;
        }

        this.templateString = LoginTemplate;
        return;
      }

      this.activeWorkspace = this.activeWorkspace || window.App.activeWorkspace;
      // Guard: Don't use activeWorkspacePath if it contains 'undefined'
      var appPath = window.App.activeWorkspacePath;
      if (appPath && appPath.indexOf && appPath.indexOf('undefined') !== -1) {
        appPath = '';
      }
      this.activeWorkspacePath = this.activeWorkspacePath || appPath;
      this.inherited(arguments);
    },

    _setValueAttr: function (val) {
      // Guard: Don't use paths containing 'undefined'
      var fallback = window.App.activeWorkspacePath;
      if (fallback && fallback.indexOf && fallback.indexOf('undefined') !== -1) {
        fallback = '';
      }
      if (val && val.indexOf && val.indexOf('undefined') !== -1) {
        val = '';
      }
      this.value = val || fallback;
    },

    // Most forms' baseClass is 'App <Name>'. On every resize, dijit's
    // _ContentPaneResizeMixin toggles the class baseClass + 'SingleChild' on
    // the form, which with a two-word baseClass is 'App <Name>SingleChild',
    // so turning it off also strips 'App', and every '.App ...' style (field
    // widths, Selected Libraries, Selected Genomes) drops away until reload.
    // Put 'App' back whenever the template gave the form one.
    // Every service form gets the serviceForm class, which the shared
    // "modern look" styles key on. Search pages use the same box classes
    // but don't extend AppBase, so they keep their own look.
    buildRendering: function () {
      this.inherited(arguments);
      if (this.containerNode) {
        domClass.add(this.containerNode, 'serviceForm');
      }
    },

    // Submit is the primary action (solid blue); Reset and Cancel are
    // secondary (white, blue outline), as on the influenza search page.
    // Called from startup (Docking's postCreate skips the base one).
    tagSubmitButtons: function () {
      // ID Mapper isn't a job: its Map button is the primary action.
      ['submitButton', 'mapButton'].forEach(function (name) {
        if (this[name] && this[name].domNode) {
          domClass.add(this[name].domNode, 'primaryButton');
        }
      }, this);
      ['resetButton', 'cancelButton'].forEach(function (name) {
        if (this[name] && this[name].domNode) {
          domClass.add(this[name].domNode, 'secondaryButton');
        }
      }, this);
    },

    _checkIfSingleChild: function () {
      this.inherited(arguments);
      if (this.containerNode && /(^|\s)App(\s|$)/.test(this.baseClass || '')) {
        domClass.add(this.containerNode, 'App');
      }
    },

    // Help buttons whose text lives here in the web repo rather than on the
    // service's docs page: give the button a data-help attribute (and not
    // the infobutton class, which gethelp() fills from the docs). Shown on
    // hover, styled like the docs tooltips.
    setupHelpText: function () {
      query('[data-help]', this.domNode).forEach(function (item) {
        var tip = new TooltipDialog({
          content: item.getAttribute('data-help'),
          'class': 'helpTooltip',
          style: 'max-width: 350px;',
          onMouseLeave: function () {
            popup.close(tip);
          }
        });
        on(item, 'mouseover', function () {
          popup.open({ popup: tip, around: item });
        });
        on(item, 'mouseout', function () {
          popup.close(tip);
        });
      });
    },

    gethelp: function () {
      // Until the docs page arrives an ⓘ has no click handler, so a click
      // would still reach a header that opens and closes its section.
      query('.infobutton', this.domNode).forEach(function (item) {
        on(item, 'click', function (evt) {
          evt.stopPropagation();
        });
      });

      if (this.applicationHelp) {
        var helprequest = xhr.get(PathJoin(this.docsServiceURL, this.applicationHelp), {
          handleAs: 'text'
        });
        helprequest.then(function (data) {
          data = data.replace('<img src="../../_static/patric_logo.png" class="logo" />', '');
          this.help_doc = domConstruct.toDom(data);
          var ibuttons = query('.infobutton');
          ibuttons.forEach(function (item) {
            // var help_text= help_doc.getElementById(item.attributes.name.value) || "Help text missing";
            // basic flat child workaround for getting help in safari. will break if nested.
            var help_text = null;
            for (var i = 0; i < this.help_doc.childNodes.length; i++) {
              if (this.help_doc.childNodes[i].id == item.attributes.name.value) {
                help_text = this.help_doc.childNodes[i];
              }
            }
            help_text = help_text || dom.byId(item.attributes.name.value, this.help_doc) || domConstruct.toDom('<div>Help text missing</div>');
            help_text.style.overflowY = 'auto';
            help_text.style.maxHeight = '400px';
            if (domClass.contains(item, 'dialoginfo')) {
              // The help window's size, scrolling and corners are in
              // assembly.css (.helpModal); it opens just under the site
              // header instead of in the middle of the window.
              help_text.style.overflowY = '';
              help_text.style.maxHeight = '';
              item.info_dialog = new Dialog({
                content: help_text,
                'class': 'helpModal',
                draggable: true
              });
              item.info_dialog._position = function () {
                if (this._relativePosition) {
                  // Dragged: dijit keeps it where the user put it.
                  return Dialog.prototype._position.apply(this, arguments);
                }
                var header = document.getElementById('bv-brc-header');
                var top = header ? Math.max(0, Math.round(header.getBoundingClientRect().bottom)) : 0;
                this.domNode.style.left = Math.max(8, Math.floor((window.innerWidth - this.domNode.offsetWidth) / 2)) + 'px';
                this.domNode.style.top = (window.pageYOffset + top + 12) + 'px';
              };
              on(item, 'click', function (evt) {
                // Some ⓘ sit inside a header that opens and closes its
                // section (Sequence Submission); don't toggle it too.
                evt.stopPropagation();
                // Ask the dialog, not a flag of our own: closing it with its
                // x left the flag set, so the next click did nothing.
                if (item.info_dialog.get('open')) {
                  item.info_dialog.hide();
                }
                else {
                  item.info_dialog.show();
                }
              });
            }
            else if (domClass.contains(item, 'tooltipinfo')) {
              item.info_dialog = new TooltipDialog({
                content: help_text,
                'class': 'helpTooltip',
                style: 'overflow-y: auto; max-width: 350px; max-height: 400px',
                onMouseLeave: function () {
                  popup.close(item.info_dialog);
                }
              });
              on(item, 'mouseover', function () {
                popup.open({
                  popup: item.info_dialog,
                  around: item
                });
              });
              on(item, 'mouseout', function () {
                popup.close(item.info_dialog);
              });
            }
          });
        });
      }

    },

    onOutputPathChange: function (val) {
      registry.byClass('p3.widget.WorkspaceFilenameValidationTextBox').forEach(function (obj) {
        obj.set('path', val);
      });
    },

    startup: function () {
      if (this._started) {
        return;
      }
      if (this.requireAuth && (window.App.authorizationToken === null || window.App.authorizationToken === undefined)) {
        return;
      }

      this.inherited(arguments);
      var state = this.get('state');
      if ((state == 'Incomplete') || (state == 'Error')) {
        this.submitButton.set('disabled', true);
      }

      this.watch('state', function (prop, val, val2) {
        if (val2 == 'Incomplete' || val2 == 'Error') {
          this.submitButton.set('disabled', true);
        } else {
          this.submitButton.set('disabled', false);
        }
      });

      if (!this.showCancel && this.cancelButton) {
        domClass.add(this.cancelButton.domNode, 'dijitHidden');
      }

      if (this.pageTitle) {
        window.document.title = this.pageTitle;
      }

      this.gethelp();
      if (this.libsTable) {
        this.setupReadInputLock();
      }
      this.tagSubmitButtons();
      this.setupHelpText();
      Topic.subscribe('/upload', lang.hitch(this, 'onUploadMessage'));
      Topic.subscribe('/UploaderDialog', lang.hitch(this, function (msg) {
        if (msg && msg.type == 'UploaderClose') {
          this.validate();
        }
      }));
      if (this.submitButton) {
        var uploadTolltip = new TooltipDialog({
          content: 'Upload in progress, please wait.',
          onMouseLeave: function () {
            popup.close(uploadTolltip);
          }
        });
        var a = this.submitButton.domNode;
        on(a, 'mouseover', lang.hitch(this, function () {
          if (this.activeUploads && this.activeUploads.length != 0) {
            popup.open({
              popup: uploadTolltip,
              around: a,
              orient: ['above-centered', 'below-centered']
            });
          }
        }));
        on(a, 'mouseout', function () {
          popup.close(uploadTolltip);
        });
      }

      // Explicitly validate after all child widgets have started
      // This ensures required fields (like output folder) are properly checked
      // even when they start empty
      this.validate();

      this._started = true;
    },

    setJobHook: function (callback, error_callback) {
      this.lookaheadJob = true;
      this.lookaheadCallback = callback;
      if (error_callback) {
        this.lookaheadError = error_callback;
      }
    },

    onReset: function (evt) {
      domClass.remove(this.domNode, 'Working');
      domClass.remove(this.domNode, 'Error');
      domClass.remove(this.domNode, 'Submitted');
      domClass.remove(this.domNode, 'liveJob');
    },

    onUploadMessage: function (msg) {
      var path = msg.workspacePath;
      if (msg.workspacePath.substr(-1) != '/') {
        path += '/';
      }
      path += msg.filename;
      if (msg && msg.type == 'UploadStart' && this.activeUploads.indexOf(msg.workspacePath + msg.filename) == -1) {
        // add file this.activeUploads
        this.activeUploads.push(path);
        this.validate();
        return;
      }

      if (msg && msg.type == 'UploadProgress') {
        this.validate();
        return;
      }

      if (msg && msg.type == 'UploadComplete') {
        // remove file from this.activeUploads
        var i = this.activeUploads.indexOf(path);
        if (i != -1) {
          this.activeUploads.splice(i, 1);
        }
        this.validate();

      }
    },

    // Forms call validate() on every change (each keystroke, with
    // intermediateChanges) to keep Submit up to date. dijit's Form.validate
    // also marks every field as visited, so empty required fields the user
    // hasn't reached turn red, and it scrolls to and focuses the first
    // invalid one: typing an Output Name jumped the page back to Selected
    // Libraries, and clearing Output Name after a submit showed it as an
    // error. This checks each field the same way but leaves that alone:
    // a field turns red once the user has left it invalid, as usual.
    validate: function () {
      var valid = this._getDescendantFormWidgets().map(function (widget) {
        return widget.disabled || !widget.validate || widget.validate();
      }).every(function (ok) {
        return ok;
      });
      if (valid && this.activeUploads.length == 0) {
        if (this.submitButton) { this.submitButton.set('disabled', false); }
        return valid;
      }

      if (this.submitButton) { this.submitButton.set('disabled', true); }
      return false;

    },

    doSubmit: function (values, start_params) {
      // tack on container build ID if specified in debugging panel
      if (window.App.containerBuildID) {
        values.container_id = window.App.containerBuildID;
      }
      if (this.lookaheadJob) {
        // var jobPath = `${this.output_path.value || ''}/${this.output_file.value || ''}`;
        // A live job (BLAST's View Results) stays on the page until the
        // results open. The messages say so; the submitted message's tick
        // becomes the same CSS spinner as the working message (liveJob in
        // assembly.css). This used to add an animated GIF to each message,
        // so the working message showed two spinners.
        if (this.submittedMessage && this.lookaheadGif == null) {
          var liveMsg = 'Live job: stay on this page and the results will open when they are ready.';
          this.lookaheadGif = domConstruct.create('div', { 'class': 'liveJobNote', innerHTML: liveMsg }, this.submittedMessage);
          this.lookaheadGif2 = domConstruct.create('div', { 'class': 'liveJobNote', innerHTML: liveMsg }, this.workingMessage);
        }
        domClass.add(this.domNode, 'liveJob');
      }

      if (window.App.noJobSubmission) {
        var dlg = new Dialog({
          title: 'Job Submission Params: ',
          content: '<pre>' + JSON.stringify(values, null, 4) + '</pre>'
        });
        dlg.startup();
        dlg.show();
        return;
      }
      return window.App.api.service('AppService.start_app2', [this.applicationName, values, start_params]).then(lang.hitch(this, function (results) {
        // Immediately refresh job status and list so the new job appears in the UI
        JobManager.refreshJobs();

        if (this.lookaheadJob) {
          var jobPath = `${this.output_path.value || ''}/${this.output_file.value || ''}`;
          var jobLabel = `${this.output_file.value || this.applicationName}`;
          var jobInfo = { 'jobID': results[0].id, 'jobLabel': jobLabel, 'jobPath': jobPath }
          JobManager.setJobHook(jobInfo, this.lookaheadCallback, this.lookaheadError);
        }
        return results;
      }), lang.hitch(this, function (error) {
        // if there is an error submitting the job and there is a lookahead error function, call it.
        // will also be called if JobManager gets back a failed.
        if (this.lookaheadJob && this.lookaheadError) {
          this.lookaheadError('Job submission not accepted. Please try again or report this error.');
        }
        throw (error);
      }));
    },

    onSubmit: function (evt) {
      var _self = this;

      evt.preventDefault();
      evt.stopPropagation();
      if (this.validate()) {
        var values = this.getValues();

        domClass.add(this.domNode, 'Working');
        domClass.remove(this.domNode, 'Error');
        domClass.remove(this.domNode, 'Submitted');


        this.submitButton.set('disabled', true);
        var start_params = {
          'base_url': window.App.appBaseURL
        }
        _self.doSubmit(values, start_params).then(function (results) {
          console.log('Job Submission Results: ', results);

          domClass.remove(_self.domNode, 'Working');
          domClass.add(_self.domNode, 'Submitted');
          _self.submitButton.set('disabled', false);
          registry.byClass('p3.widget.WorkspaceFilenameValidationTextBox').forEach(function (obj) {
            obj.reset();
          });
        }, function (err) {
          console.log('Error:', err);
          domClass.remove(_self.domNode, 'Working');
          domClass.add(_self.domNode, 'Error');
          _self.errorMessage.textContent = _self.formatSubmitError(err);
        });
      } else {
        console.log('Form is incomplete');
      }
    },

    // The job service's error, as one plain line: "Error: <message>".
    // Drops the RPC wrappers ("JSONRPCError:", _ERROR_ markers) and a
    // repeated "Error:" so users see only the reason.
    formatSubmitError: function (err) {
      var msg = err;
      if (err && typeof err === 'object') {
        msg = err.message || (err.error && err.error.message) || (err.status ? 'HTTP ' + err.status : '');
      }
      msg = String(msg || 'The job could not be submitted.')
        .replace(/_ERROR_/g, ' ')
        .replace(/^\s*(?:(?:Error|JSONRPC\s*Error|JSONRPCError)\s*:\s*)+/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      return 'Error: ' + msg;
    },

    onCancel: function (evt) {
      console.log('Cancel/Close Dialog', evt);
      on.emit(this.domNode, 'dialogAction', { action: 'close', bubbles: true });
    },

    checkOutputName: function () {
      var charError = document.getElementsByClassName('charError')[0];
      var label_value = this.output_file.get('value');
      // charError.innerHTML = '&nbsp;';
      if (label_value.indexOf('/') !== -1 || label_value.indexOf('\\') !== -1) {
        charError.innerHTML = 'slashes are not allowed';
        // console.log(this.output_file);
        this.output_file.set('value', '');
      } else {
        if (label_value !== '') {
          charError.innerHTML = '&nbsp;';
        }
      }
    },

    checkForInvalidChars: function (value) {
      var valid = true;
      var invalid_chars = ['-', ':', '@', '"', "'", ';', '[', ']', '{', '}', '|', '`'];
      invalid_chars.forEach(lang.hitch(this, function (char) {
        if (value.includes(char)) {
          valid = false;
        }
      }));
      if (!valid) {
        var msg = 'Remove invalid characters from name: - : @ " \' ; [ ] { } | `';
        new Dialog({ title: 'Notice', content: msg }).show();
      }
      return valid;
    },

    // Details from an SRA record (NCBI efetch XML) for the ⓘ on an SRA row
    // in Selected Libraries. Keys start with '_' so no form sends them with
    // the job: the forms that send a row's fields skip '_' keys.
    sraInfoLabels: {
      _sra_organism: { label: 'Organism', value: 1 },
      _sra_layout: { label: 'Library Layout', value: 1 },
      _sra_platform: { label: 'Platform', value: 1 },
      _sra_instrument: { label: 'Instrument', value: 1 },
      _sra_strategy: { label: 'Library Strategy', value: 1 },
      _sra_source: { label: 'Library Source', value: 1 },
      _sra_sample: { label: 'Sample Name', value: 1 },
      _sra_date: { label: 'Collection Date', value: 1 },
      _sra_location: { label: 'Location', value: 1 },
      _sra_host: { label: 'Host', value: 1 }
    },

    // Types the slashes into an MM/DD/YYYY box as the user enters digits:
    // "12" becomes "12/", "5" becomes "05/" (no month starts with 5), and
    // "1/" becomes "01/". A pasted 2024-01-07 becomes 01/07/2024. Deleting
    // and editing mid-text are left alone so the cursor never jumps.
    autoFormatDate: function (widget) {
      var box = widget && widget.textbox;
      if (!box) {
        return;
      }
      var format = function (v) {
        var iso = v.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (iso) {
          v = iso[2] + '/' + iso[3] + '/' + iso[1];
        }
        var m = '';
        var d = '';
        var y = '';
        var field = 0;
        v.split('').forEach(function (ch) {
          if (/\d/.test(ch)) {
            if (field === 0) {
              m += ch;
              if (m.length === 2 || (m.length === 1 && ch > '1')) {
                m = ('0' + m).slice(-2);
                field = 1;
              }
            } else if (field === 1) {
              d += ch;
              if (d.length === 2 || (d.length === 1 && ch > '3')) {
                d = ('0' + d).slice(-2);
                field = 2;
              }
            } else if (y.length < 4) {
              y += ch;
            }
          } else if (ch === '/') {
            if (field === 0 && m.length === 1) {
              m = '0' + m;
              field = 1;
            } else if (field === 1 && d.length === 1) {
              d = '0' + d;
              field = 2;
            }
          }
        });
        return m + (field >= 1 ? '/' + d : '') + (field >= 2 ? '/' + y : '');
      };
      on(box, 'input', function (evt) {
        var type = evt.inputType || '';
        if (type.indexOf('delete') === 0 || box.selectionStart < box.value.length) {
          return;
        }
        var out = format(box.value);
        if (out !== box.value) {
          box.value = out;
          box.setSelectionRange(out.length, out.length);
        }
      });
    },

    // Optional per-library fields some forms collect (Taxonomic
    // Classification, RNA-Seq, SARS-CoV-2 Wastewater). Shown in the row's ⓘ
    // when the library has them.
    libraryInfoLabels: {
      sample_id: { label: 'Sample ID', value: 1 },
      primers: { label: 'Primers', value: 1 },
      primer_version: { label: 'Primer Version', value: 1 },
      sample_level_date: { label: 'Sample Date', value: 1 }
    },

    // Re-run rows only have the accession. Look the run up at NCBI, the
    // same lookup that checks a run when it's added, and fill in the row's ⓘ
    // the way a newly added run shows it. If NCBI no longer has the run, the
    // row gets a warning; it is not removed and the job can still be
    // submitted. A slow or failed lookup (timeout, rate limit, NCBI down)
    // says nothing about the run, so it leaves the row as it is.
    loadSraDetails: function (lrec, accession) {
      if (!accession) {
        return;
      }
      var flagMissing = lang.hitch(this, function () {
        lrec._sraMissing = true;
        if (lrec._row) {
          domClass.add(lrec._row, 'sraMissing');
        }
        if (lrec._infoDialog) {
          lrec._infoDialog.set('content', '<b>NCBI has no record of this run.</b></br>'
            + 'Check the accession, or remove it with the x.</br>'
            + this.libraryInfoContent(lrec, lrec._infoLabels, lrec._infoFirst));
        }
      });
      // Not srrValidationUrl: the SARS-CoV-2 forms point that at esearch,
      // which has no run details.
      xhr.get(lang.replace('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?retmax=10&db=sra&id={0}', [accession]), {
        headers: { 'X-Requested-With': null },
        timeout: 15000,
        handleAs: 'text'
      }).then(lang.hitch(this, function (xml_text) {
        var doc;
        try {
          doc = xmlParser.parse(xml_text);
        } catch (e) {
          return;
        }
        if (!doc.getElementsByTagName('EXPERIMENT_PACKAGE').length) {
          flagMissing();
          return;
        }
        var meta = this.sraMetadata(doc);
        var title = '';
        try {
          title = doc.evaluate('string(//STUDY/DESCRIPTOR/STUDY_TITLE)', doc, null, XPathResult.STRING_TYPE, null).stringValue.trim();
        } catch (e) {
          title = '';
        }
        if (title) {
          meta._sra_title = title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        }
        lang.mixin(lrec, meta);
        if (lrec._infoDialog) {
          lrec._infoDialog.set('content', this.libraryInfoContent(lrec, lrec._infoLabels, lrec._infoFirst));
        }
      }), function (err) {
        // NCBI answers 400 for an accession it doesn't have (the add check
        // relies on the same answer). 429 is its rate limit, not a verdict.
        var status = err && err.response && err.response.status;
        if (status >= 400 && status < 500 && status !== 429) {
          flagMissing();
        }
      });
    },

    libraryInfoContent: function (lrec, infoLabels, first) {
      var advInfo = first ? [first] : [];
      Object.keys(infoLabels).forEach(function (key) {
        if (lrec[key] && lrec[key] != 'false') {
          advInfo.push(infoLabels[key].value ? infoLabels[key].label + ':' + lrec[key] : infoLabels[key].label);
        }
      });
      return advInfo.join('</br>');
    },

    sraMetadata: function (doc) {
      var meta = {};
      if (!doc || !doc.evaluate) {
        return meta;
      }
      var str = function (path) {
        try {
          return (doc.evaluate('string(' + path + ')', doc, null, XPathResult.STRING_TYPE, null).stringValue || '').trim();
        } catch (e) {
          return '';
        }
      };
      var esc = function (v) {
        return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      };
      // ILLUMINA -> Illumina, OXFORD_NANOPORE -> Oxford Nanopore
      var words = function (v) {
        return v.toLowerCase().split('_').map(function (w) {
          return w.charAt(0).toUpperCase() + w.slice(1);
        }).join(' ');
      };
      var attr = function (tag) {
        return str("(//SAMPLE/SAMPLE_ATTRIBUTES/SAMPLE_ATTRIBUTE[translate(TAG,'ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz')='" + tag + "']/VALUE)[1]");
      };
      var platform = str('name((//EXPERIMENT/PLATFORM/*)[1])');
      var layout = str('name((//LIBRARY_DESCRIPTOR/LIBRARY_LAYOUT/*)[1])');
      var values = {
        _sra_organism: str('(//SAMPLE/SAMPLE_NAME/SCIENTIFIC_NAME)[1]'),
        _sra_layout: layout ? words(layout) : '',
        _sra_platform: platform ? words(platform) : '',
        _sra_instrument: str('(//EXPERIMENT/PLATFORM/*/INSTRUMENT_MODEL)[1]'),
        _sra_strategy: str('(//LIBRARY_DESCRIPTOR/LIBRARY_STRATEGY)[1]'),
        _sra_source: str('(//LIBRARY_DESCRIPTOR/LIBRARY_SOURCE)[1]'),
        _sra_sample: str('(//SAMPLE/TITLE)[1]') || str('(//SAMPLE/@alias)[1]'),
        _sra_date: attr('collection_date'),
        _sra_location: attr('geo_loc_name'),
        _sra_host: attr('host')
      };
      // Submitters fill missing attributes with placeholders; leave those out.
      var empty = /^(missing|not collected|not applicable|not provided|unknown|n\/?a|none|-)$/i;
      Object.keys(values).forEach(function (key) {
        if (values[key] && !empty.test(values[key])) {
          meta[key] = esc(values[key]);
        }
      });
      return meta;
    },

    onAddSRRHelper: function (title, meta) {
      this.srr_accession.set('state', '');
      if (!(typeof this.exp_design === 'undefined')) {
        // For the Rnaseq service.
        var toIngest = this.exp_design.checked ? this.srrConditionToAttachPt : this.srrToAttachPt;
        var lrec = { type: 'srr_accession', title: title };
        console.log('Create New Row', domConstruct);
      } else if (!(typeof this.srrToAttachPt === 'undefined')) {
        // For the FastqUtil service.
        var toIngest = this.srrToAttachPt;
        var lrec = { type: 'srr_accession', title: title };
        console.log('Create New Row', domConstruct);
      } else {
        // All other services.
        var toIngest = ['srr_accession'];
        if (this.applicationName === 'Variation') {
          var toIngest = { 'srr_accession': null };
        }
        var lrec = { _type: 'srr_accession', title: title };
      }
      var chkPassed = this.ingestAttachPoints(toIngest, lrec);
      var maybeSampleID;
      if (chkPassed && ('srr_sample_id' in this)) {
        maybeSampleID = this.srr_sample_id.get('displayedValue');
        chkPassed = this.checkForInvalidChars(maybeSampleID);
      }
      if (chkPassed) {
        var infoLabels = lang.mixin({
          title: { label: 'Title', value: 1 }
        }, this.sraInfoLabels, this.libraryInfoLabels);
        lang.mixin(lrec, meta || {});
        if (maybeSampleID){
          lrec.sample_id = maybeSampleID;
          console.log(lrec.sample_id)
        }

        this.addLibraryRow(lrec, infoLabels, 'srrdata');
      } else {
        throw new Error('Did not pass add library check. ');
      }
      this.srr_accession_validation_message.innerHTML = '';
      this.srr_accession.set('disabled', false);
      return true;
    },

    // Genome forms (Comparative Systems, Comparative Pathway, Proteome
    // Comparison): the one "Send to Selected Genomes" arrow adds each filled-in
    // input that isn't already in Selected Genomes, as onAddReads does for
    // reads. Each input gives:
    //   value()  its current value ('' when empty)
    //   isNew()  false when it is already in Selected Genomes
    //   add()    the form's add handler; returns, or resolves to, false when
    //            nothing was added (limit reached, empty group)
    //   clear()  empties the input
    // An input is cleared only once its row is in the table, so one that
    // could not be added stays to be fixed.
    sendToSelected: function (inputs, hint) {
      var message = this.submit_selected_libs_validation_message;
      var filled = inputs.filter(function (input) {
        return input.value();
      });
      var fresh = filled.filter(function (input) {
        return input.isNew();
      });
      if (!fresh.length) {
        message.innerHTML = ' <br> ' + (filled.length ? 'Nothing new to add.' : 'Nothing to add.') + '<br>Hint: ' + hint;
        return;
      }
      message.innerHTML = '';
      fresh.forEach(function (input) {
        when(input.add(), function (added) {
          if (added !== false) {
            input.clear();
          }
        });
      });
    },

    // Forms with one Sample Identifier box at the top of Input File fill it
    // from the read file or accession being entered. A box the user typed in
    // is left alone; an empty box, or one still holding the last filled-in
    // name, takes the new one.
    fillSampleId: function (box, name) {
      if (!box) {
        return;
      }
      var current = box.get('value');
      if (current && current !== box._filledSampleId) {
        return;
      }
      var id = this.replaceInvalidChars ? this.replaceInvalidChars(name.split('.')[0]) : name.split('.')[0];
      box._filledSampleId = id;
      box.set('value', id);
    },

    // Selected Libraries take one kind of read at a time: once a paired read,
    // single read or SRA run is filled in, the other two are disabled until it
    // is added (which clears it) or emptied. Sample fields are not affected.
    // Called from startup on every form with a Selected Libraries table.
    setupReadInputLock: function () {
      var single = [this.single_end_libsWidget, this.single_end_libs, this.read].filter(function (w) {
        return w && w.searchBox;
      })[0];
      var groups = [[this.read1, this.read2], [single], [this.srr_accession]].map(function (g) {
        return g.filter(function (w) {
          return w && w.watch;
        });
      }).filter(function (g) {
        return g.length;
      });
      if (groups.length < 2) {
        return;
      }
      this._readInputGroups = groups;
      var update = lang.hitch(this, 'updateReadInputLock');
      groups.forEach(function (g) {
        g.forEach(function (w) {
          // A read file picker keeps its value on its search box, and only
          // that box reports changes.
          (w.searchBox || w).watch('value', update);
          // A typed SRA accession counts before the box loses focus.
          if (!w.searchBox && w.textbox) {
            on(w.textbox, 'input', update);
          }
        });
      });
      update();
    },

    updateReadInputLock: function () {
      var groups = this._readInputGroups;
      if (!groups) {
        return;
      }
      var filled = function (w) {
        if (w.searchBox) {
          return !!w.searchBox.get('value');
        }
        return !!((w.textbox && w.textbox.value) || w.get('value'));
      };
      var active = groups.map(function (g) {
        return g.some(filled);
      });
      var anyActive = active.indexOf(true) !== -1;
      groups.forEach(function (g, i) {
        var lock = anyActive && !active[i];
        g.forEach(function (w) {
          // Only undo our own lock: a form may disable a field itself
          // (Read file 2 while File 1 Interleaved is on, an SRA run being
          // checked).
          if (lock && !w._readLocked && !w.get('disabled')) {
            w._readLocked = true;
            w.set('disabled', true);
          } else if (!lock && w._readLocked) {
            w._readLocked = false;
            w.set('disabled', false);
          }
        });
      });
    },

    // Forms whose one Sample Identifier box also serves SRA runs (alias
    // srr_sample_id to it) fill it from the accession being typed. Hook it to
    // the SRA box with change:setSrrId.
    setSrrId: function () {
      this.fillSampleId(this.srr_sample_id, this.srr_accession.get('displayedValue'));
    },

    // The Input File box's "Add" button: adds each read input that is filled
    // in (read pair, single read, SRA run) and not already in Selected
    // Libraries, through the form's own add handlers.
    onAddReads: function () {
      var value = function (w) {
        return w ? (w.searchBox || w).get('value') : '';
      };
      var makeID = this.makeLibraryID || this.makeStoreID;
      var isNew = lang.hitch(this, function (type) {
        return !(makeID.call(this, type) in this.libraryStore.index);
      });
      // The single read selector's attach point differs by form; single_end_libs
      // is also the name of a list some forms keep, so only take a widget.
      var single = [this.single_end_libsWidget, this.single_end_libs, this.read].filter(function (w) {
        return w && w.searchBox;
      })[0];
      var pair = (value(this.read1) || value(this.read2)) && isNew('paired');
      var singleNew = value(single) && isNew('single');
      var srr = value(this.srr_accession) && isNew('srr_accession');
      if (!pair && !singleNew && !srr) {
        this.submit_selected_libs_validation_message.innerHTML = ' <br> Nothing new to add.<br>Hint: Fill in a read file or SRA run accession that is not already in Selected Libraries.';
        return;
      }
      this.submit_selected_libs_validation_message.innerHTML = '';
      // Each send starts from a clean form: clear what was added (input that
      // could not be added stays to be fixed) and, where the form has one,
      // reset the Condition dropdown so the next reads get theirs picked again.
      var count = lang.hitch(this, function () {
        return this.libraryStore.data.length;
      });
      var clear = function (widgets) {
        widgets.forEach(function (w) {
          if (w) {
            (w.searchBox || w).set('value', '');
          }
        });
      };
      var start = count();
      // Where one Sample Identifier box serves every read type, name it after
      // the library about to be sent (unless the user typed their own).
      var fillId = lang.hitch(this, function (setter) {
        if (this[setter]) {
          this[setter]();
        }
      });
      var send = function (add, widgets) {
        var before = count();
        add();
        if (count() > before) {
          clear(widgets);
        }
      };
      var resetCondition = lang.hitch(this, function () {
        if (this.condition_reads && count() > start) {
          this.condition_reads.reset();
        }
      });
      if (pair) {
        fillId('setPairedId');
        send(lang.hitch(this, 'onAddPair'), [this.read1, this.read2, this.paired_sample_id]);
      }
      if (singleNew) {
        fillId('setSingleId');
        send(lang.hitch(this, 'onAddSingle'), [single, this.single_sample_id]);
      }
      if (!srr) {
        resetCondition();
        return;
      }
      var beforeSRR = count();
      fillId('setSrrId');
      this.onAddSRR();
      var afterSRR = lang.hitch(this, function () {
        if (count() > beforeSRR) {
          clear([this.srr_accession, this.srr_sample_id]);
        }
        resetCondition();
      });
      // A new SRA run is checked online before it is added; the accession box
      // is re-enabled when that check is done.
      if (this.srr_accession.get('disabled')) {
        var handle = this.srr_accession.watch('disabled', function (name, was, now) {
          if (!now) {
            handle.unwatch();
            afterSRR();
          }
        });
      }
      else {
        afterSRR();
      }
    },

    onAddSRR: function () {
      var accession = this.srr_accession.get('value');
      if (!accession.match(/^[a-z]{3}[0-9]+$/i)) {
        this.srr_accession_validation_message.innerHTML = ' Your input is not valid.<br>Hint: only one SRR at a time.';
      }
      else {
        // SRR5121082, ERR3827346, SRX981334
        this.srr_accession.set('disabled', true);
        this.srr_accession_validation_message.innerHTML = ' Validating ' + accession + ' ...';
        // January 2023: SRA is erratically returning Content-Type that is not text/xml
        // which is then causing this code to return plain text instead of parsed XML documents.
        // As a result, don't try to handleAs: 'xml' and instead explicitly parse in code.
        try {
          xhr.get(lang.replace(this.srrValidationUrl, [accession]),
            {
              sync: false,
              headers: { 'X-Requested-With': null },
              timeout: 15000,
              handleAs: 'text',
            }).then(
            lang.hitch(this, function (xml_text) {

              var show_failure = lang.hitch(this, function(msg, user_msg) {
                console.log('SRR validation failure: ' + msg);
                this.srr_accession.set('disabled', false);
                this.srr_accession_validation_message.innerHTML = ' ' + user_msg;
              });

              var xml_resp;
              var title = '';
              var runs = [];

              try {
                xml_resp = xmlParser.parse(xml_text);
              } catch (e) {
                return show_failure('XML parse failed: ' + e, 'Validation failed')
              }
              try {
                title = xml_resp.evaluate('//STUDY/DESCRIPTOR/STUDY_TITLE//text()', xml_resp, null, XPathResult.STRING_TYPE, null);
                title = title.stringValue;
              }
              catch (e) {
                console.log(xml_resp);
                console.error('Could not get title from SRA record.  Error: ' + e);
              }

              // Determine if the identifier provided is for an experiment
              //
              var keep_all_runs = false;
              var path = lang.replace('//EXPERIMENT_PACKAGE/EXPERIMENT[@accession="{0}"]', [accession]);
              var experiment = xml_resp.evaluate(path, xml_resp, null, XPathResult.ANY_TYPE, null);
              var item = experiment.iterateNext();
              if (item) {
                keep_all_runs = true;
              }
              try {
                var iter = xml_resp.evaluate('//EXPERIMENT_PACKAGE_SET/EXPERIMENT_PACKAGE/RUN_SET/RUN/@accession',
                                xml_resp, null, XPathResult.ANY_TYPE, null);
                var item = iter.iterateNext();
                while (item) {
                  if (item.textContent.toLowerCase() == accession.toLowerCase()) {
                    runs.push(item.textContent);
                    // Canonicalize case to what SRA uses
                    accession = item.textContent
                    break;
                  } else if (keep_all_runs) {
                    runs.push(item.textContent);
                  }
                  item = iter.iterateNext()
                }
              } catch (e) {
                console.log(xml_resp);
                console.error('Could not get run id from SRA record.  Error: ' + e);
              }
              if (runs.length > 0) {
                runs.forEach(lang.hitch(this, function(item) {
                  try {
                    this.srr_accession.setValue(item);
                    this.onAddSRRHelper(title, this.sraMetadata(xml_resp));
                  } catch (e) {
                    this.srr_accession.set('disabled', false);
                    this.srr_accession_validation_message.innerHTML = ' Failed to add ' + accession;
                  }
                }));
              }  else {
                this.srr_accession.set('disabled', false);
                this.srr_accession_validation_message.innerHTML = ' The accession is not a run id.';
              }
            }),
            lang.hitch(this,
              function (err) {
                var status = err.response.status;
                this.srr_accession.set('disabled', false);
                //                console.log(status);
                //                console.log(err);
                if (status >= 400 && status < 500) {
                  // NCBI eutils gives error code 400 when the accession does not exist.
                  this.srr_accession_validation_message.innerHTML = ' Your input ' + accession + ' is not valid';
                } else if (err.message.startsWith('Timeout exceeded')) {
                  this.onAddSRRHelper(title);
                  this.srr_accession_validation_message.innerHTML = ' Timeout exceeded.';
                } else {
                  throw new Error('Unhandled SRA validation error.');
                }
              })
            );
        } catch (e) {
          console.error(e);
          this.srr_accession.set('disabled', false);
          this.srr_accession_validation_message.innerHTML = ' Something went wrong.';
          // this.srr_accession.set('value', '');
        }
      }
    },

    // Assumes the localStorage ID is "bvbrc_rerun_job"
    // Note: delete "bvbrc_rerun_job" key in function defined in each service (intakeRerunForm)
    // Note: omit "output_name" since the user should fill this out every time
    // Note: do paired/single/sra_libs in each service (intakeRerunForm) due to extra parameters in some libraries
    // CONTEXT: "this" refers to the "this" from where the function is called from
    // param_dict: is a dictionary mapping non-standard names for each service
    // Example: {"example_base_name":"example_service_name","single_end_libs":"single_end_libsWidget"}
    // Use this format when calling this function: AppBase.prototype.intakeRerunFormBase.call(this,param_dict);
    intakeRerunFormBase: function (param_dict) {
      var base_params = ['contigs', 'target_genome_id', 'taxon_name', 'genome_group', 'strategy', 'output_folder'];
      var localStorage = window.localStorage;
      if (localStorage.hasOwnProperty('bvbrc_rerun_job')) {
        var storage_params = JSON.parse(localStorage.getItem('bvbrc_rerun_job'));
        for (var idx = 0; idx < base_params.length; idx++) {
          if (this.hasOwnProperty(base_params[idx]) || param_dict.hasOwnProperty(base_params[idx])) {
            if (param_dict.hasOwnProperty(base_params[idx]) && param_dict[base_params[idx]] === 'NONE') {
              continue;
            }
            if (this.hasOwnProperty([base_params[idx]])) {
              var attach_point = base_params[idx];
              if (param_dict.hasOwnProperty('widget_map') && param_dict['widget_map'].hasOwnProperty(attach_point)) {
                attach_point = param_dict['widget_map'][attach_point];
              }
              if (!this[attach_point]) {
                console.log('(1) attach_point not found: ', attach_point);
              }
              else {
                this[attach_point].set('value', storage_params[base_params[idx]]);
              }
            }
            else if (param_dict.hasOwnProperty(base_params[idx])) {
              var attach_point = param_dict[base_params[idx]];
              var job_point = attach_point;
              if (param_dict.hasOwnProperty('widget_map') && param_dict['widget_map'].hasOwnProperty(attach_point)) {
                attach_point = param_dict['widget_map'][attach_point];
              }
              if (!this[attach_point]) {
                console.log('(2) attach_point not found: ', attach_point);
              }
              else {
                this[attach_point].set('value', storage_params[job_point]);
              }
            }
            else {
              console.log('(3) attach_point not found: ', base_params[idx]);
            }
          }
        }
        if (param_dict.hasOwnProperty('service_specific')) {
          var service_fields = param_dict['service_specific'];
          Object.keys(service_fields).forEach(function (job_field) {
            var attach_point = service_fields[job_field];
            if (storage_params.hasOwnProperty(job_field)) {
              this[attach_point].set('value', storage_params[job_field]);
            }
          }, this);
        }
      }
    },

    // Load library parameters from localStorage
    // Conditions assumes a field "experimental_conditions" is present in local_job
    loadLibrary: function (local_job, param_dict) {
      local_job.paired_end_libs.forEach(lang.hitch(this, function (paired_lib) {
        var lrec = { _type: 'paired', type: 'paired' };
        this.setupLibraryData(lrec, paired_lib, 'paired');
        var infoLabels = {
          platform: { label: 'Platform', value: 1 },
          read1: { label: 'Read1', value: 1 },
          read2: { label: 'Read2', value: 1 },
          interleaved: { label: 'Interleaved', value: 0 },
          read_orientation_outward: { label: 'Mate Paired', value: 0 }
        };
        lang.mixin(infoLabels, this.libraryInfoLabels);
        this.addLibraryRowFormFill(lrec, infoLabels, 'pairdata');
      }));
      local_job.single_end_libs.forEach(lang.hitch(this, function (single_lib) {
        var lrec = { _type: 'single', type: 'single' };
        this.setupLibraryData(lrec, single_lib, 'single');
        var infoLabels = {
          platform: { label: 'Platform', value: 1 },
          read: { label: 'Read File', value: 1 }
        };
        lang.mixin(infoLabels, this.libraryInfoLabels);
        this.addLibraryRowFormFill(lrec, infoLabels, 'singledata');
      }));
      // load SRA names: can be in eithers srr_ids (list of ids) or sra_libs/srr_libs (list of key-item entries)
      // TODO: change this to one list
      if (local_job.srr_ids) {
        local_job.srr_ids.forEach(lang.hitch(this, function (srr_id) {
          var lrec = { _type: 'srr_accession', type: 'srr_accession', title: srr_id };
          // this.setupLibraryData(lrec,srr_id,'srr_accession');
          lrec._id = this.makeLibraryIDFormFill(srr_id, lrec.type);
          lrec.id = this.makeLibraryIDFormFill(srr_id, lrec.type);
          this.addLibraryRowFormFill(lrec, this.sraRerunInfoLabels(), 'srrdata');
          this.loadSraDetails(lrec, srr_id);
        }));
      }
      if (local_job.sra_libs) {
        local_job.sra_libs.forEach(lang.hitch(this, function (sra_lib) {
          var lrec = { _type: 'srr_accession', type: 'srr_accession', title: sra_lib['srr_accession'] };
          this.setupLibraryData(lrec, sra_lib, 'srr_accession');
          this.addLibraryRowFormFill(lrec, this.sraRerunInfoLabels(), 'srrdata');
          this.loadSraDetails(lrec, sra_lib.srr_accession);
        }));
      }
      // Some services' formatRerunJson() alias sra_libs to the same array as srr_libs;
      // loading both would add every SRA run to the table twice.
      if (local_job.srr_libs && local_job.srr_libs !== local_job.sra_libs) {
        local_job.srr_libs.forEach(lang.hitch(this, function (sra_lib) {
          var lrec = { _type: 'srr_accession', type: 'srr_accession', title: sra_lib['srr_accession'] };
          this.setupLibraryData(lrec, sra_lib, 'srr_accession');
          this.addLibraryRowFormFill(lrec, this.sraRerunInfoLabels(), 'srrdata');
          this.loadSraDetails(lrec, sra_lib.srr_accession);
        }));
      }
    },

    // A re-run SRA row's title is its accession, already the row's name, so
    // the ⓘ shows the study title from the SRA record instead.
    sraRerunInfoLabels: function () {
      return lang.mixin({
        _sra_title: { label: 'Title', value: 1 }
      }, this.sraInfoLabels, this.libraryInfoLabels);
    },

    addLibraryRowFormFill: function (lrec, infoLabels, mode) {
      var tr = this.libsTable.insertRow(0);
      lrec._row = tr;
      lrec.row = tr;
      var td = domConstruct.create('td', { 'class': 'textcol ' + mode, libID: this.libCreated, innerHTML: '' }, tr);
      var first = '';
      switch (mode) {
        case 'pairdata':
          td.innerHTML = "<div class='libraryrow'>" + this.makeLibraryNameFormFill(lrec, 'paired') + '</div>';
          first = 'Paired Library';
          break;
        case 'singledata':
          td.innerHTML = "<div class='libraryrow'>" + this.makeLibraryNameFormFill(lrec, 'single') + '</div>';
          first = 'Single Library';
          break;
        case 'srrdata':
          td.innerHTML = "<div class='libraryrow'>" + this.makeLibraryNameFormFill(lrec, 'srr_accession') + '</div>';
          first = 'SRA run accession';
          break;
        default:
          console.error('wrong data type', lrec, infoLabels, mode);
          break;
      }
      // fill out the html of the info mouse over
      var content = this.libraryInfoContent(lrec, infoLabels, first);
      if (content) {
        var tdinfo = domConstruct.create('td', { innerHTML: "<i class='fa icon-info fa-1' />" }, tr);
        var ihandle = new TooltipDialog({
          content: content,
          onMouseLeave: function () {
            popup.close(ihandle);
          }
        });
        // Kept so loadSraDetails can fill in the ⓘ later ('_' keys are never
        // sent with the job).
        lrec._infoDialog = ihandle;
        lrec._infoLabels = infoLabels;
        lrec._infoFirst = first;
        on(tdinfo, 'mouseover', function () {
          popup.open({
            popup: ihandle,
            around: tdinfo
          });
        });
        on(tdinfo, 'mouseout', function () {
          popup.close(ihandle);
        });
      }
      else {
        var tdinfo = domConstruct.create('td', { innerHTML: '' }, tr);
      }
      // add condition stuff
      if (lrec.hasOwnProperty('icon')) {
        domConstruct.create('td', { 'class': 'iconcol', innerHTML: lrec.icon }, tr);
      }
      var td2 = domConstruct.create('td', { innerHTML: "<i class='fa icon-x fa-1x' />" }, tr);
      if (this.addedLibs.counter < this.startingRows) {
        this.libsTable.deleteRow(-1);
      }
      var handle = on(td2, 'click', lang.hitch(this, function (evt) {
        this.destroyLibRow(lrec._id, '_id');
      }));
      // TODO: standardize this across services
      lrec._handle = handle;
      lrec.handle = handle;
      this.libraryStore.put(lrec);
      // debugger;
      this.increaseRows(this.libsTable, this.addedLibs, this.numlibs);
    },

    makeLibraryIDFormFill: function (job_data, mode) {
      switch (mode) {
        case 'paired':
          var fn1 = job_data['read1'];
          var fn2 = job_data['read2'];
          return fn1 + fn2;
        case 'single':
          var fn = job_data['read'];
          return fn;
        case 'srr_accession':
          if (job_data.hasOwnProperty('title')) {
            var name = job_data['title'];
          }
          else if (job_data.hasOwnProperty('srr_accession')) {
            var name = job_data['srr_accession'];
          }
          else {
            var name = job_data;
          }
          return '' + name;
        default:
          console.log('error');
          return false;
      }
    },

    cleanFasta: function (fastaText) {
      /*
      Removes unnecessary whitespace from the FASTA text.
      */
      var newFasta = '';
      var records = fastaText.trim();
      records = records.replace(/[\r\n]/g, '\n');
      records = records.replace(/\r|\f/g, '\n');
      records = records.replace(/^\s*[\r\n]/gm, '');
      var arr = records.split('\n');
      for (var i = 0; i < arr.length; i++) {
        if (arr[i][0] == '>') {
          newFasta += arr[i].trim();
        } else {
          newFasta += arr[i].replace(/\s/g, '');
        }
        if (i < arr.length - 1) {
          newFasta += '\n';
        }
      }
      return newFasta;
    },

    isDNA: function (sequenceText) {
      var st = sequenceText.toLowerCase();
      var count = 0;
      var gaps = 0;
      for (let i = 0; i < st.length; i++) {
        if (st[i] == '-') {
          gaps += 1;
        }
        else if (['a', 'c', 't', 'g', 'n'].includes(st[i])) {
          count += 1;
        }
      }
      if (sequenceText.length > 0) {
        return (count / (sequenceText.length - gaps)) >= 0.75;
      }
      return undefined;
    },

    validateFasta: function (fastaText, seqType = 'aa', replace = true, firstName = 'record_1', enforceTextLimit = true) {
      /*
      Calculates the validity of a FASTA file.

      Parameters
      ----------
      fastaText: string
        A string representing a FASTA data
      seqType: string
        Use 'dna' to indicate that the FASTA file should just be nucleotide sequences.
      firstName: The fasta id to call the first record.
      enforceTextLimit: boolean
        Apply the maximum size intended for FASTA data entered in a text field.

      Returns
      -------
      valid: boolean
        True if valid FASTA. False if invalid.
      status: string
        Description of issues found with the FASTA file.
      numseq: int
        The number of sequences.
      message: string
        Example message

      */
      var valid = false;
      var status = '';
      var numseq = 0;
      var message = '';
      var trimFasta = '';
      var reto = {
        valid,
        status,
        numseq,
        message,
        trimFasta,
      };
      if (enforceTextLimit && !this.ignoreMaxFastaTextLimit && fastaText.length > this.maxFastaText) {
        reto.status = 'too_long';
        reto.message = 'The text input is too large. Save the data to a file.';
        return reto;
      }
      var records = this.cleanFasta(fastaText);
      reto.trimFasta = records;
      records = records.replace(/^\s*[\r\n]/gm, '');
      if (records != '' && records[0] != '>' && !replace) {
        reto.status = 'invalid_start'
        reto.message = 'A fasta record is at least two lines and starts with ">".'
        return reto;
      } else if (records != '' && records[0] != '>' && replace) {
        records = '>' + firstName + '\n' + records;
        reto.trimFasta = records;
      }
      var arr = records.split('\n');
      if (arr.length == 0 || arr[0] == '') {
        reto.status = 'empty'
        reto.message = '';
        return reto;
      }
      if (arr[0][0] != '>' || arr.length <= 1) {
        reto.status = 'too_short';
        reto.message = 'A fasta record is at least two lines and starts with ">".';
        return reto;
      }
      var nextseq = 0; // Checks that there are the same number of identifiers as sequences.
      var protein = false;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i][0] == '>') {
          numseq += 1;
          nextseq += 1;
          continue;
        }
        nextseq -= 1;
        nextseq = Math.max(0, nextseq);
        if (!protein && !this.isDNA(arr[i])) { // !(/^[ACTGN\-\n]+$/i.test(arr[i].toUpperCase()))
          if (seqType == 'dna') {
            reto.status = 'need_dna'
            reto.message = 'Too few nucleotide letters on line ' + (i + 1) + '.';
            return reto;
          }
          protein = true;
        }
        if (!(/^[ABCDEFGHIJKLMNOPQRSTUVWXYZ\-\n]+$/i.test(arr[i].toUpperCase()))) { // extended amino acid alphabet
          reto.status = 'invalid_letters';
          reto.message = ' The sequences must have valid letters. Check line: ' + (i + 1) + '.';
          return reto;
        }
      }
      if (nextseq) {
        reto.status = 'missing_seqs';
        reto.message = ' There are missing sequences or extra fasta identifier lines.'
        return reto;
      }
      reto.valid = true;
      reto.status = (protein ? 'valid_protein' : 'valid_dna');
      reto.numseq = numseq;
      reto.message = '';
      return reto;
    },

    makeLibraryNameFormFill: function (job_data, mode) {
      switch (mode) {
        case 'paired':
          var fn = job_data['read1'].split('/')[job_data['read1'].split('/').length - 1];
          var fn2 = job_data['read2'].split('/')[job_data['read2'].split('/').length - 1];
          var maxName = 14;
          if (fn.length > maxName) {
            fn = fn.substr(0, (maxName / 2) - 2) + '...' + fn.substr((fn.length - (maxName / 2)) + 2);
          }
          if (fn2.length > maxName) {
            fn2 = fn2.substr(0, (maxName / 2) - 2) + '...' + fn2.substr((fn2.length - (maxName / 2)) + 2);
          }
          return 'P(' + fn + ', ' + fn2 + ')';
        case 'single':
          var fn = job_data['read'].split('/')[job_data['read'].split('/').length - 1];
          maxName = 24;
          if (fn.length > maxName) {
            fn = fn.substr(0, (maxName / 2) - 2) + '...' + fn.substr((fn.length - (maxName / 2)) + 2);
          }
          return 'S(' + fn + ')';
        case 'srr_accession':
          if (job_data.hasOwnProperty('srr_accession')) {
            var name = job_data['srr_accession'];
          }
          else if (job_data.hasOwnProperty('title')) {
            var name = job_data['title'];
          }
          else {
            var name = job_data;
          }
          return '' + name;
        default:
          return '';
      }
    },

    // Called to get the necessary information into lrec
    setupLibraryData: function (lrec, job_data, mode) {
      lrec._id = this.makeLibraryIDFormFill(job_data, mode);
      lrec.id = this.makeLibraryIDFormFill(job_data, mode);
      Object.keys(job_data).forEach(function (field) {
        lrec[field] = job_data[field];
      });
    }
  });
});
