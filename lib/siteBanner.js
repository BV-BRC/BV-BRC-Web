/**
 * Site banners from configuration (`siteBanner` in p3-web.conf), shown under
 * the top navigation by views/bv-brc-header.ejs.
 *
 * Banners used to be commented-out <div>s in that template, switched on by
 * editing it on the branch in question -- which then conflicted with every
 * merge between lanes. Config is per deployment and never merged.
 *
 * Accepted forms:
 *
 *   "siteBanner": "Plain text message"
 *   "siteBanner": { "text": "...", "level": "info", "dismissible": true,
 *                   "start": "2026-12-05T08:00:00-06:00",
 *                   "end":   "2026-12-06T12:00:00-06:00" }
 *   "siteBanner": [ {...}, "..." ]          several at once
 *
 *   text         plain text; HTML-escaped by the template
 *   html         trusted markup instead of text (e.g. a link); only for
 *                content the operator writes, never user input
 *   level        "warning" (default, the yellow box), "info" or "alert"
 *   dismissible  show a close button; the choice is remembered per browser
 *                and banner (localStorage), so a changed message shows again
 *   start / end  only shown between these times (any Date-parsable string).
 *                Lets a maintenance notice be staged ahead and expire itself.
 *   id           key for remembering a dismissal; defaults to a hash of the
 *                content, so editing the message re-shows it
 *
 * A value from argv or the environment arrives as a string: one that looks
 * like JSON (starts with { or [) is parsed, anything else is plain text.
 *
 * Config is read at startup, so a change takes effect on restart -- no code
 * change and nothing to merge.
 */

const crypto = require('crypto');

const LEVELS = ['warning', 'info', 'alert'];

function warn(msg) {
  console.warn('siteBanner: ' + msg);
}

function parseTime(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const t = new Date(value).getTime();
  if (isNaN(t)) {
    warn('ignoring unparseable ' + label + ' ' + JSON.stringify(value));
    return null;
  }
  return t;
}

function one(entry) {
  if (typeof entry === 'string') {
    entry = { text: entry };
  }
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    warn('ignoring entry that is not a string or object: ' + JSON.stringify(entry));
    return null;
  }
  const text = typeof entry.text === 'string' ? entry.text.trim() : '';
  const html = typeof entry.html === 'string' ? entry.html.trim() : '';
  if (!text && !html) {
    warn('ignoring entry with no text or html');
    return null;
  }
  let level = entry.level || 'warning';
  if (LEVELS.indexOf(level) < 0) {
    warn('unknown level ' + JSON.stringify(level) + '; using "warning"');
    level = 'warning';
  }
  const content = html || text;
  const id = (typeof entry.id === 'string' && entry.id.trim())
    || crypto.createHash('sha1').update(level + '\n' + content).digest('hex').slice(0, 12);
  return {
    id: id.replace(/[^A-Za-z0-9_-]/g, '_'),
    text: html ? '' : text,
    html: html,
    level: level,
    dismissible: entry.dismissible === true || entry.dismissible === 'true',
    start: parseTime(entry.start, 'start'),
    end: parseTime(entry.end, 'end')
  };
}

/** Every well-formed banner in the config value, in order. */
function normalize(value) {
  if (value === undefined || value === null || value === '' || value === false) return [];
  if (typeof value === 'string') {
    const s = value.trim();
    if (s.charAt(0) === '{' || s.charAt(0) === '[') {
      try {
        value = JSON.parse(s);
      } catch (e) {
        warn('value looks like JSON but does not parse; showing it as text');
        value = s;
      }
    }
  }
  const list = Array.isArray(value) ? value : [value];
  return list.map(one).filter(Boolean);
}

/** The banners to show at `now` (ms since epoch; defaults to the current time). */
function active(value, now) {
  const t = typeof now === 'number' ? now : Date.now();
  return normalize(value).filter(function (b) {
    return (b.start === null || t >= b.start) && (b.end === null || t < b.end);
  });
}

module.exports = { normalize, active, LEVELS };
