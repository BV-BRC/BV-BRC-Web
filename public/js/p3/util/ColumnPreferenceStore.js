'use strict';

define(['../WorkspaceManager'], function (WorkspaceManager) {
  var entries = Object.create(null);
  var workspaceTimeout = 15000;

  function localRead(key) {
    try {
      return JSON.parse(window.localStorage.getItem(key));
    } catch (err) {
      return null;
    }
  }

  function isMap(value) {
    return value && typeof value === 'object' && !Array.isArray(value);
  }

  function entry(user) {
    if (!entries[user]) {
      var dir = '/' + user + '/home/.preferences';
      var cacheKey = 'bvbrc:workspace-column-preferences:v1:' + user;
      var cached = localRead(cacheKey);
      entries[user] = {
        dir: dir,
        path: dir + '/grid-column-preferences.json',
        cacheKey: cacheKey,
        layouts: isMap(cached) ? cached : null
      };
    }
    return entries[user];
  }

  function isMissing(error) {
    // Workspace sends "Object not found!", sometimes wrapped in _ERROR_ markers.
    // WorkspaceManager uses the colon form when a response has no object.
    return error && /^(?:_ERROR_)?Object not found[!:]/i.test(error.message || error);
  }

  function requestWorkspace(deadline, request) {
    function timeoutError() {
      var error = new Error('Workspace request timed out');
      error.dojoType = 'timeout';
      return error;
    }

    var remaining = deadline - Date.now();
    if (remaining <= 0) return Promise.reject(timeoutError());
    var timer;
    var timeout = new Promise(function (resolve, reject) {
      timer = setTimeout(function () { reject(timeoutError()); }, remaining);
    });
    var pending = Promise.resolve().then(function () {
      return request({ timeout: remaining });
    });
    return Promise.race([timeout, pending]).finally(function () { clearTimeout(timer); });
  }

  function workspaceError(message, cause, timeoutMessage) {
    if (cause && cause.dojoType === 'timeout') message = timeoutMessage || message;
    if (cause && (cause.status === 401 || cause.status === 403)) {
      message = 'Workspace denied access to your column preferences. Sign in again and retry.';
    }
    var error = new Error(message);
    error.columnPreferenceWorkspaceError = true;
    error.cause = cause;
    return error;
  }

  function fetch(preferences, deadline) {
    return requestWorkspace(deadline, function (options) {
      return WorkspaceManager.getObject(preferences.path, false, options);
    }).then(function (result) {
      try {
        var file = typeof result.data === 'string' ? JSON.parse(result.data) : result.data;
        if (!file || file.version !== 1 || !isMap(file.layouts)) throw new Error('Unexpected preferences file format');
        return file.layouts;
      } catch (error) {
        throw workspaceError('The Workspace column preferences file could not be read because its format is invalid.', error);
      }
    }, function (error) {
      if (isMissing(error)) return null;
      throw workspaceError('Could not read column preferences from Workspace.', error,
        'Workspace timed out while reading column preferences. Try again.');
    });
  }

  function remember(preferences, layouts) {
    preferences.layouts = layouts;
    preferences.loaded = true;
    try {
      if (layouts) window.localStorage.setItem(preferences.cacheKey, JSON.stringify(layouts));
      else window.localStorage.removeItem(preferences.cacheKey);
    } catch (err) {
      // Workspace preferences are still usable when local storage is blocked.
    }
  }

  function earlierLayouts(user) {
    var layouts = {};
    var prefix = 'bvbrc:column-preferences:v2:' + JSON.stringify([user]).slice(0, -1) + ',';
    try {
      var storage = window.localStorage;
      for (var i = 0; i < storage.length; i++) {
        var key = storage.key(i);
        if (key.indexOf(prefix) !== 0) continue;
        var saved = localRead(key);
        if (isMap(saved)) layouts[key] = saved;
      }
    } catch (err) {
      // Older browser-local preferences might be unavailable.
    }
    return layouts;
  }

  function ensureDir(preferences, deadline) {
    function readDirectory() {
      return requestWorkspace(deadline, function (options) {
        return WorkspaceManager.getObject(preferences.dir, true, options);
      });
    }
    if (!preferences.directory) {
      preferences.directory = readDirectory().catch(function (error) {
        if (!isMissing(error)) throw error;
        return requestWorkspace(deadline, function (options) {
          return WorkspaceManager.createFolder([preferences.dir], options);
        }).catch(function (createError) {
          if (createError && createError.dojoType === 'timeout') throw createError;
          // Another browser may have created the directory first.
          return readDirectory();
        });
      }).catch(function (error) {
        preferences.directory = null;
        throw workspaceError('Could not open or create the Workspace preferences folder.', error,
          'Workspace timed out while preparing the preferences folder. Try again.');
      });
    }
    return preferences.directory;
  }

  function requireCurrentUser(user) {
    if (!window.App.user || window.App.user.id !== user) throw new Error('The signed-in user changed');
  }

  return {
    read: function (user, key) {
      var layouts = user && entry(user).layouts;
      var saved = layouts ? layouts[key] : localRead(key);
      return isMap(saved) ? saved : {};
    },

    load: function (user) {
      if (!user) return null;
      var preferences = entry(user);
      if (preferences.loaded) return null;
      if (preferences.writing) return preferences.writing;
      if (!preferences.loading) {
        preferences.loading = fetch(preferences, Date.now() + workspaceTimeout).then(function (layouts) {
          remember(preferences, layouts);
          preferences.loading = null;
        }, function (error) {
          preferences.loading = null;
          throw error;
        });
      }
      return preferences.loading;
    },

    update: function (user, key, change) {
      if (!user) {
        var saved = change(this.read(null, key));
        if (saved) window.localStorage.setItem(key, JSON.stringify(saved));
        else window.localStorage.removeItem(key);
        return;
      }

      var preferences = entry(user);
      var deadline = Date.now() + workspaceTimeout;
      var inFlight = preferences.writing || preferences.loading || Promise.resolve();
      // Serialize writes from this session and refresh the file before merging.
      var write = inFlight.catch(function () {}).then(function () {
        requireCurrentUser(user);
        return fetch(preferences, deadline);
      }).then(function (remote) {
        var layouts = remote || earlierLayouts(user);
        var saved = change(isMap(layouts[key]) ? layouts[key] : {});
        if (saved) layouts[key] = saved;
        else delete layouts[key];

        requireCurrentUser(user);
        return ensureDir(preferences, deadline).then(function () {
          requireCurrentUser(user);
          return requestWorkspace(deadline, function (options) {
            return WorkspaceManager.saveFile(preferences.path, JSON.stringify({ version: 1, layouts: layouts }), 'json', options);
          }).catch(function (error) {
            preferences.directory = null;
            throw workspaceError('Could not write column preferences to Workspace.', error,
              'Workspace did not confirm the column preferences update in time. Try again.');
          });
        }).then(function () {
          remember(preferences, layouts);
        });
      });
      preferences.writing = write;
      function finish() {
        if (preferences.writing === write) preferences.writing = null;
      }
      write.then(finish, finish);
      return write;
    }
  };
});
