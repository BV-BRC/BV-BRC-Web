var config = require('./config');
if (config.get('newrelic_license_key')) {
  require('newrelic');
}
var express = require('express');
var path = require('path');
var favicon = require('serve-favicon');
var logger = require('morgan');
var cookieParser = require('cookie-parser');
var packageJSON = require('./package.json');
var routes = require('./routes/index');
var users = require('./routes/users');
var reportProblem = require('./routes/reportProblem');
var notifySubmitSequence = require('./routes/notifySubmitSequence');
var linkedin = require('./routes/linkedin');
var google = require('./routes/google');
var workspace = require('./routes/workspace');
var outbreaks = require('./routes/outbreaks');
var ird = require('./routes/ird');
var viewers = require('./routes/viewers');
var auspice = require('./routes/auspice');
var remotePage = require('./routes/remotePage');
var search = require('./routes/search');
var contentViewer = require('./routes/content');
var apps = require('./routes/apps');
var uploads = require('./routes/uploads');
var jobs = require('./routes/jobs');
var systemStatus = require('./routes/systemStatus');
var help = require('./routes/help');
var app = express();
var httpProxy = require('http-proxy');
var apiProxy = httpProxy.createProxyServer();

// Trust the first proxy hop (reverse proxy like nginx/Apache)
// This is required for express-rate-limit to correctly identify client IPs
// when running behind a proxy that sets X-Forwarded-For
app.set('trust proxy', 1);

// Security middleware imports
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { sanitizeUrlPath } = require('./lib/securityUtils');
const siteBanner = require('./lib/siteBanner');
const standaloneApp = require('./lib/standaloneApp');
const featuredFolders = require('./lib/featuredFolders');

// Rate limiters for different route types
const problemReportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 requests per window per IP
  message: { error: 'Too many problem reports submitted. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false
});

const feedLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 30, // 30 requests per minute per IP
  message: { error: 'Too many feed requests. Please slow down.' },
  standardHeaders: true,
  legacyHeaders: false
});

// view engine setup
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');
app.use(favicon(path.join(__dirname, '/public/favicon.ico'), { maxAge: '365d' }));
app.use(logger('dev'));
app.use(cookieParser(config.get('cookieSecret')));

// Security headers with Helmet
// CSP is disabled due to incompatibility with Dojo framework
// Other important security headers are still applied:
// - X-Frame-Options (prevents clickjacking)
// - X-Content-Type-Options (prevents MIME sniffing)
// - Strict-Transport-Security (enforces HTTPS)
// - X-DNS-Prefetch-Control
// - Referrer-Policy
app.use(helmet({
  contentSecurityPolicy: false,  // Disabled - Dojo framework incompatible
  crossOriginEmbedderPolicy: false,  // Allow embedded content
  crossOriginResourcePolicy: { policy: "cross-origin" },
  hsts: {
    maxAge: 31536000,  // 1 year in seconds
    includeSubDomains: true,
    preload: true
  }
}));

// Block access to demo directories with legacy/vulnerable jQuery versions
app.use(['/js/jDataView/demo', '/js/phyloview/testTree.html'], function(req, res) {
  res.status(404).send('Not Found');
});

var queryLogDir = config.get('queryLogDir');
if (queryLogDir) {
  var queryLogger = require('./lib/queryLogger');
  var queryLogRoutes = require('./routes/queryLog');
  queryLogger.sessionManager.init(queryLogDir);
  app.use('/_querylog', queryLogRoutes(queryLogger.sessionManager));
  // A mount path must be a path. alpha/beta/production set dataServiceURL to an absolute URL
  // ("https://alpha.bv-brc.org/api"); Express 4 accepted that and the middleware simply never matched,
  // Express 5 throws at startup ("Missing parameter name"). Keep the old behaviour (no mount) for an absolute URL
  // rather than silently start buffering API bodies, and say so.
  var dataServiceMount = config.get('dataServiceURL');
  if (typeof dataServiceMount === 'string' && dataServiceMount.charAt(0) === '/') {
    app.use(dataServiceMount,
      express.raw({ type: '*/*', limit: '10mb' }),
      queryLogger.middleware()
    );
  } else {
    console.warn('queryLogDir is set but dataServiceURL (' + dataServiceMount + ') is not a local path; ' +
      'API requests are not query-logged by this process');
  }
}

const proxyConfig = config.get('proxyConfig');
if (proxyConfig) {
  const proxy = require("express-http-proxy");
  var prox;

  for (const prox of proxyConfig) {
    console.log(prox);
    app.use(prox.local, proxy(prox.site, {
      proxyReqPathResolver: req => req.originalUrl.replace(prox.local, ""),
      https: prox.site.startsWith('https')
    }));
  }
}

app.use(function (req, res, next) {
  // console.log("Config.production: ", config.production);
  // console.log("Session Data: ", req.session);
  req.config = config;
  req.production = config.get('production') || false;
  req.productionLayers = [
    'p3/layer/core'
  ];
  req.package = packageJSON;

  // Sanitize originalUrl for safe use in templates (prevents XSS in canonical URLs)
  req.safeOriginalUrl = sanitizeUrlPath(req.originalUrl || '');

  // Banners under the top navigation, from config (lib/siteBanner.js), filtered
  // to those whose start/end window includes now.
  req.siteBanners = siteBanner.active(config.get('siteBanner'));
  req.standaloneApp = standaloneApp.enabled(config.get('enableStandaloneApp'));
  req.standaloneAppName = standaloneApp.appName(config.get('standaloneAppName'));

  // var authToken = "";
  // var userProf = "";
  req.applicationOptions = {
    version: '3.0',
    gaID: config.get('gaID') || false,
    uaID: config.get('uaID') || false,
    probModelSeedServiceURL: config.get('probModelSeedServiceURL'), // for dashboard
    shockServiceURL: config.get('shockServiceURL'), // for dashboard
    workspaceServiceURL: config.get('workspaceServiceURL'),
    workspaceDownloadServiceURL: config.get('workspaceDownloadServiceURL'),
    appBaseURL: config.get('appBaseURL'),
    appServiceURL: config.get('appServiceURL'),
    dataServiceURL: config.get('dataServiceURL'),
    homologyServiceURL: config.get('homologyServiceURL'),
    mailinglistURL: config.get("mailinglistURL"),
    genomedistanceServiceURL: config.get('genomedistanceServiceURL'),
    compareregionServiceURL: config.get('compareregionServiceURL'),
    docsServiceURL: config.get('docsServiceURL'),
    enableDevTools: config.get('enableDevTools'),
    accountURL: config.get('accountURL'),
    appLabel: config.get('appLabel'),
    jiraLabel: config.get('jiraLabel'),
    appVersion: packageJSON.version,
    userServiceURL: config.get('userServiceURL'),
    copilotApiURL: config.get('copilotApiURL') || false,
    copilotDbURL: config.get('copilotDbURL') || false,
    workflow_url: config.get('workflow_url') || false,
    copilotEnablePublications: config.get('copilotEnablePublications') || false,
    copilotEnableEnhancePrompt: config.get('copilotEnableEnhancePrompt') || false,
    copilotEnableModelSelector: config.get('copilotEnableModelSelector') || false,
    copilotEnableRagSelector: config.get('copilotEnableRagSelector') || false,
    copilotEnableShowPromptDetails: config.get('copilotEnableShowPromptDetails') || false,
    localStorageCheckInterval: config.get('localStorageCheckInterval'),
    workspaceSelectorExcludeFolders: config.get('workspaceSelectorExcludeFolders') || [],
    cartoBasemapApiKey: config.get('cartoBasemapApiKey') || '',
    queryLoggingEnabled: !!config.get('queryLogDir'),
    enableThrottleRetry: config.get('enableThrottleRetry') || false,
    enableIrdSearch: config.get('enableIrdSearch') === true || config.get('enableIrdSearch') === 'true',
    useCursorPaging: config.get('useCursorPaging') || false,
    cursorFirstPageRows: config.get('cursorFirstPageRows'),
    cursorPageRows: config.get('cursorPageRows'),
    showRowNumbers: config.get('showRowNumbers') === true || config.get('showRowNumbers') === 'true',
    featuredPublicFolders: featuredFolders.normalize(config.get('featuredPublicFolders')),
    fastaFormatPresetsPath: config.get('fastaFormatPresetsPath') || ''
  };
  // console.log("Application Options: ", req.applicationOptions);
  next();
});

var proxies = config.get('proxy');

app.use('/p/:proxy/', function (req, res, next) {
  if (proxies[req.params.proxy]) {
    apiProxy.web(req, res, { target: proxies[req.params.proxy] });
  } else {
    next();
  }
});

app.use('/portal/portal/patric/Home', [
  function (req, res, next) {
    console.log('Got Portal Request');
    next();
  },
  express.static(path.join(__dirname, 'public/cached.html'))
]);

app.use(/^.*jbrowse\.conf/, express.static(path.join(__dirname, 'public/js/jbrowse.conf')));

const staticHeaders = {
  maxage: '356d',
  setHeaders: function (res, path) {
    // Append 'immutable' to existing Cache-Control header set by Express
    var existingCacheControl = res.getHeader('Cache-Control');
    if (existingCacheControl) {
      res.setHeader('Cache-Control', existingCacheControl + ', immutable');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=30758400, immutable');
    }
    var d = new Date();
    d.setYear(d.getFullYear() + 1);
    res.setHeader('Expires', d.toGMTString())
  }
}

app.use('/js/' + packageJSON.version + '/', [
  express.static(path.join(__dirname, 'public/js/release/'), staticHeaders),
  express.static(path.join(__dirname, 'public/js/'),staticHeaders)
]);

app.use('/js/', express.static(path.join(__dirname, 'public/js/'), {
  maxage: config.get('production') ? '365d' : '1h',
  setHeaders: function (res, path) {
    var d = new Date();
    if (config.get('production')) {
      d.setYear(d.getFullYear() + 1);
    } else {
      d.setHours(d.getHours() + 1);
    }
    res.setHeader('Expires', d.toGMTString());
  }
}));
app.use('/patric/images', express.static(path.join(__dirname, 'public/patric/images/'), {
  maxage: '365d',
  setHeaders: function (res, path) {
    var existingCacheControl = res.getHeader('Cache-Control');
    if (existingCacheControl) {
      res.setHeader('Cache-Control', existingCacheControl + ', immutable');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
    var d = new Date();
    d.setYear(d.getFullYear() + 1);
    res.setHeader('Expires', d.toGMTString());
  }
}));
app.use('/public/pdfs/', [
  function (req, res, next) {
    res.redirect('https://docs.patricbrc.org/tutorial/');
  }
]);
app.use('/patric/', express.static(path.join(__dirname, 'public/patric/'), {
  maxage: '365d',
  setHeaders: function (res, path) {
    var d = new Date();
    d.setYear(d.getFullYear() + 1);
    res.setHeader('Expires', d.toGMTString());
  }
}));
// The manifest depends on enableStandaloneApp, so it is generated rather than
// served from public/. Short cache: the flag can change on restart.
app.get('/manifest.webmanifest', function (req, res) {
  res.type('application/manifest+json');
  res.set('Cache-Control', 'public, max-age=3600');
  res.send(JSON.stringify(standaloneApp.manifest(standaloneApp.enabled(config.get('enableStandaloneApp')), config.get('standaloneAppName'))));
});
app.use('/public/', express.static(path.join(__dirname, 'public/'), {
  maxage: '365d',
  setHeaders: function (res, path) {
    var d = new Date();
    d.setYear(d.getFullYear() + 1);
    res.setHeader('Expires', d.toGMTString());
  }
}));
app.use('/', routes);
// app.use('/home-prev', prevHome);
app.post('/reportProblem', problemReportLimiter, reportProblem);
app.post('/notifySubmitSequence', problemReportLimiter, notifySubmitSequence);
app.use('/linkedin', feedLimiter, linkedin);
app.use('/google', feedLimiter, google);
app.use('/workspace', workspace);
app.use('/content', contentViewer);
app.use('/webpage', contentViewer);
app.use('/user', contentViewer);
app.use('/sulogin', contentViewer);
app.use('/login', contentViewer);
app.use('/register', contentViewer);
app.use('/verify_refresh', contentViewer);
app.use('/verify_failure', contentViewer);
app.use('/remote', remotePage);
app.use('/outbreaks', outbreaks);
app.use('/ird', ird);
app.use('/view', viewers);
app.use('/search', search);
app.use('/searches', search);
app.use('/app', apps);
app.use('/job', jobs);
app.use('/status', systemStatus);  // system status page
app.use('/help', help);
app.use('/uploads', uploads);
app.use('/users', users);
app.use('/vendor/gexf-js', express.static(path.join(__dirname, 'node_modules', 'gexf-js')));


// Embedded Nextstrain/Auspice viewer
app.use('/charon', auspice);
// Use the custom Auspice build produced by `npm run build:nextstrain` (output: ./dist)
var auspiceDist = path.join(__dirname, 'public/js/auspice-custom/dist');
// Keep favicon served from the Auspice package itself
// Auspice runtime loads chunks at /dist/* (absolute); serve same assets at both paths
app.use('/dist', express.static(auspiceDist));
app.use('/nextstrain-viewer/dist', express.static(auspiceDist));
// Serve the Auspice index.html for any route under /nextstrain-viewer
// so client-side routing (e.g. /nextstrain-viewer/dengue/all) works.
function sendAuspiceIndex(req, res) {
  var fs = require('fs');
  var indexPath = path.join(auspiceDist, 'index.html');
  fs.readFile(indexPath, 'utf8', function (err, html) {
    if (err) {
      res.setHeader('Cache-Control', 'no-cache');
      res.type('html').status(200).send(
        '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Nextstrain viewer</title></head><body style="font-family:sans-serif;padding:2rem;max-width:40em;">' +
        '<h1>Nextstrain viewer not built</h1>' +
        '<p>The embedded Nextstrain/Auspice viewer has not been built yet. Build it with:</p>' +
        '<pre style="background:#f0f0f0;padding:0.75rem;">npm run build:nextstrain</pre>' +
        '<p>Optional: add datasets under <code>./datasets/</code> and run the build to view them here.</p>' +
        '</body></html>'
      );
      return;
    }
    html = html.replace(/href="\/favicon\.png"/g, 'href="/nextstrain-viewer/favicon.png"');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.type('html').send(html);
  });
}
app.get(['/nextstrain-viewer', '/nextstrain-viewer/', '/nextstrain-viewer/{*splat}'], sendAuspiceIndex);

// MTB Taxon Overview Route
app.use('/pathogens/mtb', [
  function (req, res, next) {
    res.redirect('/view/Taxonomy/1773#view_tab=overview');
  }
]);

// catch 404 and forward to error handler
app.use(function (req, res, next) {
  var err = new Error('Not Found');
  err.status = 404;
  next(err);
});

// error handlers

// development error handler
// will print stacktrace only in true development environment
if (app.get('env') === 'development') {
  app.use(function (err, req, res, next) {
    // Log full error for debugging
    console.error('Development error:', err);
    res.status(err.status || 500);
    res.render('error', {
      message: err.message,
      // Double-check NODE_ENV to prevent accidental exposure
      error: process.env.NODE_ENV === 'development' ? err : {}
    });
  });
}

// production error handler
// no stacktraces leaked to user
app.use(function (err, req, res, next) {
  res.status(err.status || 500);
  res.render('error', {
    message: err.message,
    error: {}
  });
});

module.exports = app;
