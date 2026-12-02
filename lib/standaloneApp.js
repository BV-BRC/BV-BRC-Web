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

function manifest(on) {
  if (!on) {
    // what public/manifest.json has always said
    return { short_name: 'PATRIC', name: 'The Pathosystems Resource Integration Center(PATRIC)' };
  }
  return {
    name: 'BV-BRC: Bacterial and Viral Bioinformatics Resource Center',
    short_name: 'BV-BRC',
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

module.exports = { enabled, manifest, ICON_DIR, THEME_COLOR };
