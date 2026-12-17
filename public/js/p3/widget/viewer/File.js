define([
  'dojo/_base/declare', 'dijit/layout/BorderContainer', 'dojo/on', "dojo/_base/lang",
  'dojo/dom-class', 'dijit/layout/ContentPane', 'dojo/dom-construct', 'dojo/dom-style',
  '../formatter', '../../WorkspaceManager', 'dojo/_base/Deferred', 'dojo/dom-attr', 'dojo/_base/array', '../../auth/authHeaders',
  '../../util/subspeciesReport'
], function (
  declare, BorderContainer, on, lang,
  domClass, ContentPane, domConstruct, domStyle,
  formatter, WS, Deferred, domAttr, array,
  authHeader, subspeciesReport) {
  return declare([BorderContainer], {
    baseClass: 'FileViewer',
    disabled: false,
    containerType: 'file',
    file: null,
    viewable: false,
    url: null,
    preload: true,

    _setFileAttr: function (val) {
      // this is invoked by the widget creation mechanism
      // with the value of the "file" key in params.
      // console.log('[File] _setFileAttr:', val);
      if (!val) {
        this.file = {}; this.filepath = ''; this.url = '';
        return;
      }
      if (typeof val == 'string') {
        this.set('filepath', val);
      } else {
        this.filepath =
          'path' in val.metadata ?
            val.metadata.path +
            ((val.metadata.path.charAt(val.metadata.path.length - 1) == '/') ? '' : '/')
            + val.metadata.name : '/';

        this.file = val;
        this.refresh();
      }
    },
    _setFilepathAttr: function (val) {
      // If we were set up with just a path, retrieve metadata from workspace
      // console.log('[File] _setFilepathAttr:', val);
      this.filepath = val;
      var _self = this;
      return Deferred.when(WS.getObject(val, true), function (meta) {
        _self.file = { metadata: meta };
        _self.refresh();
      });
    },
    startup: function () {
      if (this._started) {
        return;
      }
      this.inherited(arguments);
      this.viewHeader = new ContentPane({ content: '', region: 'top' });
      this.viewSubHeader = new ContentPane({ content: '', region: 'top' });
      this.viewer = new ContentPane({ region: 'center' });
      this.addChild(this.viewHeader);
      this.addChild(this.viewSubHeader);
      this.addChild(this.viewer);

      var _self = this;
      // for direct load, make everything viewable
      this.viewable = true;
      /*
      if (WS.viewableTypes.indexOf(this.file.metadata.type) >= 0 && this.file.metadata.size <= 10000000) {
        this.viewable = true;
      }
      */
      // console.log('[File] viewable?:', this.viewable);

      this.refresh();
    },

    formatFileMetaData: function (showMetaDataRows) {
      var fileMeta = this.file.metadata;
      if (this.file && fileMeta) {
        var content = '<div><h3 class="section-title-plain close2x pull-left"><b>' + fileMeta.type + ' file</b>: ' + fileMeta.name + '</h3>';

        if (!WS.forbiddenDownloadTypes.includes(fileMeta.type)) {
          content += '<a href=' + this.url + '><i class="fa icon-download pull-left fa-2x"></i></a>';
        }

        if (showMetaDataRows) {
          var formatLabels = formatter.autoLabel('fileView', fileMeta);
          content += formatter.keyValueTable(formatLabels);
        }
        content += '</tbody></table></div>';
      }

      return content;
    },

    authorize: function () {
      const d = new Deferred();

      (async () => {
        try {
          const res = await fetch(window.App.workspaceDownloadAPI + "/set-cookie-auth", {
            method: "POST",
            headers: {
              "Authorization": authHeader(),
              "Content-Type": "application/json"
            },
            credentials: "include"
          });

          if (!res.ok) {
            throw new Error("Authorization failed with status " + res.status);
          }

          const data = await res.text();
          d.resolve(data);
        } catch (err) {
          d.reject(err);
        }
      })();

      return d.promise;
    },
    refresh: function () {
      if (!this._started) {
        return;
      }
      if (!this.file || !this.file.metadata) {
        this.viewer.set('content', "<div class='error'>Unable to load file</div>");
        return;
      }

      if (!this.viewable) {
        this.viewSubHeader.set('content', this.formatFileMetaData(true));
        return;
      }
      var file = this.file;
      var filepath = this.filepath;
      if (file.metadata.type === 'html' && /_classification_report\.html$/i.test(file.metadata.name)) {
        this.previewSubspeciesReport(file, filepath);
        return;
      }
      this.previewFile(file, filepath);
    },

    previewSubspeciesReport: function (file, filepath) {
      var header = domConstruct.create('h3', { className: 'section-title-plain close2x pull-left' });
      header.textContent = 'html file: ' + file.metadata.name;
      this.viewSubHeader.set('content', header);
      domStyle.set(this.viewer.containerNode, 'overflow', 'auto');
      this.viewer.set('content', 'Loading...');
      var showError = lang.hitch(this, function () {
        if (!this._destroyed && this.file === file && this.filepath === filepath) {
          this.viewer.set('content', 'Unable to load report.');
        }
      });
      WS.getObject(filepath, false).then(lang.hitch(this, function (object) {
        if (this._destroyed || this.file !== file || this.filepath !== filepath) {
          return;
        }
        if (!object || typeof object.data !== 'string') {
          showError();
          return;
        }
        var report = subspeciesReport.render(object.data, object.metadata.path, this.ownerDocument);
        if (report) {
          this.viewer.set('content', report);
        } else {
          this.previewFile(file, filepath);
        }
      }), showError);
    },

    previewFile: function (file, filepath) {
      this.viewSubHeader.set('content', this.formatFileMetaData(false));
      // Set cookie for workspace load
      this.authorize().then(lang.hitch(this, function () {
        if (this._destroyed || this.file !== file || this.filepath !== filepath) {
          return;
        }
        // Encode filepath to handle special characters like #, ?, &, etc.
        var encodedPath = filepath.split('/').map(function (component, index) {
          // Keep first component (empty string before leading /) and username unencoded
          if (index <= 1) return component;
          return encodeURIComponent(component);
        }).join('/');
        const docURL = window.App.workspaceDownloadAPI + '/view' + encodedPath;
        const spinner = domConstruct.create('div', {
          className: 'spinner',
          innerHTML: 'Loading...'
        });
        domStyle.set(spinner, {
          position: 'absolute',
          fontSize: '2.5em',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          zIndex: 10,
          backgroundColor: 'white',
          padding: '10px',
          borderRadius: '4px'
        });
        var iframe = domConstruct.create('iframe', { style: 'width:100%;height:100%' });
        domConstruct.empty(this.viewer.containerNode);
        domStyle.set(this.viewer.containerNode, 'overflow', 'hidden');
        domConstruct.place(spinner, this.viewer.containerNode);
        domConstruct.place(iframe, this.viewer.containerNode);
        iframe.onload = function () {
          domConstruct.destroy(spinner);
        };
        iframe.src = docURL;
      }), function () {
        console.log('Cookie auth failure');
      });
    }
  });
});
