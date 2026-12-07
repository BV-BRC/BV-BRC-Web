'use strict';

define(['dojo/on', '../util/ColumnPreferenceStore'], function (on, ColumnPreferenceStore) {
  function apply(state, defaults, exclusions, reset) {
    var container = this;
    var grid = container.grid;
    if (!grid || !grid._columns || typeof grid.toggleColumnHiddenState !== 'function') return false;

    defaults = defaults || {};
    exclusions = exclusions || new Set();
    grid.selectColumnsExclusions = exclusions;

    var model = container.columnPreferenceTab || grid.dataModel || container.dataModel;
    var user = window.App.user && window.App.user.id;
    var storageKey = model && 'bvbrc:column-preferences:v2:' + JSON.stringify([user || '', model]);
    var taxonId = state && String(state.taxon_id);
    var taxonKey = storageKey && /^[1-9]\d*$/.test(taxonId) && taxonId !== '1' ? storageKey + ':taxon:' + taxonId : null;
    var requested = state && state.hashParams && state.hashParams.defaultColumns;
    var previous = grid._columnLayout;
    var restore = reset || !previous || previous.storageKey !== storageKey
      || previous.taxonKey !== taxonKey || previous.requested !== requested;
    var columns = grid._columns;
    var originals = container.gridCtor && container.gridCtor.prototype.columns;
    var globalPreference = storageKey ? ColumnPreferenceStore.read(user, storageKey) : {};
    var taxonPreference = taxonKey ? ColumnPreferenceStore.read(user, taxonKey) : {};
    var preference = Object.assign({}, globalPreference, taxonPreference);
    var base = previous ? previous.base : Object.create(null);

    Object.keys(columns).forEach(function (id) {
      if (!Object.prototype.hasOwnProperty.call(base, id)) {
        // Shared links can change definitions before the grid is constructed.
        var hasOriginalDefinitions = originals && !Array.isArray(originals) && (previous || requested);
        base[id] = hasOriginalDefinitions ? !originals[id] || !!originals[id].hidden : !!columns[id].hidden;
      }
    });

    function defaultHidden(id) {
      return typeof defaults[id] === 'boolean' ? !defaults[id] : base[id];
    }

    function applySavedLayout(force) {
      if (container._destroyed || grid !== container.grid || (window.App.user && window.App.user.id) !== user) return false;
      var layout = grid._columnLayout;
      var changed = apply.call(container, layout.state, layout.defaults, layout.exclusions, force);
      if (changed && container._prepareSearchColumns) {
        container._searchColumnContext = null;
        container._prepareSearchColumns(layout.state);
      }
      return changed;
    }

    function updatePreference(key, change) {
      var pending = ColumnPreferenceStore.update(user, key, change);
      if (pending) return pending.then(function () { applySavedLayout(true); });
      applySavedLayout(true);
    }

    var layout = grid._columnLayout = {
      state: state, base: base, defaults: defaults, exclusions: exclusions, storageKey: storageKey,
      taxonKey: taxonKey, requested: requested, preference: preference
    };
    grid.columnPreferences = storageKey ? {
      canUseTaxonScope: !!taxonKey,
      hasTaxonOverrides: Object.keys(taxonPreference).some(function (id) {
        return columns[id] && !columns[id].unhidable && !exclusions.has(id) && typeof taxonPreference[id] === 'boolean';
      }),
      hasLinkColumnSettings: !!requested,
      syncsWithWorkspace: !!user,
      save: function (scope) {
        var key = scope === 'taxon' ? taxonKey : storageKey;
        if (!key) return;
        var saved = key === taxonKey ? taxonPreference : globalPreference;
        var changes = Object.create(null);
        Object.keys(grid._columns).forEach(function (id) {
          var column = grid._columns[id];
          if (column.unhidable || exclusions.has(id)) return;
          var hidden = !!column.hidden;
          if (key !== taxonKey && taxonPreference[id] === hidden) return;
          // Update only the fields changed from the layout the user saw.
          if (hidden === saved[id]) return;
          var inherited = key === taxonKey && typeof globalPreference[id] === 'boolean' ? globalPreference[id] : defaultHidden(id);
          if (hidden !== inherited) changes[id] = hidden;
          else if (typeof saved[id] === 'boolean') changes[id] = null;
        });
        return updatePreference(key, function (latest) {
          Object.keys(changes).forEach(function (id) {
            if (changes[id] === null) delete latest[id];
            else latest[id] = changes[id];
          });
          return latest;
        });
      },
      reset: function (scope) {
        var key = scope === 'taxon' ? taxonKey : storageKey;
        if (key) return updatePreference(key, function () { return null; });
      }
    } : null;

    var changed = restore || previous.exclusions.size !== exclusions.size ||
      Array.from(exclusions).some(function (id) { return !previous.exclusions.has(id); });
    Object.keys(columns).forEach(function (id) {
      var column = columns[id];
      if (column.unhidable) return;
      if (!restore && previous.defaults[id] === defaults[id] && previous.exclusions.has(id) === exclusions.has(id)
          && previous.preference[id] === preference[id]) return;
      var hidden = defaultHidden(id);
      if (!exclusions.has(id) && typeof preference[id] === 'boolean') hidden = preference[id];
      if (hidden !== !!column.hidden) {
        grid.toggleColumnHiddenState(id, hidden);
        changed = true;
      }
    });
    var loading = storageKey && ColumnPreferenceStore.load(user);
    if (loading) {
      loading.then(function () {
        if (grid._columnLayout === layout && applySavedLayout(false) && grid.domNode) {
          on.emit(grid.domNode, 'select-columns-options-change', {});
        }
      }, function () {
        // Continue using the browser cache if Workspace is unavailable.
      });
    }
    return changed;
  }

  return { apply: apply };
});
