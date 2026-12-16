define([
  'dojo/_base/declare', 'dojo/_base/lang',
  'dijit/_WidgetBase', 'dijit/_TemplatedMixin', 'dijit/_WidgetsInTemplateMixin',
  'dojo/on', 'dojo/dom-construct', 'dojo/topic',
  'dijit/popup',
  'p3/util/rqlValue',
  '../AdvancedSearchFields', '../AdvancedSearchRowForm'
], function (
  declare, lang,
  WidgetBase, Templated, WidgetsInTemplate,
  on, domConstruct, Topic,
  popup,
  rqlValue,
  AdvancedSearchFields, AdvancedSearchRowForm
) {
  return declare([WidgetBase, Templated, WidgetsInTemplate], {
    templateString: '',
    dataKey: null,
    constructor: function () {
      this._Searches = {}
      this._SearchesIdx = 0
    },
    postCreate: function () {
      this.inherited(arguments)

      if (this.pageTitle) {
        window.document.title = this.pageTitle;
      }

      this.buildSearchPanel()
    },
    buildSearchPanel: function () {
      const searchableFields = AdvancedSearchFields[this.dataKey].filter(ff => ff.search)
      this.fieldSelectOptions = searchableFields.map(ff => {
        const field = ff.field || ff;
	const label = ff.label || field;
        return { id: field, label: label.replace(/_/g, ' '), value: field }
      })

      this.fieldTypes = {}
      searchableFields.forEach((ff) => {
        this.fieldTypes[ff.field] = ff.type
      })

      // initial
      this.createAdvancedSearchRow(null, true)
    },
    createAdvancedSearchRow: function (_evt, isFirst = false) {
      const _row = AdvancedSearchRowForm({
        hideFirstLogicalOp: true,
        logicalOpOptions: [
          { label: 'AND', value: 'AND' },
          { label: 'OR', value: 'OR' },
          { label: 'NOT', value: 'NOT' },
        ],
        columnOptions: this.fieldSelectOptions,
        columnTypes: this.fieldTypes,
        isFirst: isFirst,
        index: this._SearchesIdx
      })
      domConstruct.place(_row.domNode, this.AdvancedSearchPanel, 'last')

      on(_row, 'remove', (evt) => {
        this._Searches[evt.idx].destroyRecursive()
        delete this._Searches[evt.idx]
      })
      on(_row, 'create', lang.hitch(this, 'createAdvancedSearchRow'))
      this._Searches[this._SearchesIdx] = _row
      this._SearchesIdx++;
    },
    buildQuery: function () {
      // customize query
      return this._buildAdvancedQuery().join('&')
    },
    buildFilter: function () {
    },
    buildDefaultColumns: function () {
    },
    _buildAdvancedQuery: function (groupAlternatives = false) {
      const clauses = Object.keys(this._Searches).map((idx) => {
        const col = this._Searches[idx]
        const condition = col.getValues()
        let q;

        if (condition.type === 'str' && condition.value !== '' && (!groupAlternatives || condition.value.trim())) {
          // "is": every word of what was typed, in any order, as before; "is not": the text as one quoted phrase
          q = condition.op === 'NOT'
            ? `ne(${condition.column},${rqlValue(condition.value.trim())})`
            : rqlValue.words(condition.column, condition.value)
        } else if (condition.type === 'numeric' || condition.type === 'decimal') {
          // numeric
          const lowerBound = condition.type === 'numeric' ? parseInt(condition.from) : parseFloat(condition.from);
          const upperBound = condition.type === 'numeric' ? parseInt(condition.to) : parseFloat(condition.to);

          if (!isNaN(lowerBound) && !isNaN(upperBound)) {
            q = `between(${condition.column},${lowerBound},${upperBound})`;
          } else if (!isNaN(lowerBound) && isNaN(upperBound)) {
            q = `between(${condition.column},${lowerBound},*)`
          } else if (isNaN(lowerBound) && !isNaN(upperBound)) {
            q = `between(${condition.column},*,${upperBound})`
          } else {
            // both NaN, skip
            return
          }
          if (condition.op === 'NOT') {
            q = `not(${q})`
          }
        } else if (condition.type === 'date') {
          // Supports partial dates: YYYY, YYYY-MM, or YYYY-MM-DD
          const encodeDateBound = (dateStr, isUpperBound) => {
            if (!dateStr) return '';
            const parts = dateStr.split('-').map(Number);
            const year = parts[0];
            let month, day, hour, min, sec;
            if (isUpperBound) {
              if (parts.length === 1) {
                // YYYY -> Dec 31 end of day
                month = 11; day = 31;
              } else if (parts.length === 2) {
                // YYYY-MM -> last day of that month
                month = parts[1] - 1;
                day = new Date(Date.UTC(year, parts[1], 0)).getUTCDate();
              } else {
                month = parts[1] - 1; day = parts[2];
              }
              hour = 23; min = 59; sec = 59;
            } else {
              if (parts.length === 1) {
                month = 0; day = 1;
              } else if (parts.length === 2) {
                month = parts[1] - 1; day = 1;
              } else {
                month = parts[1] - 1; day = parts[2];
              }
              hour = 0; min = 0; sec = 0;
            }
            return encodeURIComponent(
              new Date(Date.UTC(year, month, day, hour, min, sec)).toISOString()
            );
          };
          const lowerBound = encodeDateBound(condition.from, false);
          const upperBound = encodeDateBound(condition.to, true);

          if (lowerBound && upperBound) {
            q = `between(${condition.column},${lowerBound},${upperBound})`;
          } else if (lowerBound && !upperBound) {
            q = `between(${condition.column},${lowerBound},*)`;
          } else if (!lowerBound && upperBound) {
            q = `between(${condition.column},*,${upperBound})`;
          } else {
            // both bounds are invalid, skip
            return;
          }

          if (condition.op === 'NOT') {
            q = `not(${q})`;
          }
        } else {
          return
        }

        return { op: condition.op, query: q }
      }).filter(Boolean)

      if (!groupAlternatives) {
        return clauses.map(({ op, query }) => op === 'OR' ? `or(${query})` : query)
      }

      // OR joins adjacent affirmative rows. NOT remains a required exclusion.
      const groups = []
      for (const clause of clauses) {
        const previous = groups[groups.length - 1]
        if (clause.op === 'OR' && previous && previous.op !== 'NOT') {
          previous.terms.push(clause.query)
        } else {
          groups.push({ op: clause.op, terms: [clause.query] })
        }
      }
      return groups.map(({ terms }) => terms.length === 1 ? terms[0] : `or(${terms.join(',')})`)
    },
    onSubmit: async function (evt) {
      evt.preventDefault();
      evt.stopPropagation();

      // Close any open calendar popups
      Object.keys(this._Searches).forEach(lang.hitch(this, function (idx) {
        var row = this._Searches[idx];
        if (row._dateFromDialog) {
          popup.close(row._dateFromDialog);
          row._dateFromOpen = false;
        }
        if (row._dateToDialog) {
          popup.close(row._dateToDialog);
          row._dateToOpen = false;
        }
      }));

      const query = this.buildQuery();
      const filter = await this.buildFilter();
      const defaultColumns = this.buildDefaultColumns();

      let url = this.resultUrlBase + query + this.resultUrlHash;
      if (filter) {
        url += '&filter=' + filter;
      }
      if (defaultColumns) {
        url += '&defaultColumns=' + defaultColumns;
      }
      Topic.publish('/navigate', { href: url });
    }
  })
})
