/**
 * Featured public workspace folders (`featuredPublicFolders` in p3-web.conf).
 *
 * Signed-out visitors can read a public workspace folder if they have its path,
 * but the Workspace service will not LIST public workspaces for them (an
 * unauthenticated `ls /` returns nothing, on purpose: it would expose owners'
 * usernames). So the "Public Workspaces" page has nothing to show them. This
 * list is what an operator chooses to show instead, and what the Workspaces
 * menu links to. It reveals only what the operator names.
 *
 *   "featuredPublicFolders": [
 *     { "path": "/ARWattam@patricbrc.org/BV-BRC Workshop", "label": "BV-BRC Workshop" },
 *     "/someone@patricbrc.org/Course Data"
 *   ]
 *
 *   path   /<owner>/<workspace>[/<folder>...] as the Workspace service knows it.
 *          A leading /public (the website's URL prefix, which the service has
 *          never heard of) is accepted and dropped.
 *   label  menu text; defaults to the last path segment.
 *
 * A value from argv or the environment arrives as a string: one that starts
 * with [ or { is parsed as JSON, anything else is taken as a single path.
 *
 * Each result also carries `href`, the website link, so the template and the
 * client need no path-encoding logic of their own.
 */

function warn(msg) {
  console.warn('featuredPublicFolders: ' + msg);
}

/** '/public/a/b c' -> '/a/b c'; returns null when it is not a usable folder path. */
function cleanPath(value) {
  if (typeof value !== 'string') return null;
  let p = '/' + value.trim().replace(/^\/+/, '').replace(/\/{2,}/g, '/');
  p = p.replace(/\/+$/, '');
  if (/^\/public(\/|$)/.test(p)) p = p.slice('/public'.length);
  const parts = p.split('/').filter(Boolean);
  // owner + workspace at least: '/owner' alone is a user, not a folder to show
  if (parts.length < 2 || parts.indexOf('..') >= 0 || parts.indexOf('.') >= 0) return null;
  return '/' + parts.join('/');
}

/** The website link for a service path: /workspace/public/<owner>/<each segment encoded>. */
function hrefFor(path) {
  return '/workspace/public' + path.split('/').filter(Boolean).map(function (s) {
    return '/' + encodeURIComponent(s);
  }).join('');
}

function one(entry) {
  if (typeof entry === 'string') entry = { path: entry };
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    warn('ignoring entry that is not a path or object: ' + JSON.stringify(entry));
    return null;
  }
  const path = cleanPath(entry.path);
  if (!path) {
    warn('ignoring entry with an unusable path ' + JSON.stringify(entry.path)
      + ' (expected /<owner>/<workspace>[/<folder>...])');
    return null;
  }
  const last = path.split('/').pop();
  const label = (typeof entry.label === 'string' && entry.label.trim()) || last;
  return { path: path, label: label, href: hrefFor(path) };
}

/** Every well-formed entry in the config value, in order, without duplicate paths. */
function normalize(value) {
  if (value === undefined || value === null || value === '' || value === false) return [];
  if (typeof value === 'string') {
    const s = value.trim();
    if (s.charAt(0) === '[' || s.charAt(0) === '{') {
      try {
        value = JSON.parse(s);
      } catch (e) {
        warn('value looks like JSON but does not parse; ignoring it');
        return [];
      }
    }
  }
  const seen = {};
  return (Array.isArray(value) ? value : [value]).map(one).filter(function (e) {
    if (!e || seen[e.path]) return false;
    seen[e.path] = true;
    return true;
  });
}

module.exports = { normalize, cleanPath, hrefFor };
