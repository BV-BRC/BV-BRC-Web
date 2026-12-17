#!/usr/bin/env node
'use strict'
/**
 * test-mail-transport.js — validate a nodemailer upgrade against the website's real mail paths.
 *
 * routes/reportProblem.js and routes/notifySubmitSequence.js both build the same SMTP
 * transport from config `email` and send with callback-style sendMail. This script
 * reproduces those transport options and message shapes EXACTLY, and runs them through
 * one or two nodemailer builds (normally the installed 9.x and a candidate 10.x):
 *
 *   SINK MODE (default; nothing leaves the machine)
 *     A local fake SMTP server plays five scenarios, run against each version:
 *       ok                 plain delivery; the sink must receive the message and attachment
 *       refuse-sender      MAIL FROM answered 550 (a relay rejecting a user's From)
 *       refuse-recipient   RCPT TO answered 550
 *       drop-at-connect    connection closed before the 220 greeting
 *       drop-in-data       connection closed in the middle of DATA
 *     Each must reach the sendMail callback EXACTLY ONCE, with the expected success or
 *     error, within the timeout. A callback that never fires is how a hung request
 *     starts. Credentials are never sent to the sink: if config has a username, dummy
 *     credentials are used so the AUTH path is still exercised.
 *
 *   SEND MODE (--send): real mail through the configured relay
 *     Per version, sends both shapes to --to (default bob@rdolson.org):
 *       notify   notifySubmitSequence shape: From = email.defaultFrom
 *       report   reportProblem shape: From = the reporting user's address
 *                (default: the recipient), Sender = defaultFrom, plus an attachment
 *     Subjects carry the nodemailer version, the shape, the host and a timestamp, so
 *     each arriving message says exactly what produced it.
 *
 * USAGE (on the host to validate, from the website checkout so config.js finds the real
 * p3-web.conf):
 *
 *   # candidate version, installed OUTSIDE the checkout (does not touch node_modules)
 *   npm install --prefix /tmp/nm10 --no-save nodemailer@10.1.4
 *
 *   node scripts/test-mail-transport.js --nm10 /tmp/nm10            # sink scenarios
 *   node scripts/test-mail-transport.js --nm10 /tmp/nm10 --send     # + real sends
 *
 * Options:
 *   --nm10 DIR            candidate nodemailer: an npm --prefix dir, a node_modules dir,
 *                         or the package dir itself. Omit to test only the installed one.
 *   --send                also send real mail through the configured relay
 *   --to ADDR             recipient for --send (default bob@rdolson.org)
 *   --report-from ADDR    From for the report shape (default: same as --to)
 *   --repo DIR            website checkout to load config.js / node_modules from
 *                         (default: the current directory if it has config.js,
 *                         else this script's parent directory)
 *   --smtp-host H / --smtp-port P   override the relay for --send
 *   --timeout MS          per-send timeout (default 60000)
 *   --verbose             print nodemailer's SMTP conversation (credentials are masked
 *                         by nodemailer, but treat the output as sensitive anyway)
 *
 * Exit status: 0 when every scenario and send behaved as expected, 1 otherwise.
 */

const fs = require('fs')
const os = require('os')
const net = require('net')
const path = require('path')

// ---------------------------------------------------------------- arguments

function parseArgs (argv) {
  const o = {
    to: 'bob@rdolson.org', send: false, verbose: false, timeout: 60000, repo: null
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const val = () => {
      const v = argv[++i]
      if (v === undefined) { console.error(`${a} needs a value`); process.exit(2) }
      return v
    }
    if (a === '--send') o.send = true
    else if (a === '--verbose') o.verbose = true
    else if (a === '--nm10') o.nm10 = val()
    else if (a === '--to') o.to = val()
    else if (a === '--report-from') o.reportFrom = val()
    else if (a === '--repo') o.repo = path.resolve(val())
    else if (a === '--smtp-host') o.smtpHost = val()
    else if (a === '--smtp-port') o.smtpPort = parseInt(val(), 10)
    else if (a === '--timeout') o.timeout = parseInt(val(), 10)
    else if (a === '-h' || a === '--help') {
      console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 58).map(l => l.replace(/^ \* ?/, '')).join('\n'))
      process.exit(0)
    } else { console.error(`unknown option: ${a} (try --help)`); process.exit(2) }
  }
  if (!o.repo) o.repo = defaultRepo()
  if (!fs.existsSync(path.join(o.repo, 'config.js'))) {
    console.error(`no config.js in ${o.repo}: run this from the website checkout, or pass --repo DIR`)
    process.exit(2)
  }
  return o
}

// The checkout to load config.js and node_modules from: the current directory when it is
// one (the documented way to run this, and it works for a copy of the script kept
// anywhere), otherwise the directory above this script (scripts/ inside a checkout).
function defaultRepo () {
  if (fs.existsSync(path.join(process.cwd(), 'config.js'))) return process.cwd()
  return path.resolve(__dirname, '..')
}

const opts = parseArgs(process.argv.slice(2))

// ---------------------------------------------------------------- config + versions

function loadConfig (repo) {
  // config.js resolves p3-web.conf next to itself, exactly as the routes see it. It also
  // runs nconf.argv(), which turns this script's flags into harmless extra keys; none of
  // the flag names collide with a config key the mail path reads.
  const config = require(path.join(repo, 'config'))
  return {
    email: config.get('email') || {},
    reportTo: config.get('reportProblemEmailAddress'),
    sequenceTo: config.get('sequenceSubmissionNotificationEmailAddress')
  }
}

function loadNodemailer (spec, repo) {
  const candidates = spec
    ? [path.join(spec, 'node_modules', 'nodemailer'), path.join(spec, 'nodemailer'), spec]
    : [path.join(repo, 'node_modules', 'nodemailer')]
  for (const dir of candidates) {
    const pj = path.join(dir, 'package.json')
    if (fs.existsSync(pj) && JSON.parse(fs.readFileSync(pj, 'utf8')).name === 'nodemailer') {
      return { lib: require(dir), version: JSON.parse(fs.readFileSync(pj, 'utf8')).version, dir }
    }
  }
  throw new Error(`no nodemailer package found at ${candidates.join(' or ')}`)
}

// ---------------------------------------------------------------- the routes' shapes

// Identical to the transportOpts block in routes/reportProblem.js and
// routes/notifySubmitSequence.js. Keep it that way: the point is to test what they do.
function routeTransportOpts (mailconf, { host, port, auth } = {}) {
  const transportOpts = {
    host: host || mailconf.host || 'localhost',
    port: port || mailconf.port || 25,
    debug: true
  }
  if (auth !== undefined ? auth : mailconf.username) {
    transportOpts.auth = auth || { user: mailconf.username, pass: mailconf.password }
  }
  transportOpts.tls = { rejectUnauthorized: true }
  if (opts.verbose) transportOpts.logger = true
  return transportOpts
}

function notifyMessage (mailconf, to, label) {
  return {
    debug: true,
    to,
    sender: mailconf.defaultFrom,
    from: mailconf.defaultFrom,
    subject: `[BV-BRC mail test] ${label} notify (notifySubmitSequence shape)`,
    text: ['User ID: mail-test@bv-brc.org', 'Job Path: /mail-test/none', 'Number of Sequences: 0',
      '', `Sent by scripts/test-mail-transport.js from ${os.hostname()} at ${new Date().toISOString()}.`].join('\n')
  }
}

function reportMessage (mailconf, to, from, label, attachmentPath) {
  return {
    debug: true,
    to,
    sender: mailconf.defaultFrom,
    from: from || mailconf.defaultFrom,
    subject: `[BV-BRC mail test] ${label} report (reportProblem shape, From=${from})`,
    text: ['Version: mail-test', 'URL: https://www.bv-brc.org/', 'User ID: mail-test', `Email: ${from}`, '',
      'This is a test of the Report a Problem mail path; the attached file should arrive intact.',
      `Sent by scripts/test-mail-transport.js from ${os.hostname()} at ${new Date().toISOString()}.`].join('\n'),
    // reportProblem attaches uploaded files as { filename, content: ReadStream }
    attachments: [{ filename: path.basename(attachmentPath), content: fs.createReadStream(attachmentPath) }]
  }
}

// sendMail with the callback the routes use, plus: a timeout, and a count of how many
// times the callback fired (more than once, or never, are both failures).
function sendOnce (transport, msg, timeoutMs) {
  return new Promise((resolve) => {
    let calls = 0
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) { settled = true; resolve({ calls, timedOut: true }) }
    }, timeoutMs)
    transport.sendMail(msg, (err, info) => {
      calls++
      if (settled) return
      settled = true
      clearTimeout(timer)
      // give a duplicate callback a moment to show itself
      setTimeout(() => resolve({ calls, err, info }), 300)
    })
  })
}

// ---------------------------------------------------------------- a minimal SMTP sink

function startSink (scenario, onMessage) {
  return new Promise((resolve) => {
    const server = net.createServer((sock) => {
      sock.setEncoding('utf8')
      if (scenario === 'drop-at-connect') { sock.destroy(); return }
      const reply = (s) => sock.write(s + '\r\n')
      let buf = ''
      let mode = 'cmd' // cmd | data | auth-plain | auth-user | auth-pass
      let data = ''
      reply('220 sink.local ESMTP test sink')
      sock.on('data', (chunk) => {
        buf += chunk
        let i
        while ((i = buf.indexOf('\r\n')) >= 0) {
          const line = buf.slice(0, i)
          buf = buf.slice(i + 2)
          if (mode === 'data') {
            if (line === '.') {
              mode = 'cmd'
              onMessage(data)
              data = ''
              reply('250 2.0.0 queued as SINK1')
            } else {
              data += (line.startsWith('..') ? line.slice(1) : line) + '\n'
              if (scenario === 'drop-in-data' && data.length > 200) { sock.destroy(); return }
            }
            continue
          }
          if (mode === 'auth-plain') { mode = 'cmd'; reply('235 2.7.0 accepted'); continue }
          if (mode === 'auth-user') { mode = 'auth-pass'; reply('334 UGFzc3dvcmQ6'); continue }
          if (mode === 'auth-pass') { mode = 'cmd'; reply('235 2.7.0 accepted'); continue }
          const cmd = line.toUpperCase()
          if (cmd.startsWith('EHLO')) {
            sock.write('250-sink.local\r\n250-AUTH PLAIN LOGIN\r\n250-8BITMIME\r\n250 SMTPUTF8\r\n')
          } else if (cmd.startsWith('HELO')) reply('250 sink.local')
          else if (cmd.startsWith('AUTH PLAIN')) {
            if (line.trim().split(/\s+/).length > 2) reply('235 2.7.0 accepted')
            else { mode = 'auth-plain'; reply('334 ') }
          } else if (cmd.startsWith('AUTH LOGIN')) { mode = 'auth-user'; reply('334 VXNlcm5hbWU6') } else if (cmd.startsWith('MAIL FROM')) {
            reply(scenario === 'refuse-sender' ? '550 5.7.1 sender rejected by policy' : '250 2.1.0 ok')
          } else if (cmd.startsWith('RCPT TO')) {
            reply(scenario === 'refuse-recipient' ? '550 5.1.1 recipient unknown' : '250 2.1.5 ok')
          } else if (cmd === 'DATA') { mode = 'data'; reply('354 end with <CRLF>.<CRLF>') } else if (cmd === 'RSET' || cmd === 'NOOP') reply('250 ok')
          else if (cmd === 'QUIT') { reply('221 bye'); sock.end() } else reply('502 5.5.2 not implemented')
        }
      })
      sock.on('error', () => {})
    })
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

const SCENARIOS = [
  { name: 'ok', expect: 'success' },
  { name: 'refuse-sender', expect: 'error' },
  { name: 'refuse-recipient', expect: 'error' },
  { name: 'drop-at-connect', expect: 'error' },
  { name: 'drop-in-data', expect: 'error' }
]

async function runSink (versions, mailconf, attachmentPath) {
  console.log('\n=== SINK MODE: local fake SMTP server, nothing leaves this machine')
  let failures = 0
  for (const v of versions) {
    for (const sc of SCENARIOS) {
      const received = []
      const server = await startSink(sc.name, (m) => received.push(m))
      const port = server.address().port
      // dummy credentials: real ones never go to the sink, but the AUTH path still runs
      const auth = mailconf.username ? { user: 'sink-user', pass: 'sink-pass' } : null
      const transport = v.lib.createTransport(routeTransportOpts(mailconf, { host: '127.0.0.1', port, auth }))
      const msg = reportMessage(mailconf, 'help@sink.local', 'user@example.com', `nodemailer ${v.version}`, attachmentPath)
      const t0 = Date.now()
      const r = await sendOnce(transport, msg, Math.min(opts.timeout, 20000))
      const ms = Date.now() - t0
      transport.close()
      server.close()

      const outcome = r.timedOut ? 'TIMEOUT (callback never fired)' : r.err ? `error ${r.err.code || ''} ${String(r.err.message).split('\n')[0].slice(0, 70)}` : 'success'
      let ok = !r.timedOut && r.calls === 1 && (sc.expect === 'success' ? !r.err : !!r.err)
      let extra = ''
      if (sc.name === 'ok' && ok) {
        const m = received[0] || ''
        const hasAttachment = /Content-Disposition: attachment; filename=/i.test(m) && m.includes(Buffer.from(fs.readFileSync(attachmentPath)).toString('base64').slice(0, 40))
        const hasSender = /^Sender: /m.test(m)
        if (received.length !== 1 || !hasAttachment || !hasSender) { ok = false; extra = ` sink got ${received.length} msg, attachment=${hasAttachment}, Sender=${hasSender}` }
      }
      if (r.calls > 1) extra += ` callback fired ${r.calls}x`
      if (!ok) failures++
      console.log(`  ${ok ? 'PASS' : 'FAIL'}  nodemailer ${v.version.padEnd(7)} ${sc.name.padEnd(17)} expect ${sc.expect.padEnd(7)} got ${outcome} (${ms} ms)${extra}`)
    }
  }
  return failures
}

async function runSend (versions, cfg, attachmentPath) {
  const mailconf = cfg.email
  const host = opts.smtpHost || mailconf.host || 'localhost'
  const port = opts.smtpPort || mailconf.port || 25
  const reportFrom = opts.reportFrom || opts.to
  console.log(`\n=== SEND MODE: real mail via ${host}:${port} to ${opts.to}`)
  let failures = 0
  for (const v of versions) {
    for (const shape of ['notify', 'report']) {
      const label = `nodemailer ${v.version} on ${os.hostname()}`
      const msg = shape === 'notify'
        ? notifyMessage(mailconf, opts.to, label)
        : reportMessage(mailconf, opts.to, reportFrom, label, attachmentPath)
      const transport = v.lib.createTransport(routeTransportOpts(mailconf, { host: opts.smtpHost, port: opts.smtpPort }))
      const t0 = Date.now()
      const r = await sendOnce(transport, msg, opts.timeout)
      const ms = Date.now() - t0
      transport.close()
      const ok = !r.timedOut && r.calls === 1 && !r.err
      if (!ok) failures++
      if (ok) {
        console.log(`  SENT  nodemailer ${v.version.padEnd(7)} ${shape.padEnd(6)} ${ms} ms  accepted=${JSON.stringify(r.info.accepted)} rejected=${JSON.stringify(r.info.rejected)}`)
        console.log(`        envelope=${JSON.stringify(r.info.envelope)}  response="${String(r.info.response).slice(0, 100)}"  id=${r.info.messageId}`)
      } else {
        const why = r.timedOut ? 'TIMEOUT (callback never fired)' : r.calls > 1 ? `callback fired ${r.calls}x` : `${r.err.code || ''} ${r.err.responseCode || ''} ${String(r.err.message).split('\n')[0]}`
        console.log(`  FAIL  nodemailer ${v.version.padEnd(7)} ${shape.padEnd(6)} ${ms} ms  ${why}`)
      }
    }
  }
  console.log(`\n  Now check ${opts.to}: expect ${versions.length * 2} messages, subjects starting "[BV-BRC mail test]".`)
  console.log('  For each, confirm it arrived, the report one carries its attachment, and the headers')
  console.log('  (From / Sender / SPF / DKIM results) look the same for both nodemailer versions.')
  return failures
}

// ---------------------------------------------------------------- main

;(async () => {
  console.log(`node ${process.version} on ${os.hostname()}  repo ${opts.repo}`)
  const cfg = loadConfig(opts.repo)
  const mc = cfg.email
  console.log(`config email: host=${mc.host || '(unset -> localhost)'} port=${mc.port || 25} auth=${mc.username ? 'yes (username set)' : 'no'} defaultFrom=${mc.defaultFrom}`)
  console.log(`config recipients (not used here): reportProblem=${cfg.reportTo || '-'} sequenceSubmission=${cfg.sequenceTo || '-'}`)

  const versions = [loadNodemailer(null, opts.repo)]
  if (opts.nm10) versions.push(loadNodemailer(opts.nm10, opts.repo))
  for (const v of versions) console.log(`nodemailer ${v.version} from ${v.dir}`)
  if (!opts.nm10) console.log('(only the installed nodemailer; pass --nm10 DIR to compare a candidate)')
  if (versions.some(v => parseInt(v.version, 10) >= 10) && parseInt(process.versions.node, 10) < 20) {
    console.log(`WARNING: nodemailer 10 requires Node >= 20; this is ${process.version}`)
  }

  const attachmentPath = path.join(os.tmpdir(), `bvbrc-mail-test-${process.pid}.txt`)
  fs.writeFileSync(attachmentPath, `BV-BRC mail test attachment\nhost ${os.hostname()}\ncreated ${new Date().toISOString()}\nline 4: if you can read this, attachments survived.\n`)

  let failures = 0
  try {
    failures += await runSink(versions, mc, attachmentPath)
    if (opts.send) failures += await runSend(versions, cfg, attachmentPath)
    else console.log('\n(no real mail sent; add --send to send through the configured relay)')
  } finally {
    fs.unlinkSync(attachmentPath)
  }
  console.log(`\n${failures === 0 ? 'ALL OK' : failures + ' FAILURE(S)'}`)
  process.exit(failures ? 1 : 0)
})().catch((err) => { console.error('ERROR:', err.stack || err.message); process.exit(1) })
