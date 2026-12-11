define([
  'dojo/_base/declare',
  'dojo/topic', 'dojo/on', 'dojo/dom', 'dojo/dom-class', 'dojo/dom-attr', 'dojo/dom-construct', 'dojo/dom-style', 'dojo/query',
  'dijit/registry', 'dojo/_base/lang',
  'dojo/_base/Deferred',
  'dojo/store/JsonRest', 'dojox/widget/Toaster',
  'dojo/ready', './app', '../router',
  'dojo/window', '../widget/Drawer', 'dijit/layout/ContentPane',
  '../jsonrpc', '../panels', '../WorkspaceManager', '../DataAPI', 'dojo/keys',
  'dijit/ConfirmDialog', '../util/PathJoin', 'dojo/request', '../widget/WorkspaceController',
  'p3/widget/copilot/ChatButton', '../util/RecentFolders', '../util/FavoriteFolders', '../auth/authHeaders',
  '../widget/ThrottleBanner', '../util/fullCollectionDateUrl', '../util/SavedSearchManager', '../util/savedSearchUrl',
  '../util/rqlHashFilter'

], function (
  declare,
  Topic, on, dom, domClass, domAttr, domConstruct, domStyle, domQuery,
  Registry, lang,
  Deferred,
  JsonRest, Toaster,
  Ready, App,
  Router, Window,
  Drawer, ContentPane,
  RPC, Panels, WorkspaceManager, DataAPI, Keys,
  ConfirmDialog, PathJoin, xhr, WorkspaceController, ChatButton, RecentFolders, FavoriteFolders,
  authHeader, ThrottleBanner, fullCollectionDateUrl, SavedSearchManager, savedSearchUrl, rqlHashFilter) {
  return declare([App], {
    panels: Panels,
    activeWorkspace: null,
    activeWorkspacePath: '/',
    uploadInProgress: false,
    activeMouse: true,
    alreadyLoggedIn: false,
    authorizationToken: null,
    user: '',
    startup: function () {
      var _self = this;

      // Listen for Data API throttling before anything can issue a query. A
      // shed request otherwise renders as an empty grid, which the API's
      // client contract calls the worst possible outcome -- the user reads
      // zero rows as missing data rather than a busy server.
      ThrottleBanner.start();

      this.checkLogin();
      if (window.App.alreadyLoggedIn) {
        this.refreshUser().then(function (u) {
          if (!u) {
            return
          }
          if (u.email_verified) {
            domClass.remove(document.body, 'unverified_email')
          } else {
            domClass.add(document.body, 'unverified_email')
          }

          // Initialize chat button
          var chatButton = new ChatButton({
            region: 'center',
            width: '60px',
            height: '60px',
            backgroundColor: '#007bff',
            borderRadius: '50%'
          }).placeAt(document.body);
          this.chatButton = chatButton;


        })
      } else {
        // Logged out: the button is shown too; a click asks the visitor to
        // log in (ChatButton.onClick) instead of opening the chat.
        this.chatButton = new ChatButton({
          region: 'center',
          width: '60px',
          height: '60px',
          backgroundColor: '#007bff',
          borderRadius: '50%'
        }).placeAt(document.body);
      }

      on(document, 'keydown', function (evt) {
        // only act if ctrl-shift-d
        if (!(evt.ctrlKey && evt.shiftKey && evt.keyCode === 68)) {
          return;
        }

        if (!this._devDlg) {
          this._devDlg = new ConfirmDialog({
            title: 'Debugging Panel',
            style: { width: '350px' },
            content: '<div data-dojo-type="p3/widget/DeveloperPanel" style="height: 125px"></div>'
          });
          this._devDlg.cancelButton.domNode.style.display = 'none';
        }

        if (!this._devDlg.open) {
          this._devDlg.show();
        }
      });
      /* istanbul ignore next */
      var onDocumentTitleChanged = function () {
        // var meta = document.getElementsByTagName("meta[name='Keyword']");
        var meta = domQuery("meta[name='Keywords']")[0];
        if (meta) {
          meta.content = 'BRC,' + (document.title).replace('::', ',');
        }
      };

      // listening document.title change event
      var titleEl = document.getElementsByTagName('title')[0];
      var docEl = document.documentElement;
      /* istanbul ignore next */
      if (docEl && docEl.addEventListener) {
        docEl.addEventListener('DOMSubtreeModified', function (evt) {
          var t = evt.target;
          if (t === titleEl || (t.parentNode && t.parentNode === titleEl)) {
            onDocumentTitleChanged();
          }
        }, false);
      } else {
        document.onpropertychange = function () {
          if (window.event.propertyName === 'title') {
            onDocumentTitleChanged();
          }
        };
      }

      function getState(params, path) {
        var parser = document.createElement('a');
        parser.href = path;
        /* istanbul ignore next */
        var newState = params.state || {};

        newState.href = path;
        newState.prev = params.oldPath;
        // console.log("parser getState: ", parser);
        /* istanbul ignore next */
        if (newState.search) {
          // pass
        } else if (parser.search) {
          newState.search = (parser.search.charAt(0) === '?') ? parser.search.substr(1) : parser.search;
        } else {
          newState.search = '';
        }

        // console.log("New State Search: ", newState.search);
        newState.hash = parser.hash;
        newState.pathname = parser.pathname;
        /* istanbul ignore next */
        if (newState.hash) {
          newState.hash = (newState.hash.charAt(0) === '#') ? newState.hash.substr(1) : newState.hash;
          // console.log("PARSE HASH: ", newState.hash)
          newState.hashParams = newState.hashParams || {};

          var hps = newState.hash.split('&');
          hps.forEach(function (t) {
            var tup = t.split('=');
            if (tup[0] && tup[1]) {
              // the filter goes to the API as is: encode a bare ' left by an older link (RQL_VALUES.md)
              newState.hashParams[tup[0]] = tup[0] === 'filter' ? rqlHashFilter(tup[1]) : tup[1];
            }
          });
          // console.log("newState.hashParams: ", newState.hashParams)
        }
        return newState;
      }

      function populateState(params) {
        var newState = { href: params.newPath };
        for (var prop in params.state) {
          // guard-for-in
          if (Object.prototype.hasOwnProperty.call(params.state, prop)) {
            newState[prop] = params.state[prop];
          }
        }
        return newState;
      }

      Router.register('/$', function (params, oldPath, newPath, state) {
        var homeNode = dom.byId('bv-brc-home');
        if (homeNode) {
          return;
        }
        window.location.reload();
      });

      Router.register('/remote', function (params, oldPath, newPath, state) {
        console.log('REMOTE WINDOW, WAIT FOR /navigate message');
        window.postMessage('RemoteReady', '*');
      });

      Router.register('/verify_refresh', function (params, oldPath, newPath, state) {
        console.log('verify refresh')

        // console.log("Upload URL Callback", params.newPath);
        var newState = populateState(params);

        /* istanbul ignore next */
        // var path = params.params[0] || '/'; // JSP: not used.
        newState.widgetClass = 'p3/widget/VerifyEmailRefresh';
        newState.style = 'padding:0';
        newState.requireAuth = false;
        newState.pageTitle = 'Thank You';
        // console.log("Navigate to ", newState);
        _self.navigate(newState);
      })

      Router.register('/login', function (params, oldPath, newPath, state) {
        // console.log("Workspace URL Callback", params.newPath);
        var newState = populateState(params);

        /* istanbul ignore next */
        var path = params.params[0] || '/';
        newState.widgetClass = 'p3/widget/LoginForm';
        newState.value = path;
        newState.set = 'path';
        newState.requireAuth = false;
        newState.pageTitle = 'Login | BV-BRC';
        // console.log("Navigate to ", newState);
        _self.navigate(newState);
      });

      Router.register('/register(.*)', function (params, oldPath, newPath, state) {
        // console.log("Workspace URL Callback", params.newPath);
        var newState = populateState(params);
        // console.log("newState /register", params)
        /* istanbul ignore next */
        // var path = params.params[0] || '/';
        newState.widgetClass = 'p3/widget/UserProfileForm';
        newState.value = '/register'
        newState.set = 'path';
        newState.requireAuth = false;
        newState.pageTitle = 'Registration | BV-BRC';
        newState.layers = ['p3/layer/p3user'];
        // console.log("Navigate to ", newState);
        _self.navigate(newState);
      });

      Router.register('/job(/.*)', function (params, oldPath, newPath, state) {
        // console.log("Workspace URL Callback", params.newPath);
        var newState = populateState(params);

        /* istanbul ignore next */
        var path = params.params[0] || '/';
        newState.widgetClass = 'p3/widget/JobManager';
        newState.value = path;
        newState.set = 'path';
        newState.requireAuth = true;
        newState.pageTitle = 'Jobs Status | BV-BRC';
        // console.log("Navigate to ", newState);
        _self.navigate(newState);
      });

      function workflowRouteHandler(params) {
        var newState = populateState(params);
        var path = params.params[0] || '/';
        newState.widgetClass = 'p3/widget/workflow/WorkflowManager';
        newState.value = path;
        newState.set = 'path';
        newState.requireAuth = true;
        newState.pageTitle = 'Workflows | BV-BRC';
        _self.navigate(newState);
      }
      Router.register('/workflows(/.*)', workflowRouteHandler);
      Router.register('/app/workflows(/.*)', workflowRouteHandler);

      Router.register('/search/(.*)', function (params, oldPath, newPath, state) {
        // console.log("Search Route: ", arguments);
        var newState = getState(params, oldPath);
        newState.widgetClass = 'p3/widget/AdvancedSearch';
        newState.requireAuth = false;
        // console.log("Navigate to ", newState);
        newState.layers = ['p3/layer/search'];
        _self.navigate(newState);
      });

      Router.register('/uploads(/.*)', function (params, oldPath, newPath, state) {
        // console.log("Upload URL Callback", params.newPath);
        var newState = populateState(params);

        /* istanbul ignore next */
        var path = params.params[0] || '/';
        newState.widgetClass = 'p3/widget/UploadManager';
        newState.value = path;
        newState.set = 'path';
        newState.requireAuth = true;
        // console.log("Navigate to ", newState);
        _self.navigate(newState);
      });

      Router.register('/content(/.*)', function (params, oldPath, newPath, state) {
        // console.log("Upload URL Callback", params.newPath);
        var newState = populateState(params);

        /* istanbul ignore next */
        var path = params.params[0] || '/';
        newState.widgetClass = 'dijit/layout/ContentPane';
        newState.style = 'padding:0';
        newState.value = PathJoin(_self.dataAPI, 'content', path);
        newState.set = 'href';
        newState.requireAuth = false;
        newState.pageTitle = 'BV-BRC';
        // console.log("Navigate to ", newState);
        _self.navigate(newState);
      });

      Router.register('/webpage(/.*)', function (params, oldPath, newPath, state) {
        // console.log("webpage", params);
        /* istanbul ignore next */
        var path = params.params[0] || '/';
        var newState = getState(params, oldPath);
        newState.widgetClass = 'p3/widget/WebPagePane';
        newState.widgetExtraClass = 'webpage';
        newState.value = PathJoin(_self.docsServiceURL, path);
        newState.set = 'href';
        newState.requireAuth = false;

        _self.navigate(newState);
      });

      Router.register('/user(/.*)', function (params, oldPath, newPath, state) {
        // console.log('user', params);
        /* istanbul ignore next */
        var path = params.params[0] || '/';
        var newState = getState(params, oldPath);
        newState.widgetClass = 'p3/widget/UserDetails';
        newState.widgetExtraClass = 'user';
        newState.value = PathJoin(_self.docsServiceURL, path);
        newState.set = 'href';
        newState.requireAuth = true;
        _self.navigate(newState);
      });

      Router.register('/sulogin', function (params, oldPath, newPath, state) {
        // console.log('sulogin', params);
        /* istanbul ignore next */
        var path = params.params[0] || '/';
        var newState = getState(params, oldPath);
        newState.widgetClass = 'p3/widget/SuLogin';
        newState.widgetExtraClass = 'sulogin';
        newState.value = PathJoin(_self.docsServiceURL, path);
        newState.set = 'href';
        newState.requireAuth = true;
        _self.navigate(newState);
      });

      Router.register('/help(/.*)', function (params, oldPath, newPath, state) {
        // console.log("Upload URL Callback", params.newPath);
        var newState = populateState(params);

        /* istanbul ignore next */
        var path = params.params[0] || '/';
        newState.widgetClass = 'dijit/layout/ContentPane';
        newState.style = 'padding:0';
        newState.value = /* _self.dataAPI +*/ '/public/help/' + path;
        newState.set = 'href';
        newState.requireAuth = false;
        newState.pageTitle = 'BV-BRC';
        // console.log("Navigate to ", newState);
        _self.navigate(newState);
      });


      Router.register('/workspace(/.*)', function (params, oldPath, newPath, state) {
        // console.log("Workspace URL Callback", params.newPath);
        var newState = populateState(params);

        // A signed-out visitor has no workspaces of their own: public folders
        // only, under the /public prefix the browser uses for them.
        var userId = _self.user && _self.user.id;
        /* istanbul ignore next */
        var path = params.params[0] || (userId ? '/' + userId : '/public/'); //  + "/home/")
        var parts = path.split('/');
        /* istanbul ignore next */
        if (path.replace(/\/+/g, '') === 'public') {
          path = '/public/';
        } else if (!userId) {
          if (parts[1] !== 'public') {
            path = '/public' + path;
          }
        } else if (parts.length < 3) {
          path = ('/' + userId);  // + "/home/"
        }

        newState.widgetClass = 'p3/widget/WorkspaceManager';
        newState.value = path;
        newState.set = 'path';
        newState.requireAuth = false;
        newState.pageTitle = 'Workspaces | BV-BRC';
        _self.navigate(newState);
      });

      Router.register('/view(/.*)', function (params, path) {
        console.log("Register Viewer Route: ", params, path);
        var newState = getState(params, path);
        newState.search = fullCollectionDateUrl.expand(newState.search);
        var parts = newState.pathname.split('/');
        parts.shift();
        var type = parts.shift();

        if (type === 'StrainList') {
          window.location.replace('/searches');
          return;
        }

        // Use the default tab for links to the temporarily hidden strain tabs.
        if (newState.hashParams && ['GenomeList', 'GenomeGroup', 'Taxonomy'].includes(type) &&
          /^strains(?:_orthomyxoviridae|_bunyavirales)?$/.test(newState.hashParams.view_tab)) {
          delete newState.hashParams.view_tab;
        }

        newState.widgetClass = 'p3/widget/viewer/' + type;
        console.log("window.App:", window.App,window.App.production)
        newState.layers = ['p3/layer/grids','p3/layer/jbrowse','p3/layer/viewers'];
        console.log("new state)")
        _self.navigate(newState);
      });

      Router.register('/outbreaks(/.*)', function (params, path) {
        var newState = getState(params, path);
        var parts = newState.pathname.split('/');
        parts.shift();
        var type = parts.shift();

        newState.widgetClass = 'p3/widget/outbreaks/' + type + '/index';
        newState.layers = ['p3/layer/outbreaks'];
        newState.requireAuth = false;

        _self.navigate(newState);
      });

      Router.register('/status', function (params, path) {
        var newState = populateState(params);

        /* istanbul ignore next */
        var path = params.params[0] || '/';
        newState.widgetClass = 'p3/widget/viewer/SystemStatus';
        newState.value = path;
        newState.set = 'path';
        newState.requireAuth = false;
        newState.pageTitle = 'System Status | BV-BRC';

        _self.navigate(newState);
      });

      Router.register('/searches(/.*)', function (params, path) {
        let newState = getState(params, path);
        let parts = newState.pathname.split('/');
        parts.shift();
        const type = parts.shift();

        if (type === 'StrainSearch') {
          window.location.replace('/searches');
          return;
        }

        newState.widgetClass = 'p3/widget/search/' + type;
        newState.layers = ['p3/layer/search'];
        newState.requireAuth = false;

        if (newState.search) {
          newState.search.split('&').map(s => {
            const [key, value] = s.split('=');
            newState[key] = decodeURIComponent(value);
          });
        }

        _self.navigate(newState);
      });

      // IRD search forms. The server serves this page only when enableIrdSearch
      // is on (routes/ird.js); this check covers in-app navigation, which never
      // reaches the server, so it reloads and gets the server's answer.
      // For these regex routes the router passes the first capture group as
      // the second argument, not the path; the full path is params.newPath.
      Router.register('/ird/search/sequences', function (params) {
        if (!window.App.enableIrdSearch) {
          window.location.replace(params.newPath);
          return;
        }
        var newState = getState(params, params.newPath);
        newState.widgetClass = 'p3/widget/search/IrdSequenceSearch';
        newState.layers = ['p3/layer/search'];
        newState.requireAuth = false;
        newState.pageTitle = 'Search Sequences | Influenza Research Database';
        _self.navigate(newState);
      });

      Router.register('/ird/results/(segment|protein|strain)(/.*)?', function (params) {
        if (!window.App.enableIrdSearch) {
          window.location.replace(params.newPath);
          return;
        }
        var newState = getState(params, params.newPath);
        newState.widgetClass = 'p3/widget/viewer/IrdResults';
        newState.requireAuth = false;
        newState.pageTitle = 'Search Results | Influenza Research Database';
        _self.navigate(newState);
      });

      Router.register('/app(/.*)', function (params, path) {
        // console.log("view URL Callback", arguments);

        var parts = path.split('/');
        parts.shift();
        var type = parts.shift();
        // for rerun functionality
        var type_parts = type.split('?');
        var type = type_parts[0];
        // var rerun_key = type_parts[1]; // JSP: not used
        var viewerParams;
        /* istanbul ignore if */
        if (parts.length > 0) {
          viewerParams = parts.join('/');
        } else {
          viewerParams = '';
        }
        // console.log("Parts:", parts, type, viewerParams)

        var newState = populateState(params);

        // console.log("Parts:", parts, type, path)
        newState.widgetClass = 'p3/widget/app/' + type;
        newState.layers = ['p3/layer/grids','p3/layer/viewers','p3/layer/jbrowse','p3/layer/apps'];

        newState.value = viewerParams;
        newState.set = 'params';
        // move requireAuth check to AppBase and its derieved class
        newState.requireAuth = false;

        // console.log("Navigate to ", newState);
        _self.navigate(newState);
      });
      /* istanbul ignore else */
      if (!this.api) {
        this.api = {};
      }
      /* istanbul ignore else */
      if (this.workspaceAPI) {
        /* istanbul ignore next */
        WorkspaceManager.init(this.workspaceAPI, this.authorizationToken || '', this.user ? this.user.id : '');
        this.api.workspace = RPC(this.workspaceAPI, this.authorizationToken || '');
      }
      /* istanbul ignore else */
      if (this.serviceAPI) {
        // console.log("Setup API Service @ ", this.serviceAPI);
        this.api.service = RPC(this.serviceAPI, this.authorizationToken || '');
      }
      /* istanbul ignore else */
      if (this.dataAPI) {
        /* istanbul ignore else */
        if (this.dataAPI.charAt(-1) !== '/') {
          this.dataAPI = this.dataAPI + '/';
        }
        DataAPI.init(this.dataAPI, this.authorizationToken || '');
        this.api.client = DataAPI;
        this.api.data = RPC(this.dataAPI, this.authorizationToken);
      }

      this.toaster = new Toaster({ positionDirection: 'bl-up', messageTopic: '/Notification', duration: 3000 });

      /* istanbul ignore else */
      if (this.user && this.user.id) {
        var n = dom.byId('signedInAs');
        /* istanbul ignore else */
        if (n) {
          n.innerHTML = this.user.id.replace('@' + localStorage.getItem('realm'), '');
        }

        if (!this.user.email_verified) {
          domClass.add(document.body, 'unverified_email')
        } else {
          domClass.remove(document.body, 'unverified_email')
        }

        // Initialize recent folders list on startup
        this.updateRecentFoldersList();

        // Initialize favorite folders list on startup
        this.updateFavoriteFoldersList();

        // Initialize saved searches list on startup
        this.updateSavedSearchesList();
      }

      Topic.subscribe('/userWorkspaces', lang.hitch(this, 'updateUserWorkspaceList'));
      Topic.subscribe('/userWorkspaces', lang.hitch(this, 'updateMyDataSection'));

      // Clear recent folders on logout
      Topic.subscribe('/logout', lang.hitch(this, function () {
        RecentFolders.clear();
        this.updateRecentFoldersList();
        FavoriteFolders.clearCache();
        this.updateFavoriteFoldersList();
        // Drop the previous user's searches, same reason as favorites.
        SavedSearchManager._reset();
        this.updateSavedSearchesList();
      }));

      // Refresh recent folders list on login
      Topic.subscribe('/login', lang.hitch(this, function () {
        // Clear favorites cache on login to handle sudo login correctly
        FavoriteFolders.clearCache();
        SavedSearchManager._reset();
        this.updateRecentFoldersList();
        this.updateFavoriteFoldersList();
        this.updateSavedSearchesList();
      }));

      // Refresh favorites list when favorites change
      Topic.subscribe('/FavoriteFolders/changed', lang.hitch(this, function () {
        this.updateFavoriteFoldersList();
      }));

      // Keep the menu in step with saves, deletes and imports
      Topic.subscribe('/SavedSearch/changed', lang.hitch(this, function () {
        this.updateSavedSearchesList();
      }));
      Topic.subscribe('/SavedSearch/imported', lang.hitch(this, function () {
        this.updateSavedSearchesList();
      }));

      // Query logging indicator
      if (this.queryLoggingEnabled && this.user && this.user.id) {
        var _self = this;
        xhr('/_querylog/status', {
          method: 'get',
          headers: { 'Accept': 'application/json' }
        }).then(function (data) {
          var result = JSON.parse(data);
          if (result.active) {
            _self._showQueryLogIndicator();
          }
        }, function () {});

        this.stopQueryLogging = function () {
          xhr('/_querylog/stop', {
            method: 'post',
            headers: {
              'Content-Type': 'application/json',
              'Accept': 'application/json',
              'Authorization': authHeader()
            }
          }).then(function () {
            _self._hideQueryLogIndicator();
            Topic.publish('/Notification', { message: 'Query logging stopped' });
          });
        };
      }

      // update "My Data" > "Completed Jobs" count on homepage
      if (this.user && this.user.id) {
        this.api.service('AppService.query_task_summary', []).then(function (status) {
          var node = dom.byId('MyDataJobs');
          if (node) {
            node.innerHTML = status[0].completed + ' Completed Jobs';
          }
        });
      }

      this.inherited(arguments);
      this.timeout();
    },

    timeout: function () {
      setTimeout(function () {
        // check if logged out and another tab is open
        if (!localStorage.getItem('tokenstring')) {
          if (document.getElementsByClassName('Authenticated').length > 0) {
            document.body.className = document.body.className.replace('Authenticated', '');
            // console.log("Redirect");
            window.location.assign('/');
          }
        } else {
          // check if token has expired
          window.App.checkLogin();
        }
        window.App.timeout();
      }, window.App.localStorageCheckInterval);
    },
    checkLogin: function () {
      // console.log(window.App.uploadInProgress);
      // console.log('checking for login');
      if (localStorage.getItem('tokenstring')) {
        var auth = localStorage.getItem('auth');
        // console.log('Auth: ', auth);
        var validToken = false;
        if (auth) {
          // console.log('Parse auth json', auth);
          auth = JSON.parse(auth);
          // console.log('Auth: ', auth);
          // console.log('CheckExpToken', auth.expiry);
          if (auth && auth.expiry) {
            validToken = this.checkExpToken(auth.expiry);
            // console.log('this is a valid token: ' + validToken );
            if (validToken && window.App.alreadyLoggedIn) {
              if (window.location.pathname == '/login' || window.location.pathname == '/register') {
                window.location.pathname = '/'
              }
              return true;
            }
          } else {
            validToken = false;
          }
        }

        console.log('Valid Token: ', validToken);
        if (validToken) { // && !window.App.alreadyLoggedIn) {
          if (!document.body.className.includes('Authenticated')) {
            document.body.className += 'Authenticated';
            // console.log('add to body class');
            // console.log(document.body.className);
          }
          // var docbody = document.getElementsByClassName('patric')[0];
          // console.log(docbody);
          window.App.user = JSON.parse(localStorage.getItem('userProfile'));
          window.App.authorizationToken = localStorage.getItem('tokenstring');
          addEventListener('storage', function (evt) {
            console.log('p3App Storage Listener: ', evt)
            if (evt.key === 'userProfile') {
              var rawu = localStorage.getItem('userProfile')
              var u = JSON.parse(rawu)
              if (!u) {
                console.log('Missing User: ', rawu)
                return
              }
              if (u.email_verified) {
                domClass.remove(document.body, 'unverified_email')
              } else {
                domClass.add(document.body, 'unverified_email')
              }
            }
          }, false)
          // show the upload and jobs widget
          window.App.uploadJobsWidget('show');
          window.App.checkSU();
          window.App.alreadyLoggedIn = true;
        } else {
          // if mouse has moved in past x minutes then refresh the token
          // or if upload is in progress then refresh the token
          // console.log('I am uploading a file');
          console.log(window.App.uploadInProgress);
          // console.log('The mouse has been active');
          console.log(window.App.activeMouse);
          if (window.App.activeMouse || window.App.uploadInProgress) {
            console.log('going to refresh the token now');
            var userServiceURL = window.App.userServiceURL;
            userServiceURL.replace(/\/+$/, '');
            xhr.get(userServiceURL + '/authenticate/refresh/', {
              headers: {
                'Accept': 'application/json',
                'Authorization': authHeader()
              }
            })
              .then(
                function (data) {
                  // console.log('storing new token');
                  console.log(data);
                  localStorage.setItem('tokenstring', data);
                  window.App.authorizationToken = data;
                  var dataArr = data.split('|');
                  var keyValueArr = [];
                  var dataobj = {};
                  for (var i = 0; i < dataArr.length; i++) {
                    keyValueArr = dataArr[i].split('=');
                    dataobj[keyValueArr[0]] = keyValueArr[1];
                  }
                  localStorage.setItem('auth', JSON.stringify(dataobj));
                  window.App.checkLogin();
                },
                /* istanbul ignore next */
                function (err) {
                  console.log(err);
                }
              );
          } else {
            console.log('logging you out now, sorry');
            window.App.logout();
          }
        }
      }
    },
    checkSU: function () {
      var suLink = document.getElementsByClassName('sulogin');
      var sbLink = document.getElementsByClassName('suSwitchBack');
      var auth = localStorage.getItem('auth');
      var Aauth = localStorage.getItem('Aauth');
      auth = JSON.parse(auth);
      Aauth = JSON.parse(Aauth);
      if (auth && auth.roles) {
        if (auth.roles.includes('admin')) {
          suLink[0].style.display = 'block';
        } else {
          suLink[0].style.display = 'none';
        }
      } else {
        suLink[0].style.display = 'none';
      }
      // condition for suSwitchBack button
      if (Aauth && Aauth.roles) {
        if (Aauth.roles.includes('admin')) {
          sbLink[0].style.display = 'block';
          var loginBtn = document.querySelector('.login-btn');
          loginBtn.classList.remove('icon-user');
          loginBtn.classList.add('icon-superpowers', 'warning');
        } else {
          sbLink[0].style.display = 'none';
        }
      } else {
        sbLink[0].style.display = 'none';
      }
    },
    suSwitchBack: function () {
      console.log('I clicked the switch back button');
      // Clear favorite folders cache (in-memory) so it reloads for original user
      FavoriteFolders.clearCache();
      localStorage.setItem('auth', localStorage.getItem('Aauth'));
      localStorage.setItem('tokenstring', localStorage.getItem('Atokenstring'));
      localStorage.setItem('userProfile', localStorage.getItem('AuserProfile'));
      localStorage.setItem('userid', localStorage.getItem('Auserid'));
      localStorage.setItem('realm', localStorage.getItem('Arealm'));
      localStorage.removeItem('Aauth');
      localStorage.removeItem('Atokenstring');
      localStorage.removeItem('AuserProfile');
      localStorage.removeItem('Auserid');
      window.App.authorizationToken = localStorage.getItem('tokenstring');
      window.App.user = JSON.parse(localStorage.getItem('userProfile'));
      window.location.href = '/';
    },
    checkExpToken: function (date) {
      var d = new Date();
      var checkd = d.valueOf() / 1000;

      if (checkd > date) {
        console.log('expired');
        return false;
      }
      return true;
    },
    login: function (data, token) {
      /* istanbul ignore else */
      if (data !== undefined) {
        localStorage.setItem('auth', JSON.stringify(data));
        localStorage.setItem('tokenstring', token);
        // localStorage.setItem('tokenid', data.tokenid);
        var parts = data.un.split('@')
        var userid = data.un.replace('@' + parts[1], '');
        localStorage.setItem('userid', userid);
        localStorage.setItem('realm', parts[1])
        var userServiceURL = window.App.userServiceURL;
        userServiceURL.replace(/\/+$/, '');
        xhr.get(userServiceURL + '/user/' + userid, {
          headers: {
            'Accept': 'application/json',
            // forToken: this runs during login, with the token just issued
            // and not yet assigned to window.App.authorizationToken.
            'Authorization': authHeader.forToken('api', token)
          }
        })
          .then(
            function (user) {
              var userObj = JSON.parse(user);
              userObj.id += '@' + localStorage.getItem('realm');
              user = JSON.stringify(userObj);
              // Is this removal necessary?
              // localStorage.removeItem('userProfile');
              localStorage.setItem('userProfile', user);
              console.log('window.location.path: ', window.location.pathname)
              if (window.location.pathname === '/login' || window.location.pathname == '/register') {
                window.location = '/'
              } else {
                window.location.reload();
              }
            },
            /* istanbul ignore next */
            function (err) {
              console.log(err);
            }
          );
      } else {
        console.log('i am not logged in yet');
      }
    },
    WithVipr: function (data, token) {
      if (data !== undefined) {
        localStorage.setItem('auth', JSON.stringify(data));
        localStorage.setItem('tokenstring', token);
        var userid = data.client_id.replace('@viprbrc.org', '');
        localStorage.setItem('userid', userid);

        // for vipr, we only have the userid for now.
        localStorage.removeItem('userProfile');
        localStorage.setItem('userProfile', JSON.stringify({
          id: userid + '@viprbrc.org',
          altLogin: 'vipr'
        }));

        window.location.reload();
      } else {
        console.log('loginWithVipr: not logged in yet (?)');
      }
    },
    uploadJobsWidget: function (action) {
      if (action === 'show') {
        // console.log('I want to see the upload and jobs widget');
        var wsc = new WorkspaceController({ region: 'bottom' });
        var ac = this.getApplicationContainer();
        // console.log(ac);
        var uploadBar = ac.domNode.getElementsByClassName('WorkspaceController');
        if (uploadBar.length === 0) {
          ac.addChild(wsc);
        }
      } else {
        console.log('I should not see the upload and jobs widget');
      }
    },
    _showQueryLogIndicator: function () {
      var el = dom.byId('querylog-indicator');
      if (el) { domClass.remove(el, 'dijitHidden'); }
    },

    _hideQueryLogIndicator: function () {
      var el = dom.byId('querylog-indicator');
      if (el) { domClass.add(el, 'dijitHidden'); }
    },

    refreshUser: function () {
      return xhr.get(this.userServiceURL + '/user/' + window.localStorage.userid, {
        headers: {
          'Accept': 'application/json',
          'Authorization': authHeader()
        }
      })
        .then(
          function (user) {
            var userObj = JSON.parse(user);
            // console.log(userObj);
            userObj.id += '@' + localStorage.getItem('realm');
            console.log(userObj);
            user = JSON.stringify(userObj);
            localStorage.removeItem('userProfile');
            localStorage.setItem('userProfile', user);
            return userObj
            // document.body.className += 'Authenticated';
            // window.location.reload();
          },
          /* istanbul ignore next */
          function (err) {
            console.log(err);
          }
        );
    },
    logout: function () {
      if (!window.App.uploadInProgress) {
        localStorage.removeItem('tokenstring');
        localStorage.removeItem('userProfile');
        localStorage.removeItem('auth');
        localStorage.removeItem('userid');
        localStorage.removeItem('Aauth');
        localStorage.removeItem('Atokenstring');
        localStorage.removeItem('AuserProfile');
        localStorage.removeItem('Auserid');
        // Clear recent folders on logout
        RecentFolders.clear();
        // Clear favorite folders cache on logout
        FavoriteFolders.clearCache();
        window.location.assign('/');
        // remove the upload and jobs widget
        window.App.uploadJobsWidget('hide');
      } else {
        alert('upload is in progress, try Logout again later');
      }
    },
    updateMyDataSection: function (data) {
      var node = dom.byId('YourWorkspaceLink2');
      if (!node) {
        return;
      }
      // console.warn(data)
      domAttr.set('YourWorkspaceLink2', 'href', '/workspace/' + this.user.id);
      data.filter(function (ws) {
        return ws.name === 'home';
      }).forEach(function (ws) {
        // console.log(ws)
        var wsGGNode = dom.byId('MyDataGenomeGroup');
        var wsFGNode = dom.byId('MyDataFeatureGroup');
        var wsEGNode = dom.byId('MyDataExperimentGroup');

        // update links
        wsGGNode.href = '/workspace' + ws.path + '/Genome%20Groups';
        wsFGNode.href = '/workspace' + ws.path + '/Feature%20Groups';
        wsEGNode.href = '/workspace' + ws.path + '/Experiment%20Groups';

        // update counts for workspace groups
        WorkspaceManager.getFolderContents(ws.path + '/Genome Groups')
          .then(function (items) {
            wsGGNode.innerHTML = items.length + ' Genome Groups';
          });
        WorkspaceManager.getFolderContents(ws.path + '/Feature Groups')
          .then(function (items) {
            wsFGNode.innerHTML = items.length + ' Feature Groups';
          });
        WorkspaceManager.getFolderContents(ws.path + '/Experiment Groups')
          .then(function (items) {
            wsEGNode.innerHTML = items.length + ' Experiment Groups';
          });

        // update counts for private genomes
        xhr.get(window.App.dataServiceURL + '/genome/?eq(public,false)', {
          headers: {
            'Accept': 'application/solr+json',
            'Content-Type': 'application/rqlquery+x-www-urlencoded',
            'Authorization': authHeader()
          },
          handleAs: 'json'
        }).then(function (data) {
          // console.warn(data.response)
          var node = dom.byId('MyDataGenomes');
          node.innerHTML = data.response.numFound + ' Private Genomes';
        });
      });
    },
    updateUserWorkspaceList: function (data) {
      const wsNode = dom.byId('YourWorkspaces');
      const wsMobileNode = dom.byId('YourWorkspaces-mobile');
      const workspacesMenuNode = dom.byId('WorkspacesMenuLinks');
      const dataMenuNode = dom.byId('DataMenuLinks');

      // Check if Workspace DOM nodes exist; skip if not.
      if (!wsNode && !wsMobileNode && !workspacesMenuNode) {
        return;
      }

      if (wsNode) domConstruct.empty(wsNode);
      if (wsMobileNode) domConstruct.empty(wsMobileNode);
      if (workspacesMenuNode) domConstruct.empty(workspacesMenuNode);
      if (dataMenuNode) domConstruct.empty(dataMenuNode);

      const ws = data.find(d => d.name === 'home');
      if (!ws) return;

      // Update the navigation links with user's workspace path
      // ws.path is like "/mshukla@patricbrc.org/home"
      // Extract the user root path by removing "/home" from the end
      const userRootPath = ws.path.replace(/\/home$/, '');

      // Populate Workspaces menu
      if (workspacesMenuNode) {
        domConstruct.create('div', {
          innerHTML: '<a class="navigationLink" href="/workspace' + ws.path + '">Home</a>'
        }, workspacesMenuNode);
        domConstruct.create('div', {
          innerHTML: '<a class="navigationLink" href="/workspace' + userRootPath + '#myWorkspaces">My Workspaces</a>'
        }, workspacesMenuNode);
        domConstruct.create('div', {
          innerHTML: '<a class="navigationLink" href="/workspace' + userRootPath + '#sharedWithMe">Shared Workspaces</a>'
        }, workspacesMenuNode);
        domConstruct.create('div', {
          innerHTML: '<a class="navigationLink" href="/workspace/public">All Public Workspaces</a>'
        }, workspacesMenuNode);
        // The featured public folders (config featuredPublicFolders), which
        // used to be a hard-coded BV-BRC Workshop link here.
        (window.App.featuredPublicFolders || []).forEach(function (f) {
          var div = domConstruct.create('div', {}, workspacesMenuNode);
          domConstruct.create('a', { 'class': 'navigationLink', href: f.href, textContent: f.label }, div);
        });
      }

      // Populate Data menu
      if (dataMenuNode) {
        domConstruct.create('div', {
          innerHTML: '<a class="navigationLink" href="/job/">My Jobs</a>'
        }, dataMenuNode);
        domConstruct.create('div', {
          innerHTML: '<a class="navigationLink" href="/view/GenomeList/?eq(public,false)">My Genomes</a>'
        }, dataMenuNode);
        domConstruct.create('div', {
          innerHTML: '<a class="navigationLink" href="/workspace' + ws.path + '/Genome%20Groups">My Genome Groups</a>'
        }, dataMenuNode);
        domConstruct.create('div', {
          innerHTML: '<a class="navigationLink" href="/workspace' + ws.path + '/Feature%20Groups">My Feature Groups</a>'
        }, dataMenuNode);
      }

      if (wsNode) {
        const d = domConstruct.create('div', { style: { 'padding-left': '12px' } }, wsNode);
        domConstruct.create('i', {
          'class': 'fa icon-caret-down fa-1x noHoverIcon',
          style: { 'margin-right': '4px' }
        }, d);
        domConstruct.create('a', {
          'class': 'navigationLink',
          href: '/workspace' + ws.path,
          innerHTML: ws.name
        }, d);
        domConstruct.create('br', {}, d);
        ['Genome Groups', 'Feature Groups', 'Experiment Groups'].forEach(group => {
          domConstruct.create('a', {
            'class': 'navigationLink',
            style: { 'padding-left': '16px' },
            href: `/workspace${ws.path}/${encodeURIComponent(group)}`,
            innerHTML: group
          }, d);
          domConstruct.create('br', {}, d);
        });
      }

      if (wsMobileNode) {
        ['home', 'Genome Groups', 'Feature Groups', 'Experiment Groups'].forEach(group => {
          domConstruct.create('a', {
            style: { 'padding-left': '16px' },
            href: `/workspace${ws.path}/${encodeURIComponent(group)}`,
            innerHTML: group
          }, wsMobileNode);
        });
      }
    },

    updateRecentFoldersList: function () {
      var desktopNode = dom.byId('RecentFoldersList');
      var mobileNode = dom.byId('RecentFoldersList-mobile');
      var desktopSection = dom.byId('RecentFoldersSection');
      var mobileSection = dom.byId('RecentFoldersSection-mobile');

      var folders = RecentFolders.get();

      if (folders.length === 0) {
        if (desktopSection) domStyle.set(desktopSection, 'display', 'none');
        if (mobileSection) domStyle.set(mobileSection, 'display', 'none');
        return;
      }

      // Show sections
      if (desktopSection) domStyle.set(desktopSection, 'display', 'inline-block');
      if (mobileSection) domStyle.set(mobileSection, 'display', 'block');

      // Clear existing content
      if (desktopNode) domConstruct.empty(desktopNode);
      if (mobileNode) domConstruct.empty(mobileNode);

      // Populate lists
      folders.forEach(function (folder) {
        // Path is already URL-encoded, so just prepend /workspace
        var href = '/workspace' + folder.path;

        if (desktopNode) {
          domConstruct.create('a', {
            'class': 'navigationLink',
            href: href,
            innerHTML: folder.name,
            title: folder.path
          }, desktopNode);
          domConstruct.create('br', {}, desktopNode);
        }

        if (mobileNode) {
          domConstruct.create('a', {
            href: href,
            innerHTML: folder.name,
            title: folder.path
          }, mobileNode);
        }
      });
    },

    updateFavoriteFoldersList: function () {
      var desktopNode = dom.byId('FavoriteFoldersList');
      var mobileNode = dom.byId('FavoriteFoldersList-mobile');
      var desktopSection = dom.byId('FavoriteFoldersSection');
      var mobileSection = dom.byId('FavoriteFoldersSection-mobile');

      FavoriteFolders.load().then(function (folders) {
        if (folders.length === 0) {
          if (desktopSection) domStyle.set(desktopSection, 'display', 'none');
          if (mobileSection) domStyle.set(mobileSection, 'display', 'none');
          return;
        }

        // Show sections
        if (desktopSection) domStyle.set(desktopSection, 'display', 'inline-block');
        if (mobileSection) domStyle.set(mobileSection, 'display', 'block');

        // Clear existing content
        if (desktopNode) domConstruct.empty(desktopNode);
        if (mobileNode) domConstruct.empty(mobileNode);

        // Populate lists
        folders.forEach(function (folderPath) {
          // Path is already URL-encoded, extract display name
          var name = decodeURIComponent(folderPath.split('/').filter(Boolean).pop());
          var href = '/workspace' + folderPath;

          if (desktopNode) {
            domConstruct.create('a', {
              'class': 'navigationLink',
              href: href,
              innerHTML: name,
              title: folderPath
            }, desktopNode);
            domConstruct.create('br', {}, desktopNode);
          }

          if (mobileNode) {
            domConstruct.create('a', {
              href: href,
              innerHTML: name,
              title: folderPath
            }, mobileNode);
          }
        });
      });
    },

    /**
     * Populate the Saved Searches list in the Workspaces menu.
     *
     * Mirrors updateFavoriteFoldersList: hide the section when there is
     * nothing to show, and cap the list height so a long one scrolls
     * rather than running off the menu.
     *
     * The hrefs carry a raw RQL query, which can contain `&gt(`/`&lt(` --
     * legacy HTML entities the parser decodes even without a semicolon.
     * They are therefore set as DOM attributes via domConstruct.create,
     * never concatenated into innerHTML, or the query silently corrupts
     * (CLAUDE.md, "RQL Queries in HTML Attributes").
     */
    updateSavedSearchesList: function () {
      var desktopNode = dom.byId('SavedSearchesList');
      var mobileNode = dom.byId('SavedSearchesList-mobile');
      var desktopSection = dom.byId('SavedSearchesSection');
      var mobileSection = dom.byId('SavedSearchesSection-mobile');

      if (!desktopNode && !mobileNode) return;

      Deferred.when(SavedSearchManager.load(), function (searches) {
        searches = searches || [];

        if (searches.length === 0) {
          if (desktopSection) domStyle.set(desktopSection, 'display', 'none');
          if (mobileSection) domStyle.set(mobileSection, 'display', 'none');
          return;
        }

        if (desktopSection) domStyle.set(desktopSection, 'display', 'block');
        if (mobileSection) domStyle.set(mobileSection, 'display', 'block');

        if (desktopNode) domConstruct.empty(desktopNode);
        if (mobileNode) domConstruct.empty(mobileNode);

        searches.forEach(function (search) {
          var href = savedSearchUrl(search);
          if (!href) return;
          var title = search.name + ' (' + (search.dataType || 'unknown') + ')';

          if (desktopNode) {
            domConstruct.create('a', {
              'class': 'navigationLink',
              href: href,
              textContent: search.name,
              title: title
            }, desktopNode);
            domConstruct.create('br', {}, desktopNode);
          }

          if (mobileNode) {
            domConstruct.create('a', {
              href: href,
              textContent: search.name,
              title: title
            }, mobileNode);
          }
        });
      }, function (err) {
        console.error('Could not load saved searches for the menu', err);
        if (desktopSection) domStyle.set(desktopSection, 'display', 'none');
        if (mobileSection) domStyle.set(mobileSection, 'display', 'none');
      });
    }
  });
});
