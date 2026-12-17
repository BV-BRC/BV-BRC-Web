define([
  'dojo/_base/declare',
  'dojo/_base/lang',
  'dojo/on',
  'dojo/dom-class',
  'dojo/dom-construct',
  'dojo/query',
  './WizardStepBase',
  'dojo/text!./templates/DataTypeSelectorStep.html',
  '../../util/DownloadFormats'
], function (
  declare,
  lang,
  on,
  domClass,
  domConstruct,
  query,
  WizardStepBase,
  template,
  DownloadFormats
) {
  /**
   * DataTypeSelectorStep - Step 1: Select the download format
   *
   * Displays available formats grouped by category (Sequence data, Accession list, Results table)
   * based on the data type being downloaded. Only one format can be selected across all categories.
   */

  return declare([WizardStepBase], {
    templateString: template,
    stepId: 'dataType',
    stepTitle: 'Data Type',
    stepDescription: 'Choose the type of data you want to download',

    // Selected format
    selectedFormat: null,
    selectedCategory: null,

    // Event handlers
    _formatHandlers: null,

    // File name: the field follows the default for the chosen format until the
    // user types in it, then stays theirs. Clearing it hands it back.
    _userNamed: false,

    postCreate: function () {
      this.inherited(arguments);
      this._formatHandlers = [];

      var self = this;
      // A name cannot contain / or \ (they would make it a path), so they are
      // not accepted at all rather than rewritten later. beforeinput stops them
      // being typed; the input handler removes them from anything that still
      // gets in (a paste, drag-and-drop, an older browser), keeping the caret.
      this.own(on(this.fileNameNode, 'beforeinput', function (evt) {
        if (evt && typeof evt.data === 'string' && /[\\/]/.test(evt.data)) { evt.preventDefault(); }
      }));
      this.own(on(this.fileNameNode, 'input', function () {
        var node = self.fileNameNode;
        var value = node.value;
        if (/[\\/]/.test(value)) {
          var caret = node.selectionStart;
          node.value = value.replace(/[\\/]/g, '');
          if (typeof caret === 'number' && node.setSelectionRange) {
            var before = (value.slice(0, caret).match(/[\\/]/g) || []).length;
            node.setSelectionRange(caret - before, caret - before);
          }
        }
        self._userNamed = node.value.trim() !== '';
        self._syncNameControls();
      }));
      // What is shown is what is sent: tidy the text when the user leaves it.
      this.own(on(this.fileNameNode, 'blur', function () {
        if (!self._userNamed) { self._applyDefaultName(); return; }
        var clean = self._cleanTyped(self.fileNameNode.value);
        if (clean) {
          self.fileNameNode.value = clean;
        } else {
          self._userNamed = false;
          self._applyDefaultName();
        }
        self._syncNameControls();
      }));
      var reset = function () {
        self._userNamed = false;
        self._applyDefaultName();
      };
      this.own(on(this.fileNameResetNode, 'click', reset));
      this.own(on(this.fileNameResetNode, 'keydown', function (evt) {
        if (evt.key === 'Enter' || evt.key === ' ') { evt.preventDefault(); reset(); }
      }));
    },

    /**
     * A typed name as it will be saved: without the format's own extension (the
     * extension is added once, from the format) and safe as a file name.
     */
    _cleanTyped: function (value, ext) {
      if (ext === undefined) {
        ext = this.selectedFormat ? DownloadFormats.getExtension(this.selectedFormat) : '';
      }
      return DownloadFormats.sanitizeBaseName(DownloadFormats.stripExtension(String(value).trim(), ext));
    },

    /** The default base name for the chosen format and data type. */
    _defaultBaseName: function () {
      var dataType = this.context ? this.context.dataType : null;
      if (!dataType || !this.selectedFormat) { return 'BVBRC_data'; }
      return DownloadFormats.getDefaultBaseName(dataType, this.selectedFormat);
    },

    _applyDefaultName: function () {
      this.fileNameNode.value = this._defaultBaseName();
      this._syncNameControls();
    },

    /** Extension shown after the field, and the "use default" link. */
    _syncNameControls: function () {
      this.fileExtNode.textContent = this.selectedFormat ? DownloadFormats.getExtension(this.selectedFormat) : '';
      domClass.toggle(this.fileNameResetNode, 'dijitHidden',
        !this._userNamed || this.fileNameNode.value === this._defaultBaseName());
    },

    /**
     * Called when context is set
     */
    onContextSet: function (context) {
      this._renderCategories();

      // Pre-select format if specified, otherwise use default
      if (context && context.preselectedFormat) {
        this._selectFormat(context.preselectedFormat);
      } else if (context && context.dataType) {
        var defaultFormat = DownloadFormats.getDefaultFormat(context.dataType);
        if (defaultFormat) {
          this._selectFormat(defaultFormat);
        }
      }
    },

    /**
     * Called when step becomes visible
     */
    onShow: function () {
      this.inherited(arguments);
      if (!this.selectedFormat) {
        this._renderCategories();
        // Select default format
        if (this.context && this.context.dataType) {
          var defaultFormat = DownloadFormats.getDefaultFormat(this.context.dataType);
          if (defaultFormat) {
            this._selectFormat(defaultFormat);
          }
        }
      }
    },

    /**
     * Render format categories
     */
    _renderCategories: function () {
      var self = this;

      // Clear existing
      domConstruct.empty(this.categoriesNode);
      this._cleanupHandlers();

      // Get data type
      var dataType = this.context ? this.context.dataType : null;
      if (!dataType) {
        domConstruct.create('div', {
          'class': 'noFormats',
          innerHTML: 'No data type specified'
        }, this.categoriesNode);
        return;
      }

      // Get formats grouped by category
      var groupedFormats = DownloadFormats.getFormatsGroupedByCategory(dataType);

      if (!groupedFormats || groupedFormats.length === 0) {
        domConstruct.create('div', {
          'class': 'noFormats',
          innerHTML: 'No download formats available for this data type'
        }, this.categoriesNode);
        return;
      }

      // Render each category
      groupedFormats.forEach(function (category) {
        self._renderCategory(category);
      });
    },

    /**
     * Render a single category with its formats
     */
    _renderCategory: function (category) {
      var self = this;

      var categoryNode = domConstruct.create('div', {
        'class': 'formatCategory',
        'data-category': category.id
      }, this.categoriesNode);

      // Category header (simplified - just the label)
      domConstruct.create('div', {
        'class': 'categoryHeader',
        innerHTML: '<span class="categoryLabel">' + category.label + '</span>'
      }, categoryNode);

      // Format options
      var formatsNode = domConstruct.create('div', {
        'class': 'categoryFormats'
      }, categoryNode);

      category.formats.forEach(function (format) {
        // Build label with optional limit warning
        var labelHtml = '<span class="formatName">' + format.label + '</span>';
        if (format.limit) {
          labelHtml += '<span class="formatLimit">(limited to ' + format.limit.toLocaleString() + ' results)</span>';
        }

        var formatNode = domConstruct.create('div', {
          'class': 'formatOption',
          'data-format': format.id,
          'data-category': category.id
        }, formatsNode);

        // Radio button
        var radioDiv = domConstruct.create('div', {
          'class': 'formatRadio'
        }, formatNode);

        var radioInput = domConstruct.create('input', {
          type: 'radio',
          name: 'downloadFormat',
          value: format.id,
          id: 'format_' + format.id
        }, radioDiv);

        // Label (no 'for' attribute — the formatNode click handler manages selection)
        var labelNode = domConstruct.create('span', {
          'class': 'formatLabel',
          innerHTML: labelHtml
        }, formatNode);

        // Click handler for the whole format option
        var handler = on(formatNode, 'click', function (evt) {
          self._selectFormat(format.id, category.id);
        });
        self._formatHandlers.push(handler);
      });
    },

    /**
     * Select a format
     */
    _selectFormat: function (formatId, categoryId) {
      var self = this;

      // A name typed with the previous format's extension ("flu.tsv", then CSV is
      // chosen) must not become flu.tsv.csv: take that extension off first.
      if (this._userNamed && this.selectedFormat && this.selectedFormat !== formatId) {
        var typed = this._cleanTyped(this.fileNameNode.value, DownloadFormats.getExtension(this.selectedFormat));
        if (typed) { this.fileNameNode.value = typed; }
      }

      // Update selection state
      this.selectedFormat = formatId;
      this.selectedCategory = categoryId || this._getCategoryForFormat(formatId);

      // Update UI - deselect all first
      query('.formatOption', this.categoriesNode).forEach(function (node) {
        domClass.remove(node, 'selected');
        var radio = node.querySelector('input[type="radio"]');
        if (radio) radio.checked = false;
      });

      // Select the chosen format
      var selectedNode = query('.formatOption[data-format="' + formatId + '"]', this.categoriesNode)[0];
      if (selectedNode) {
        domClass.add(selectedNode, 'selected');
        var radio = selectedNode.querySelector('input[type="radio"]');
        if (radio) radio.checked = true;
      }

      // The default name follows the format (a different format can mean a
      // different collection and always a different extension)
      if (this._userNamed) { this._syncNameControls(); } else { this._applyDefaultName(); }

      // Clear any error
      this.clearError();

      // Notify wizard
      this.notifyDataChanged();
    },

    /**
     * Get category for a format
     */
    _getCategoryForFormat: function (formatId) {
      var dataType = this.context ? this.context.dataType : null;
      if (!dataType) return null;

      var grouped = DownloadFormats.getFormatsGroupedByCategory(dataType);
      for (var i = 0; i < grouped.length; i++) {
        for (var j = 0; j < grouped[i].formats.length; j++) {
          if (grouped[i].formats[j].id === formatId) {
            return grouped[i].id;
          }
        }
      }
      return null;
    },

    /**
     * Validate the step
     */
    validate: function () {
      if (!this.selectedFormat) {
        return {
          valid: false,
          message: 'Please select a data type to download'
        };
      }
      return true;
    },

    /**
     * Get step data
     */
    getData: function () {
      var formatInfo = DownloadFormats.getFormat(this.selectedFormat);
      var extension = DownloadFormats.getExtension(this.selectedFormat);
      var baseName = this._userNamed ? this._cleanTyped(this.fileNameNode.value) : '';
      if (!baseName) { baseName = this._defaultBaseName(); }
      return {
        // the file the download is saved as, extension included
        filename: baseName + extension,
        format: this.selectedFormat,
        category: this.selectedCategory,
        formatInfo: formatInfo,
        isFasta: DownloadFormats.isFastaFormat(this.selectedFormat),
        isAccession: DownloadFormats.isAccessionFormat(this.selectedFormat),
        isTable: DownloadFormats.isTableFormat(this.selectedFormat),
        isConfigurable: formatInfo && formatInfo.configurable
      };
    },

    /**
     * Reset the step
     */
    reset: function () {
      this.inherited(arguments);
      this.selectedFormat = null;
      this.selectedCategory = null;
      this._userNamed = false;
      this.fileNameNode.value = '';
      this.fileExtNode.textContent = '';
      domClass.add(this.fileNameResetNode, 'dijitHidden');

      // Clear selection UI
      query('.formatOption', this.categoriesNode).forEach(function (node) {
        domClass.remove(node, 'selected');
        var radio = node.querySelector('input[type="radio"]');
        if (radio) radio.checked = false;
      });
    },

    /**
     * Cleanup event handlers
     */
    _cleanupHandlers: function () {
      this._formatHandlers.forEach(function (h) {
        h.remove();
      });
      this._formatHandlers = [];
    },

    /**
     * Destroy
     */
    destroy: function () {
      this._cleanupHandlers();
      this.inherited(arguments);
    }
  });
});
