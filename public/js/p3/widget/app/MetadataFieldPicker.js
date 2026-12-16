/**
 * The tree forms' metadata picker (Gene/Protein, Bacterial and Viral Genome
 * Tree): Available Fields on the left, Selected Fields on the right, with
 * add / remove / move up / move down buttons between them, as in the
 * download wizard's Description Fields.
 *
 * Available lists the form's common fields first, then every genome field
 * under its section (General Info, Taxonomy, ...). A field already selected
 * is left out of Available. Click picks a row; double-click moves it across.
 *
 * get('value') is the selected field names in order. The form sets its
 * lists with configure(commonFields, defaults); reset() restores defaults.
 *
 * Statically loaded by the tree forms, so ES5 (see CLAUDE.md, Closure).
 */
define([
  'dojo/_base/declare', 'dojo/_base/lang', 'dojo/on', 'dojo/dom-construct', 'dojo/dom-class',
  'dijit/_WidgetBase', 'dijit/_TemplatedMixin', '../AdvancedSearchFields'
], function (
  declare, lang, on, domConstruct, domClass,
  _WidgetBase, _TemplatedMixin, AdvancedSearchFields
) {

  // Words that read better in capitals or a set form than in title case.
  var WORDS = {
    id: 'ID',
    ids: 'IDs',
    gc: 'GC',
    mlst: 'MLST',
    sra: 'SRA',
    us: 'US',
    db: 'DB',
    l50: 'L50',
    n50: 'N50',
    h1: 'H1',
    h3: 'H3',
    h5: 'H5',
    ph1n1: 'pH1N1',
    checkm: 'CheckM',
    pdb: 'PDB',
    uniprotkb: 'UniProtKB',
    refseq: 'RefSeq',
    brc: 'BRC'
  };

  function labelFromField(field) {
    return field.replace(/_dr$/, '').split('_').map(function (w) {
      return WORDS[w] || (w.charAt(0).toUpperCase() + w.slice(1));
    }).join(' ');
  }

  // The genome fields, by section, from the advanced search's list.
  function genomeSections() {
    var sections = [];
    var current = null;
    var seen = {};
    (AdvancedSearchFields.genome || []).forEach(function (obj) {
      var name = obj.field;
      var heading = /^-+\s*(.*?)\s*-+$/.exec(name);
      if (heading) {
        current = { title: heading[1], fields: [] };
        sections.push(current);
      } else if (current && !seen[name]) {
        // The list repeats a few fields after the last section; once is enough.
        seen[name] = true;
        current.fields.push(name);
      }
    });
    return sections;
  }

  return declare([_WidgetBase, _TemplatedMixin], {
    baseClass: 'metadataFieldPicker',
    templateString: '<div>'
      + '<div class="mfpColumn">'
        + '<label class="paramlabel">Available Fields</label>'
        + '<input type="text" class="mfpFilter" placeholder="Filter fields..." aria-label="Filter available fields" data-dojo-attach-point="filterNode">'
        + '<div class="mfpList" data-dojo-attach-point="availableNode"></div>'
      + '</div>'
      + '<div class="mfpButtons">'
        + '<button type="button" class="mfpBtn mfpRight" title="Add to Selected Fields" data-dojo-attach-point="addBtn"></button>'
        + '<button type="button" class="mfpBtn mfpLeft" title="Remove from Selected Fields" data-dojo-attach-point="removeBtn"></button>'
        + '<button type="button" class="mfpBtn mfpUp" title="Move up" data-dojo-attach-point="upBtn"></button>'
        + '<button type="button" class="mfpBtn mfpDown" title="Move down" data-dojo-attach-point="downBtn"></button>'
      + '</div>'
      + '<div class="mfpColumn">'
        + '<label class="paramlabel">Selected Fields</label>'
        + '<div class="mfpList mfpSelected" data-dojo-attach-point="selectedNode"></div>'
      + '</div>'
    + '</div>',

    postMixInProperties: function () {
      this.inherited(arguments);
      this.commonFields = [];
      this.defaults = [];
      this.selected = [];
      this.labels = {};
      this.highlight = null; // { list: 'available'|'selected', field: name }
    },

    postCreate: function () {
      this.inherited(arguments);
      this.own(
        on(this.filterNode, 'input', lang.hitch(this, '_renderAvailable')),
        on(this.addBtn, 'click', lang.hitch(this, 'addHighlighted')),
        on(this.removeBtn, 'click', lang.hitch(this, 'removeHighlighted')),
        on(this.upBtn, 'click', lang.hitch(this, 'move', -1)),
        on(this.downBtn, 'click', lang.hitch(this, 'move', 1))
      );
      this.sections = genomeSections();
      this._render();
    },

    // commonFields: [{ label, value }]; defaults: field names, in order.
    configure: function (commonFields, defaults) {
      this.commonFields = commonFields || [];
      this.defaults = (defaults || []).slice();
      this.commonFields.forEach(function (f) {
        this.labels[f.value] = f.label;
      }, this);
      this.reset();
    },

    reset: function () {
      this.selected = this.defaults.slice();
      this.highlight = null;
      if (this.filterNode) {
        this.filterNode.value = '';
      }
      this._render();
    },

    _getValueAttr: function () {
      return this.selected.slice();
    },

    labelFor: function (field) {
      return this.labels[field] || labelFromField(field);
    },

    addHighlighted: function () {
      if (this.highlight && this.highlight.list === 'available') {
        this._add(this.highlight.field);
      }
    },

    removeHighlighted: function () {
      if (this.highlight && this.highlight.list === 'selected') {
        this._remove(this.highlight.field);
      }
    },

    move: function (step) {
      if (!this.highlight || this.highlight.list !== 'selected') {
        return;
      }
      var i = this.selected.indexOf(this.highlight.field);
      var j = i + step;
      if (i < 0 || j < 0 || j >= this.selected.length) {
        return;
      }
      this.selected.splice(i, 1);
      this.selected.splice(j, 0, this.highlight.field);
      this._render();
    },

    _add: function (field) {
      if (this.selected.indexOf(field) < 0) {
        this.selected.push(field);
      }
      // Picked in Selected, ready to move up or down.
      this.highlight = { list: 'selected', field: field };
      this._render();
      this.emit('change', {});
    },

    _remove: function (field) {
      var i = this.selected.indexOf(field);
      if (i >= 0) {
        this.selected.splice(i, 1);
      }
      this.highlight = null;
      this._render();
      this.emit('change', {});
    },

    _render: function () {
      if (!this.availableNode) {
        return;
      }
      this._renderAvailable();
      this._renderSelected();
    },

    _item: function (field, list, parent) {
      var node = domConstruct.create('div', {
        'class': 'mfpItem',
        textContent: this.labelFor(field),
        title: field
      }, parent);
      if (this.highlight && this.highlight.list === list && this.highlight.field === field) {
        domClass.add(node, 'mfpPicked');
      }
      on(node, 'click', lang.hitch(this, function () {
        this.highlight = { list: list, field: field };
        this._render();
      }));
      on(node, 'dblclick', lang.hitch(this, list === 'available' ? '_add' : '_remove', field));
      return node;
    },

    _renderAvailable: function () {
      var filter = (this.filterNode.value || '').trim().toLowerCase();
      var shown = {};
      var any = false;
      domConstruct.empty(this.availableNode);

      var group = function (title, fields) {
        var keep = fields.filter(function (f) {
          if (shown[f] || this.selected.indexOf(f) >= 0) {
            return false;
          }
          return !filter || this.labelFor(f).toLowerCase().indexOf(filter) >= 0
            || f.toLowerCase().indexOf(filter) >= 0;
        }, this);
        if (!keep.length) {
          return;
        }
        domConstruct.create('div', { 'class': 'mfpHeading', textContent: title }, this.availableNode);
        keep.forEach(function (f) {
          shown[f] = true;
          any = true;
          this._item(f, 'available', this.availableNode);
        }, this);
      };

      group.call(this, 'Common Fields', this.commonFields.map(function (f) { return f.value; }));
      this.sections.forEach(function (s) {
        group.call(this, s.title, s.fields);
      }, this);

      if (!any) {
        domConstruct.create('div', {
          'class': 'mfpEmpty',
          textContent: filter ? 'No field matches that filter.' : 'Every field is selected.'
        }, this.availableNode);
      }
      this._updateButtons();
    },

    _renderSelected: function () {
      domConstruct.empty(this.selectedNode);
      this.selected.forEach(function (f) {
        this._item(f, 'selected', this.selectedNode);
      }, this);
      if (!this.selected.length) {
        domConstruct.create('div', { 'class': 'mfpEmpty', textContent: 'No fields selected.' }, this.selectedNode);
      }
      this._updateButtons();
    },

    _updateButtons: function () {
      var h = this.highlight;
      var inSel = h && h.list === 'selected';
      var i = inSel ? this.selected.indexOf(h.field) : -1;
      this.addBtn.disabled = !(h && h.list === 'available');
      this.removeBtn.disabled = !inSel;
      this.upBtn.disabled = !(inSel && i > 0);
      this.downBtn.disabled = !(inSel && i >= 0 && i < this.selected.length - 1);
    }
  });
});
