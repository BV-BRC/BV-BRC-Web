define([
  'dojo/_base/declare',
  'dojo/dom-construct',
  'dijit/layout/ContentPane',
  './Base', '../TabContainer'
], function (
  declare,
  domConstruct,
  ContentPane,
  ViewerBase, TabContainer
) {
  return declare([ViewerBase], {
    query: null,
    defaultTab: 'overview',
    perspectiveLabel: 'BasePerspective Perspective',
    perspectiveIconClass: 'icon-info',
    onSetState: function (attr, oldState, state) {
      if (!state) {
        return;
      }

      if (!state.hashParams) {
        if (oldState.hashParams && oldState.hashParams.view_tab) {
          state.hashParams = { view_tab: oldState.hashParams.view_tab };
        } else {
          state.hashParams = { view_tab: this.defaultTab };
        }
      }
      // console.log("    Check for Hash Params: ", state.hashParams);
      if (state.hashParams) {
        if (!state.hashParams.view_tab) {
          state.hashParams.view_tab = this.defaultTab;
        }

        // console.log("Looking for Active Tab: ", state.hashParams.view_tab);

        if (this[state.hashParams.view_tab]) {
          var vt = this[state.hashParams.view_tab];
          // console.log("Found View Tab")
          vt.set('visible', true);
          // console.log("Select View Tab")
          this.viewer.selectChild(vt);
        } else {
          console.log('No view-tab supplied in State Object');
        }
      }
    },

    setActivePanelState: function () {
    },

    postCreate: function () {
      this.inherited(arguments);
      this.viewHeader = new ContentPane({
        content: '',
        'class': 'breadcrumb',
        region: 'top'
      });

      var headerContent = domConstruct.create('div', { 'class': 'PerspectiveHeader' });
      domConstruct.place(headerContent, this.viewHeader.containerNode, 'last');

      domConstruct.create('i', { 'class': 'fa PerspectiveIcon ' + this.perspectiveIconClass }, headerContent);

      domConstruct.create('div', {
        'class': 'PerspectiveType',
        innerHTML: this.perspectiveLabel
      }, headerContent);

      this.queryNode = domConstruct.create('span', { 'class': 'PerspectiveQuery' }, headerContent);

      this.totalCountNode = domConstruct.create('span', {
        'class': 'PerspectiveTotalCount',
        innerHTML: '( loading... )'
      }, headerContent);

      this.viewer = new TabContainer({
        region: 'center'
      });

      this.addChild(this.viewHeader);
      this.addChild(this.viewer);

      // The header is laid out once, when it holds a loading message, but its
      // height changes when the breadcrumb arrives and whenever the width makes
      // it wrap. On a phone it grows from two lines to four and the tab strip,
      // positioned for the short one, covered the rest. Lay out again when it
      // changes.
      if (typeof ResizeObserver !== 'undefined') {
        var self = this;
        var lastHeight = 0;
        this._headerObserver = new ResizeObserver(function () {
          var height = headerContent.offsetHeight;
          if (height && height !== lastHeight) {
            lastHeight = height;
            self.resize();
          }
        });
        this._headerObserver.observe(headerContent);
      }
      // One scrollable line on a short screen (see p3.css): show its end, where
      // the current item is, not the root of the taxonomy. The path arrives after
      // the first layout and does not always change the header's height.
      if (typeof MutationObserver !== 'undefined') {
        this._pathObserver = new MutationObserver(function () {
          headerContent.scrollLeft = headerContent.scrollWidth;
        });
        this._pathObserver.observe(headerContent, { childList: true, subtree: true, characterData: true });
      }
    },

    destroy: function () {
      if (this._headerObserver) {
        this._headerObserver.disconnect();
        this._headerObserver = null;
      }
      if (this._pathObserver) {
        this._pathObserver.disconnect();
        this._pathObserver = null;
      }
      this.inherited(arguments);
    }
  });
});
