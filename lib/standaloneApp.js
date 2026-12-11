/**
 * Run BV-BRC as a Home Screen app on a phone (`enableStandaloneApp`).
 *
 * A page cannot make iPhone Safari go full screen; the only way to lose the
 * browser's address and tab bars is to be launched from the Home Screen as a
 * standalone app. That needs a web app manifest with `display: standalone` and,
 * for iOS, a few meta tags. See PLAN-phone-standalone-app.md.
 *
 * With the flag off (the default) the page keeps the old two-field manifest and
 * none of the new tags, so nothing changes until an operator turns it on.
 */

const ICON_DIR = '/public/patric/images/app-icons/';
const THEME_COLOR = '#015994'; // the site header blue (bv-brc.css)

function enabled(value) {
  return value === true || value === 'true';
}

const DEFAULT_NAME = 'BV-BRC';

/**
 * The name under the Home Screen icon (`standaloneAppName`), so alpha and beta can
 * say "BV-BRC alpha" and sit next to production's icon. Plain text, trimmed, and
 * kept short: iOS truncates around 12-15 characters under the icon anyway.
 */
function appName(value) {
  if (typeof value !== 'string') return DEFAULT_NAME;
  const name = value.replace(/[\u0000-\u001f<>"]/g, '').trim().slice(0, 30);
  return name || DEFAULT_NAME;
}

function manifest(on, nameValue) {
  if (!on) {
    // what public/manifest.json has always said
    return { short_name: 'PATRIC', name: 'The Pathosystems Resource Integration Center(PATRIC)' };
  }
  const short = appName(nameValue);
  return {
    name: short === DEFAULT_NAME ? 'BV-BRC: Bacterial and Viral Bioinformatics Resource Center' : short,
    short_name: short,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: THEME_COLOR,
    icons: [
      { src: ICON_DIR + 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: ICON_DIR + 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: ICON_DIR + 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
    ]
  };
}

module.exports = { enabled, manifest, appName, DEFAULT_NAME, ICON_DIR, THEME_COLOR };
