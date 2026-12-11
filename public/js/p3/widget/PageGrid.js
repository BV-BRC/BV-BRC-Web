define([
  'dojo/_base/declare', 'dgrid/Grid', 'dojo/store/JsonRest', 'dgrid/extensions/DijitRegistry', 'dgrid/extensions/Pagination',
  'dgrid/Keyboard', 'dgrid/Selection', './formatter', 'dgrid/extensions/ColumnResizer', './ColumnHider',
  'dgrid/extensions/DnD', 'dojo/dnd/Source', 'dojo/_base/Deferred', 'dojo/aspect', 'dojo/_base/lang', '../util/PathJoin',
  'dgrid/extensions/ColumnReorder', 'dojo/on', 'dojo/has', 'dojo/has!touch?./util/touch', './Confirmation','./GridCopyToClipboard', '../auth/authHeaders',
  'dgrid/OnDemandGrid', '../store/cursorPaging', './scrollStatus', '../util/rowNumberColumn'
], function (
  declare, Grid, Store, DijitRegistry, Pagination,
  Keyboard, Selection, formatter, ColumnResizer,
  ColumnHider, DnD, DnDSource,
  Deferred, aspect, lang, PathJoin,
  ColumnReorder, on, has, touchUtil, Confirmation,GridCopyToClipboard,
  authHeader,
  OnDemandGrid, cursorPaging, scrollStatus, rowNumberColumn) {

  // Phone layout (see _updateMinWidth): room for each data column, and for the
  // two narrow ones every list grid has.
  var MIN_COLUMN_PX = 110;
  var CHECKBOX_COLUMN_PX = 30;
  var ROW_NUMBER_COLUMN_PX = 44;

  var ctrlEquiv = has('mac') ? 'metaKey' : 'ctrlKey';
  // var hasUserSelect = has('css-user-select');
  var hasPointer = has('pointer');
  var hasMSPointer = hasPointer && hasPointer.slice(0, 2) === 'MS';
  // var downType = hasPointer ? hasPointer + (hasMSPointer ? 'Down' : 'down') : 'mousedown';
  var upType = hasPointer ? hasPointer + (hasMSPointer ? 'Up' : 'up') : 'mouseup';

  function byId(id) {
    return document.getElementById(id);
  }

  var mixins = [ColumnReorder, ColumnHider, Keyboard, ColumnResizer, DijitRegistry, Selection, GridCopyToClipboard];

  var body = {
    constructor: function () {
      this.dndParams.creator = lang.hitch(this, function (item, hint) {
        // console.log("item: ", item, " hint:", hint, "dataType: ", this.dndDataType);
        var avatar = dojo.create('div', { innerHTML: item.organism_name || item.ncbi_taxon_id || item.id });
        avatar.data = item;
        if (hint == 'avatar') {
          // create your avatar if you want
        }
        return { node: avatar, data: item, type: this.dndDataType };
      });
    },
    store: null,
    selectionMode: 'extended',
    allowTextSelection: false,
    allowSelectAll: true,
    deselectOnRefresh: false,
    rowsPerPage: 200,
    minRowsPerPage: 25,
    bufferRows: 100,
    maxRowsPerPage: 200,
    pagingDelay: 250,
    maxSelectAll: 10000,
    noDataMessage: 'No results found.',
    farOffRemoval: 2000,
    selectAllFields: [],
    keepScrollPosition: true,
    rowHeight: 24,
    loadingMessage: 'Loading...',
    primaryKey: 'id',
    dndDataType: 'genome',
    dndParams: {
      accept: 'none',
      selfAccept: false,
      copyOnly: true
    },

    // On a phone, columns keep a readable width and the grid scrolls sideways,
    // instead of every visible column being squeezed into the screen width (a
    // 393px iPhone showed "Brucella anth" for a genome name). The grid's tables
    // are table-layout: fixed, so a minimum width on them scales every column
    // up together; p3.css applies it under max-width: 768px, from the
    // --p3-grid-min-width this sets from the number of visible columns.
    // Columns the user hides or shows change the count, so it is recomputed
    // whenever the grid resizes or renders.
    _updateMinWidth: function () {
      if (!this.domNode || !this.domNode.style) return;
      var fixed = 0;
      var data = 0;
      var columns = this.columns || {};
      Object.keys(columns).forEach(function (key) {
        var col = columns[key];
        if (!col || col.hidden) return;
        if (key === 'Selection Checkboxes') fixed += CHECKBOX_COLUMN_PX;
        else if (key === rowNumberColumn.KEY) fixed += ROW_NUMBER_COLUMN_PX;
        else data++;
      });
      this.domNode.style.setProperty('--p3-grid-min-width', (fixed + data * MIN_COLUMN_PX) + 'px');
    },

    // Show when rows are being fetched. dgrid itself puts a .dgrid-loading
    // node in the content while any query it is waiting on is in flight --
    // the first load, each infinite-scroll page, a page change -- and removes
    // it when the rows arrive, so watching for that node needs no hook into
    // the store. While it is there the grid gets .dgrid-busy (a progress
    // cursor; p3.css) and the scrolling footer says "loading more".
    // Joined grids make this matter: a cursor page there takes 4-7 s.
    _watchLoading: function () {
      if (typeof MutationObserver === 'undefined' || !this.contentNode) return;
      var grid = this;
      var update = function () {
        var loading = false;
        for (var n = grid.contentNode.firstChild; n; n = n.nextSibling) {
          if (n.nodeType === 1 && n.classList.contains('dgrid-loading')) { loading = true; break; }
        }
        if (loading === !!grid._loading) return;
        grid._loading = loading;
        grid.domNode.classList.toggle('dgrid-busy', loading);
        if (grid._updateScrollStatus) grid._updateScrollStatus();
      };
      var observer = new MutationObserver(update);
      observer.observe(this.contentNode, { childList: true });
      // dgrid removes everything in _listeners when the grid is destroyed.
      this._listeners.push({ remove: function () { observer.disconnect(); } });
      update();
    },

    // The optional "#" column (showRowNumbers; see util/rowNumberColumn),
    // added to whatever columns the grid is given, at creation or later.
    postMixInProperties: function () {
      this.inherited(arguments);
      this._showRowNumbers = rowNumberColumn.isEnabled(window.App);
      if (this._showRowNumbers) {
        this.columns = rowNumberColumn.withRowNumbers(this.columns);
      }
    },
    _setColumns: function (columns) {
      if (this._showRowNumbers) {
        columns = rowNumberColumn.withRowNumbers(columns);
      }
      this.inherited(arguments, [columns]);
    },
    insertRow: function () {
      var row = this.inherited(arguments);
      if (this._showRowNumbers && row) {
        var cell = row.querySelector('.field-' + rowNumberColumn.FIELD);
        if (cell) { cell.textContent = rowNumberColumn.label(row.rowIndex); }
      }
      return row;
    },
    // Rows are built in a detached fragment, so they can only be measured once
    // renderArray has put them in the page.
    renderArray: function () {
      var rows = this.inherited(arguments);
      if (this._showRowNumbers) {
        var grid = this;
        Deferred.when(rows, function () {
          grid._sizeRowNumberColumn(grid.contentNode.querySelector('.dgrid-row .field-' + rowNumberColumn.FIELD));
        });
      }
      return rows;
    },
    // Keep the "#" column exactly as wide as the result's largest number:
    // measured in a real cell, because dgrid's header and body are separate
    // tables with different font sizes, so a width in ch would not line up.
    // Re-measured only when the total gains or loses a digit.
    _sizeRowNumberColumn: function (cell) {
      var total = this.totalRows || this._total;
      if (!total || !cell || !cell.ownerDocument) return;
      var widest = rowNumberColumn.widestLabel(total);
      if (widest === this._rowNumberWidest) return;
      var probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap';
      probe.textContent = widest;
      cell.appendChild(probe);
      var textWidth = probe.getBoundingClientRect().width;
      cell.removeChild(probe);
      if (!textWidth) return; // not laid out yet; the next row will try again
      var style = window.getComputedStyle(cell);
      var padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
        + (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.borderRightWidth) || 0);
      if (this._rowNumberRule) this._rowNumberRule.remove();
      this._rowNumberRule = this.styleColumn(rowNumberColumn.KEY,
        'width: ' + Math.ceil(textWidth + padding + 1) + 'px;');
      this._rowNumberWidest = widest;
    },
    selectedData: {},

    row: function (target) {
      // summary:
      // Get the row object by id, object, node, or event
      var id;

      if (target instanceof this._Row) {
        return target;
      } // no-op; already a row

      if (target.target && target.target.nodeType) {
        // event
        target = target.target;
      }
      if (target.nodeType) {
        var object;
        do {
          var rowId = target.id;
          if ((object = this._rowIdToObject[rowId])) {
            return new this._Row(rowId.substring(this.id.length + 5), object, target);
          }
          target = target.parentNode;
        } while (target && target != this.domNode);
        return;
      }
      if (typeof target == 'object') {
        // assume target represents a store item
        if (this.store) {
          // console.log("Target Object: ", target);
          // console.log(" Store: ", this.store);
          id = this.store.getIdentity(target);
        } else {
          // console.log("target: ", target, " this: ", this);
          id = target;
          target = this._rowIdToObject[this.id + '-row-' + target[this.idProperty]];
        }
      } else {
        // assume target is a row ID
        id = target;
        target = this._rowIdToObject[this.id + '-row-' + id];
      }
      return new this._Row(id, target, byId(this.id + '-row-' + id));
    },

    _setApiServer: function (server, token) {
      // console.log("_setapiServerAttr: ", server);
      this.apiServer = server;
      var t = token || this.apiToken || '';
      this.set('store', this.createStore(this.dataModel, this.primaryKey, t), this.buildQuery());
    },

    apiToken: '',
    _setTotalRows: function (rows) {
      // console.log("this.id:", this.id, "_setTotalRows()");
      if (rows) {
        this.totalRows = rows;
        // The total often arrives after the first rows: size the "#" column now.
        if (this._showRowNumbers && this.contentNode) {
          this._sizeRowNumberColumn(this.contentNode.querySelector('.dgrid-row .field-' + rowNumberColumn.FIELD));
        }
        // console.log("Total Rows: ", rows);
        if (this.controlButton) {
          // console.log("this.controlButton: ", this.controlButton);
          if (!this._originalTitle) {
            this._originalTitle = this.controlButton.get('label');
          }
          this.controlButton.set('label', this._originalTitle + ' (' + rows + ')');
          // console.log(this.controlButton);
        }
      }
    },

    startup: function () {
      if (this._started) {
        return;
      }
      var _self = this;
      // console.log("this.hiderToggleNode: ", this.hiderToggleNode);
      // add hint for the show/hide column button
      this.hiderToggleNode.title = 'Click to show or hide columns';

      aspect.before(_self, 'renderArray', function (results) {
        Deferred.when(results.total, function (x) {
          _self.set('totalRows', x);
        });
      });

      if (this.copyToClipboard){
        this.on('keydown', lang.hitch(this, function (evt) {
          // console.log("onKeyPress", evt)
          if ((evt.key=="c" || evt.key=="C") && (evt.ctrlKey||evt.metaKey)){
            this._setCopying=true
          }
        }))

        this.on('keyup', lang.hitch(this, function (evt) {
          console.log("onKeyPress", evt)
          if (this._setCopying){
            this.copyToClipboard(true)
            this._setCopying=false
          }
        }))
      }

      if (!this.store && this.dataModel) {
        this.store = this.createStore(this.dataModel, this.primaryKey);
      }

      // Filter the sort options to only include valid grid columns
      if (this.queryOptions && this.queryOptions.sort && this.columns) {
        this.queryOptions.sort = this.queryOptions.sort.filter(sort => sort.attribute in this.columns);
      }

      // Marks and cached pages in a cursor-paging store are only good until
      // the grid next refreshes (new query, new sort, or an explicit refresh):
      // the cursor positions stay valid but the rows behind them may not.
      aspect.before(_self, 'refresh', function () {
        if (_self.store && _self.store.resetCursor) {
          _self.store.resetCursor();
        }
      });

      this.inherited(arguments);

      // Infinite scroll only: stop the browser "helping" with the scroll
      // position. With the viewport inside the unloaded space below the last
      // row, that space is the scroll anchor, so every page of rows inserted
      // above it makes the browser shift scrollTop down by the same height --
      // which lands the viewport back in the unloaded space and triggers the
      // next load, forever (141,000 px in three seconds from one End key).
      // dgrid manages its own scroll position, so there is nothing to anchor.
      if (this.scrolling && this.bodyNode) {
        this.bodyNode.style.overflowAnchor = 'none';
        this._initScrollStatus();
      }
      this._watchLoading();
      this.domNode.classList.add('p3-grid-hscroll');
      this._updateMinWidth();
      // after-advice's return value REPLACES the method's: hand the result back.
      var grid = this;
      ['resize', 'renderArray'].forEach(function (method) {
        aspect.after(grid, method, function (result) {
          grid._updateMinWidth();
          return result;
        });
      });
      this._started = true;

    },



    createStore: function (dataModel, pk, token) {
      // console.log("Create Store for ", dataModel, " at ", this.apiServer, " TOKEN: ", token);
      var store = new Store({
        target: PathJoin((this.apiServer ? (this.apiServer) : ''), dataModel) + '/',
        idProperty: pk,
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'X-Requested-With': null,
          Authorization: authHeader('api', token)
        }
      });
      // console.log("store: ", store);
      return store;
    },

    _selectAll: function () {
      var query = this.query;

      console.log('_sort: ', this._sortOptions, this);
      var fields = [this.primaryKey];
      var query = query + '&limit(' + this.maxSelectAll + ')';
      var sort = this.get('sort');
      console.log(' get sort: ', sort, 'QueryOPtions.sort: ', this.queryOptions.sort);
      if ((!sort || (sort && sort.length < 1)) && this.queryOptions && this.queryOptions.sort) {
        sort = this.queryOptions.sort;
      }

      sort = sort.map(function (s) {
        return (s.descending ? '-' : '+' ) + s.attribute;
      });
      query = query + '&sort(' + sort.join(',') + ')';

      query = query + '&select(' + fields.concat(this.selectAllFields || []).join(',') + ')';

      var _self = this;
      if (this.totalRows > this.maxSelectAll) {
        new Confirmation({
          content: 'This table exceeds the maximum selectable size of ' + this.maxSelectAll + ' rows.  Only the first ' + this.maxSelectAll + ' will be selected',
          cancelLabel: false
        }).show();
      }
      return this.store.query(query).then(function (results) {
        // console.log('_selectAll results: ', results);
        _self._unloadedData = {};

        return results.map(function (obj) {
          _self._unloadedData[obj[_self.primaryKey]] = obj;
          return obj[_self.primaryKey];
        });
      });
    },

    fullSelectAll: true,

    selectAll: function () {
      // console.log("FullSelectAll? ", this.fullSelectAll);
      if (this.fullSelectAll) {
        var _self = this;
        if (this._selectAll) {
          this._selectAll().then(function (ids) {
            // console.log("ids: ", ids)
            _self._all = true;
            _self.selection = {};

            // console.log("Select " + ids.length + " Items");
            ids.forEach(function (id) {

              _self._select(id, null, true);
            });
            // console.log("Call _fireSelectionEvents");
            _self._fireSelectionEvents();
          });
        }
      } else {
        this.allSelected = true;
        this.selection = {}; // we do this to clear out pages from previous sorts
        for (var i in this._rowIdToObject) {
          // guard-for-in
          if (Object.prototype.hasOwnProperty.call(this._rowIdToObject, i)) {
            var row = this.row(this._rowIdToObject[i]);
            this._select(row.id, null, true);
          }
        }
        this._fireSelectionEvents();
      }
    },

    _initSelectionEvents: function () {
      // summary:
      // Performs first-time hookup of event handlers containing logic
      // required for selection to operate.

      var grid = this,
        contentNode = this.contentNode,
        selector = this.selectionDelegate;

      this._selectionEventQueues = {
        deselect: [],
        select: []
      };

      if (has('touch') && !has('pointer') && this.selectionTouchEvents) {
        // Listen for taps, and also for mouse/keyboard, making sure not
        // to trigger both for the same interaction
        on(contentNode, touchUtil.selector(selector, this.selectionTouchEvents), function (evt) {
          grid._handleSelect(evt, this);
          grid._ignoreMouseSelect = this;
        });
        on(contentNode, on.selector(selector, this.selectionEvents), function (event) {
          if (grid._ignoreMouseSelect !== this) {
            grid._handleSelect(event, this);
          } else if (event.type === upType) {
            grid._ignoreMouseSelect = null;
          }
        });
      } else {
        // Listen for mouse/keyboard actions that should cause selections
        on(contentNode, on.selector(selector, this.selectionEvents), function (event) {
          grid._handleSelect(event, this);
        });
      }

      // Also hook up spacebar (for ctrl+space)
      if (this.addKeyHandler) {
        this.addKeyHandler(32, function (event) {
          grid._handleSelect(event, event.target);
        });
      }

      // If allowSelectAll is true, bind ctrl/cmd+A to (de)select all rows,
      // unless the event was received from an editor component.
      // (Handler further checks against _allowSelectAll, which may be updated
      // if selectionMode is changed post-init.)
      if (this.allowSelectAll) {
        this.on('keydown', function (event) {
          if (event[ctrlEquiv] && event.keyCode == 65 && !/\bdgrid-input\b/.test(event.target.className)) {
            event.preventDefault();
            if (grid.selection && Object.keys(grid.selection).length > 0) {
              console.log('ClearSelection()');
              grid.clearSelection();
            } else {
              console.log('selectAll()');
              grid.selectAll();
            }
          }
        });
      }

      // Update aspects if there is a store change
      if (this._setStore) {
        aspect.after(this, '_setStore', function () {
          grid._updateDeselectionAspect();
        });
      }
      this._updateDeselectionAspect();
    }

  };

  // Numbered pages. What every PageGrid consumer gets, and the only variant for
  // grids over an in-memory store or that drive the pager themselves
  // (JobsGrid / JobManager use gotoPage and _currentPage).
  var PageGrid = declare([Grid, Pagination].concat(mixins), body);

  /**
   * Infinite scroll over Solr cursor pages (see PLAN-cursor-infinite-scroll.md).
   *
   * dgrid's OnDemandGrid sizes its scroll area from the full row count, which
   * would let the thumb land anywhere in 17 million rows and demand an offset
   * there. maxEmptySpace caps the unloaded space below the last row instead,
   * so the scroll area only extends a little past what is loaded: reach the
   * bottom, a page arrives, the area grows. Every fetch is then the next
   * cursor page or a replay of a mark already recorded -- never an offset.
   *
   * Keep the cap below bufferRows * rowHeight (~2,350 px). OnDemandList
   * decides where to load from how far the viewport top sits past the
   * unloaded node, less requestBuffer; if the scroll area can extend further
   * than that, End or a thumb drag makes dgrid load a page FURTHER on than the
   * next one, leaving a gap. At or below it dgrid's requests are always
   * contiguous (measured: start=200, 400, 600, ...). 1,000 px leaves margin
   * for any row height from ~10 px up.
   *
   * The cap alone is not enough: see overflow-anchor in startup().
   *
   * Second invariant, also found by driving it: farOffRemoval must be at least
   * bufferRows * rowHeight. dgrid REQUESTS rows up to requestBuffer
   * (bufferRows * rowHeight, ~2,350 px) beyond the viewport but TRIMS loaded
   * rows to farOffRemoval beyond it. With a trim distance shorter than the
   * request distance it loads a page, trims it back below what it just decided
   * it needed, loads it again, and never stops: store.query alternated
   * start=170 / start=564 every 72 ms, all served from the page cache, until
   * the tab hung. dgrid's own default bufferRows is 10 (240 px), which is why
   * this never shows up normally. 4,000 keeps a page that has just landed
   * (worst case ~7,000 px from the viewport) from being trimmed at once, since
   * trimming only starts past twice this distance.
   */
  var PAGE_ROWS = 200;
  var scrollingBody = lang.mixin({}, body, {
    scrolling: true,

    // dgrid's OnDemandList never cancels a refresh's query when the next
    // refresh starts, and whatever answer arrives last sets the grid's total
    // (and, if it is zero, inserts "No results"). A tab first shown with its
    // page-load state queries with no filter -- the whole collection -- and
    // then with its real search; the unfiltered answer is the slow one, so it
    // landed last: 75 matching sequences drawn under a total of 287,502,509,
    // and a scroll area sized for it. dgrid's Pagination cancels the previous
    // request; this does the same.
    //
    // Cancelled BEFORE the new refresh starts: dgrid's error handler rejects
    // whichever refresh is current, so cancelling afterwards would fail the
    // new one instead of the old.
    refresh: function () {
      var stale = this._refreshResults;
      this._refreshResults = null;
      if (stale && typeof stale.cancel === 'function') {
        try { stale.cancel(); } catch (e) { /* already settled */ }
      }
      return this.inherited(arguments);
    },
    renderQuery: function (query, options) {
      var results = this.inherited(arguments);
      // Only a refresh's top-level query; nested renders pass a container.
      if (!options || !options.container) {
        this._refreshResults = results;
      }
      return results;
    },
    // The footer says where you are, since the scrollbar cannot (scrollStatus).
    showFooter: true,

    _initScrollStatus: function () {
      var grid = this;
      var pagination = document.createElement('div');
      pagination.className = 'dgrid-pagination';
      var status = document.createElement('div');
      status.className = 'dgrid-status';
      pagination.appendChild(status);
      this.footerNode.appendChild(pagination);
      this._scrollStatusNode = status;
      this._rowsLoaded = 0;
      this._rowsFetched = 0;

      // "loaded" is how far the fetches have reached, not how many rows are in
      // the DOM: rows far from the viewport are trimmed (farOffRemoval) but
      // stay fetched and cached.
      // renderArray returns a promise for the rows when the results are a
      // promise, and OnDemandList sets _total only after that resolves -- so
      // read both a turn later, not here.
      aspect.after(this, 'renderArray', function (rows) {
        Deferred.when(rows, function (trs) {
          (trs || []).forEach(function (row) {
            if (row && typeof row.rowIndex === 'number' && row.rowIndex + 1 > grid._rowsLoaded) {
              grid._rowsLoaded = row.rowIndex + 1;
            }
          });
          setTimeout(function () { grid._updateScrollStatus(); }, 0);
        });
        return rows;
      });
      // The store's own count of rows fetched (cursor path: results.fetched).
      // With cursorPageRows above the grid's 200-row chunks, a request brings
      // more rows than dgrid draws at once; counting only drawn rows made
      // "loaded" climb in steps of 200 even though 1,000 had arrived.
      aspect.before(this, 'renderArray', function (results) {
        if (results && results.fetched) {
          Deferred.when(results.fetched, function (n) {
            if (typeof n === 'number' && n > grid._rowsFetched) {
              grid._rowsFetched = n;
              grid._updateScrollStatus();
            }
          }, function () { /* cancelled or failed: the rows path reports it */ });
        }
      });
      aspect.before(this, 'refresh', function () {
        grid._rowsLoaded = 0;
        grid._rowsFetched = 0;
      });
      aspect.after(this, 'refresh', function (result) {
        Deferred.when(result, function () { grid._updateScrollStatus(); });
        return result;
      });

      var pending = false;
      // dgrid removes everything in _listeners when the grid is destroyed.
      this._listeners.push(on(this.bodyNode, 'scroll', function () {
        if (pending) return;
        pending = true;
        window.requestAnimationFrame(function () {
          pending = false;
          grid._updateScrollStatus();
        });
      }));
    },

    _updateScrollStatus: function () {
      if (!this._scrollStatusNode) return;
      var scroller = this.bodyNode;
      var box = scroller.getBoundingClientRect();
      var rows = [];
      Array.prototype.forEach.call(this.contentNode.querySelectorAll('.dgrid-row'), function (node) {
        var rect = node.getBoundingClientRect();
        rows.push({ index: node.rowIndex, top: rect.top - box.top + scroller.scrollTop, height: rect.height });
      });
      var total = typeof this._total === 'number' ? this._total : this.totalRows;
      var range = scrollStatus.visibleRange(rows, scroller.scrollTop, scroller.clientHeight);
      // "loaded" is what the hooks in _initScrollStatus counted, but a grid
      // whose first rows render before those hooks are installed (a fast or
      // cached first page) never counts them: "Rows 1-7 of 7 · 0 loaded". The
      // rows in the page are a floor that needs no hook.
      var drawn = rows.reduce(function (n, r) { return typeof r.index === 'number' && r.index + 1 > n ? r.index + 1 : n; }, 0);
      var loaded = Math.max(this._rowsLoaded, this._rowsFetched || 0, drawn);
      this._scrollStatusNode.textContent = scrollStatus.statusText(range, total, loaded, this._loading);
      this._scrollStatusNode.classList.toggle('loading', !!this._loading);
      // Fetching with no rows on screen (a jump past the loaded rows): the strip
      // under the last row is out of view, so show the wait over the grid.
      this.domNode.classList.toggle('dgrid-waiting', !!this._loading && !range);
    },

    minRowsPerPage: PAGE_ROWS,
    maxRowsPerPage: PAGE_ROWS,
    maxEmptySpace: 1000,
    farOffRemoval: 4000,
    // The shared body sets keepScrollPosition: true, which numbered pages never
    // read. OnDemandList does: after a re-sort or a new filter it would restore
    // the old offset (79,000 px down a list that no longer contains those rows,
    // clamped to the bottom of the first page). A pager went back to page 1;
    // so does this. An explicit refresh({ keepScrollPosition: true }) still wins.
    keepScrollPosition: false,
    // Request while the user scrolls, not after they stop: the default
    // 'debounce' fires nothing until scrolling ends, which defeats prefetch.
    pagingMethod: 'throttleDelayed',
    // How far ahead of the viewport a page is requested: 2,400 px, comfortably
    // more than a 1.5 s cursor fetch at a brisk scroll. Keep maxEmptySpace
    // below this (see above).
    bufferRows: 100
  });
  PageGrid.Scrolling = declare([OnDemandGrid].concat(mixins), scrollingBody);

  // What an API-backed list grid extends: scrolling when useCursorPaging is
  // on, numbered pages otherwise. Chosen when this module is first required.
  PageGrid.Auto = cursorPaging.isEnabled() ? PageGrid.Scrolling : PageGrid;

  return PageGrid;
});
