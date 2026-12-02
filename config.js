const nconf = require('nconf');
const path = require('path');

const defaults = {
  'http_port': 3000,
  'application_id': 'patric3',
  'p3_clientId': 'patric3',
  'p3_clientSecret': 'patric3',
  'appLabel': 'dev',
  'newsFeedRSS': 'https://docs.patricbrc.org/news.rss',
  'sessionTTL': 2628000000,
  'workspaceServiceURL': 'https://p3.theseed.org/services/Workspace',
  'appServiceURL': 'https://p3.theseed.org/services/app_service',
  appBaseURL: 'https://www.patricbrc.org',
  'homologyServiceURL': 'https://p3.theseed.org/services/homology_service',
  'genomedistanceServiceURL': 'https://p3.theseed.org/services/minhash_service',
  'compareregionServiceURL': 'https://p3.theseed.org/services/compare_regions',
  'probModelSeedServiceURL': 'https://p3.theseed.org/services/ProbModelSEED', // only for status dashboard
  'shockServiceURL': 'https://p3.theseed.org/services/shock_api', // only for status dashboard
  dataServiceURL: 'https://p3.theseed.org/services/data_api',
  accountURL: 'http://user.patric.local:3002/',
  docsServiceURL: 'https://www.bv-brc.org/docs/',
  userServiceURL: '',
  'copilotApiURL': 'https://www.bv-brc.org/services/copilot-api/copilot-api/chatbrc',
  'copilotDbURL': 'https://www.bv-brc.org/services/copilot-api/copilot-api/db',
  'workflow_url': 'https://dev-7.bv-brc.org/api/v1',
  'copilotEnablePublications': false,
  'copilotEnableEnhancePrompt': false,
  'copilotEnableShowPromptDetails': false,
  'copilotEnableModelSelector': false,
  'copilotEnableRagSelector': false,
  localStorageCheckInterval: 86400,
  cartoBasemapApiKey: '',
  enableDevTools: false,
  // Retry Data API 429/503 responses with backoff, per BV-BRC-API
  // Docs/CLIENT-429.md. Off by default: enabling it routes all dojo/request
  // traffic through p3/util/throttledRequest, so it wants a soak on a
  // deployment before being turned on everywhere.
  enableThrottleRetry: false,
  // Serve the Influenza Research Database style entry pages under /ird
  // (routes/ird.js). Off by default; when off, /ird is an ordinary 404.
  enableIrdShell: false,
  // Serve the IRD search forms (/ird/search/...) inside the app with the IRD
  // banner. Separate from enableIrdShell so the shell can be on without them;
  // also requires enableIrdShell. Off by default.
  enableIrdSearch: false,
  // Page the data grids with Solr cursor marks and infinite scroll instead of
  // numbered pages and offsets. Offset paging gets slower the deeper it goes
  // (19 s at row 2,000,000 against 1.5 s for a cursor page at any depth), and
  // the production proxy blocks deep offsets sent in the query string. Off by
  // default; see PLAN-cursor-infinite-scroll.md.
  useCursorPaging: false,
  // Rows fetched per API request by the infinite-scroll grids: the first page,
  // then every later page. On the joined (non-genome) grids a request costs
  // about the same at 200 rows or 1,000 (the genome() join dominates, ~4-7 s on
  // alpha), so a larger cursorPageRows means fewer waits while scrolling. The
  // grid still draws 200 rows at a time; extra rows wait in a cache. 25-5000.
  cursorFirstPageRows: 200,
  cursorPageRows: 200,
  // Show each row's position (1, 2, 3, ...) in a "#" column at the left of the
  // API-backed list grids (PageGrid). Display only: never downloaded, copied
  // or saved in a column set. Off by default.
  showRowNumbers: false,
  // Banner(s) shown under the top navigation on every page: a string, an
  // object { text | html, level: warning|info|alert, dismissible, start, end },
  // or an array of those. See lib/siteBanner.js. Takes effect on restart.
  siteBanner: null,
  // Let phone users add BV-BRC to the Home Screen and open it without the
  // browser's address and tab bars (a manifest with display: standalone plus the
  // iOS meta tags). Off by default. See lib/standaloneApp.js.
  enableStandaloneApp: false,
  // The name shown under the Home Screen icon, e.g. "BV-BRC alpha" on alpha so it
  // can sit next to production's. Default "BV-BRC". Needs enableStandaloneApp.
  standaloneAppName: null,
  // Public workspace folders offered to everyone, including signed-out visitors:
  // the Workspaces menu links to them, and they are what a signed-out visitor
  // sees on the Public Workspaces page (the Workspace service will not list
  // public workspaces for an unauthenticated caller). Each is a path or
  // { path, label }; see lib/featuredFolders.js. [] shows none.
  featuredPublicFolders: [
    { path: '/ARWattam@patricbrc.org/BV-BRC Workshop', label: 'BV-BRC Workshop' }
  ],
  // Workspace folder holding the shipped FASTA header format presets (NCBI,
  // GISAID, ...) offered in the download wizard's FASTA options step. One
  // JSON file per preset, so a curator can add a format without a release.
  //
  // Empty by default: a deployment that has not created the folder simply
  // shows no presets, and users keep their own saved formats. The folder is
  // read with Workspace.ls, which needs no token for a public path, so
  // presets are available to signed-out users too.
  //
  // Note that ls on a nonexistent path returns an empty result rather than an
  // error, so a typo here degrades silently -- the client logs a warning when
  // a configured path yields nothing.
  fastaFormatPresetsPath: '',
  reportProblemEmailAddress: 'help@bv-brc.org',
  sequenceSubmissionNotificationEmailAddress: ['gbsubmit@bvbrc.org'],
  // Folder paths (relative to workspace root) to exclude from the output folder dropdown selector
  // These system folders should not be used as output destinations
  // Paths are matched from the start of the directory portion (e.g., '/Genome Groups' excludes /user/home/Genome Groups)
  workspaceSelectorExcludeFolders: ['/CopilotDownloads'],
  'email': {
    'localSendmail': false,
    'defaultFrom': 'BV-BRC <do-not-reply@bv-brc.org>',
    'defaultSender': 'BV-BRC <do-not-reply@bv-brc.org>',
    'host': '',
    'port': 25
  },
  proxy: {
    'brcdownloads': 'http://brcdownloads.patricbrc.org'
  },
  linkedinConfigFile: path.join(__dirname, 'linkedin.txt')
};

const config_filename = 'p3-web.conf';
const config_file = path.join(__dirname, config_filename);

module.exports = nconf.argv().env().file(config_file).defaults(defaults);
