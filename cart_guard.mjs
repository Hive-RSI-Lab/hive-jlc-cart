// A browser that can only send the requests on a list (cart_rules.mjs). A cart run uses it on the signed-in profile, so whatever a page does or a
// step clicks by mistake, checkout and pay are out of reach: a request that isn't listed is refused before it leaves, and the run ends there.
// The rule is on the whole browser (Fetch.enable with no tab), not per tab: pages, frames, popups, workers and redirects all pass through it.
// A few things Chrome sends by itself don't (probed on Chrome 155: pages loaded ahead, error reports, payment and account look-ups); those are
// switched off below, and tests/test_cart_guard.mjs checks the shop never hears them. Run it again when Chrome's version changes.
// Chrome's only way out is a small relay inside this process, to the listed hosts and only while the run is on. So nothing leaves before the rule is
// on, and when this process dies the way out dies with it: Chrome sends the requests it was holding, and they go nowhere. WebSockets skip the rule, so
// they are pointed at a dead port instead of the relay. HTTP/2 is off because a server's early hints (103) make Chrome load addresses the rule never sees.
import {spawn} from 'node:child_process'; import fs from 'node:fs'; import http from 'node:http'; import net from 'node:net';
import {allowed, checkRules, dropped} from './cart_rules.mjs'; import {lockProfile} from './lock.mjs'; import {INDOORS} from './paths.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Schemes that stay inside the browser.
const INSIDE = /^(data|blob|about|chrome|chrome-extension|chrome-untrusted|devtools):/;
// Sockets take the SOCKS way when there is one. <-loopback>: Chrome would otherwise go around its proxies to this machine itself, and a worker on the page
// could open a socket to any program here.
const ROUTES = port => [`--proxy-server=https=127.0.0.1:${port};http=127.0.0.1:1;ftp=127.0.0.1:1;socks=127.0.0.1:1`, '--proxy-bypass-list=<-loopback>'];
// In every page and frame before its own scripts. The proxy rule already stops sockets; WebRTC and WebTransport have paths of their own, and for a
// passkey Chrome looks up /.well-known/webauthn by itself and follows where it points.
const NO_SIDE_DOORS = "for (const k of ['WebSocket','WebSocketStream','WebTransport','RTCPeerConnection','webkitRTCPeerConnection','PublicKeyCredential','CredentialsContainer']) { try { delete globalThis[k]; } catch {} } try { delete Navigator.prototype.credentials; } catch {}";
// Put on every page that loads, in place of the shop's own: what a page may not do, the frames in it may not either.
const POLICY = ['publickey-credentials-get', 'publickey-credentials-create', 'identity-credentials-get', 'otp-credentials', 'payment', 'attribution-reporting', 'run-ad-auction', 'join-ad-interest-group',
  'shared-storage', 'shared-storage-select-url', 'browsing-topics', 'private-state-token-issuance', 'private-state-token-redemption', 'private-aggregation'].map(k => k + '=()').join(', ');

const OFF = 'Reporting,NetworkErrorLogging,DocumentReporting,FedCm,WebPayments,DeviceBoundSessions', BLINK_OFF = 'PaymentRequest,FedCm,SpeculationRules,WebTransport,FencedFrames,SharedStorageAPI,AdInterestGroupAPI,Fledge,AttributionReporting';
const PREFS = {net: {network_prediction_options: 2}, payments: {can_make_payment_enabled: false}, session: {restore_on_startup: 5}};   // 2: load no page ahead; 5: start empty
function setPrefs(profile) {
  // pages an earlier browser had open and service workers it kept would act at start; the sign-in is in neither folder
  for (const d of ['Sessions', 'Service Worker']) fs.rmSync(`${profile}/Default/${d}`, {recursive: true, force: true});
  const f = `${profile}/Default/Preferences`; let p = {}; try { p = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e; }
  if (!p || typeof p !== 'object' || Array.isArray(p)) p = {};
  for (const [k, v] of Object.entries(PREFS)) p[k] = {...p[k], ...v};
  delete p.pinned_tabs;
  fs.mkdirSync(`${profile}/Default`, {recursive: true, mode: 0o700}); fs.writeFileSync(f, JSON.stringify(p), {mode: 0o600});
}

// Encrypted bytes in, the same bytes out: it can't read them, and it reaches port 443 of the listed hosts only, for programs of this same account.
// shut() cuts every line at once.
function sameAccount(port, to) {   // whose end of the line it is, as the kernel lists it: "local remote state ... uid"
  const hex = n => '0100007F:' + n.toString(16).toUpperCase().padStart(4, '0');
  try { return fs.readFileSync('/proc/net/tcp', 'utf8').split('\n').some(l => { const f = l.trim().split(/\s+/); return f[1] === hex(port) && f[2] === hex(to) && +f[7] === process.getuid(); }); } catch { return false; }
}
async function relay(hosts, at) {
  const lines = new Set(); let on = false;
  const keep = s => { lines.add(s); s.on('error', () => s.destroy()); s.once('close', () => lines.delete(s)); return s; };
  const srv = http.createServer((q, r) => { r.writeHead(403); r.end(); });
  srv.on('connection', keep);
  srv.on('connect', (q, a, head) => {
    const m = /^([a-z0-9.-]+):443$/.exec(q.url);
    if (!on || !m || a.remoteAddress !== '127.0.0.1' || !sameAccount(a.remotePort, a.localPort) || !hosts.includes(m[1])) return a.end('HTTP/1.1 403 no\r\n\r\n');
    const [host, port] = at[m[1]]?.split(':') || [m[1], 443];
    const b = keep(net.connect(+port, host, () => { a.write('HTTP/1.1 200 ok\r\n\r\n'); if (head.length) b.write(head); a.pipe(b); b.pipe(a); }));
    a.once('close', () => b.destroy()); b.once('close', () => a.destroy());
  });
  await new Promise((ok, no) => { srv.once('error', no); srv.listen(0, '127.0.0.1', ok); });
  return {port: srv.address().port, open: () => { on = true; }, shut: () => { on = false; srv.close(); for (const s of lines) s.destroy(); }};
}

// Codes: busy, chrome (won't start or quit by itself), refused, window (a new window or service worker), socket, timeout, closed.
export class Ended extends Error { constructor(code, what = '') { super(code); this.code = code; this.what = what; } }

// {profile, rules} in, the same handle as cdp.mjs launch() out ({cdp, ev, goto, shot, close, on}) plus `ended`, a promise of the Ended that stopped it.
// After that every call throws it. `what` is a method and an address without its query, for the owner's own run folder, never for an agent.
// held: paths of listed calls that are refused, like an unlisted one, until release() is called: the save, before the owner's card has been asked about.
// chromeArgs and at ({host: 'ip:port'}) are for tests: the caller in the app passes neither.
export async function openGuarded({profile, rules, lifeMs = 20 * 60e3, chrome = 'google-chrome', held = [], chromeArgs = [], at = {}}) {
  checkRules(rules);
  const free = lockProfile(profile); if (!free) throw new Ended('busy');
  const hosts = [...new Set(rules.filter(r => !r.drop).map(r => r.host))]; let way;
  try { fs.mkdirSync(profile, {recursive: true, mode: 0o700}); fs.chmodSync(profile, 0o700); setPrefs(profile); way = await relay(hosts, at); } catch (e) { free(); throw new Ended('chrome', e.message); }
  const ch = spawn(chrome, ['--headless=new', '--disable-gpu', '--window-size=1400,1000', '--no-first-run', '--disable-extensions', '--disable-sync', '--disable-background-networking',
    '--disable-component-update', '--disable-quic', '--disable-http2', `--disable-features=${OFF}`, `--disable-blink-features=${BLINK_OFF}`, '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', ...ROUTES(way.port),
    '--host-resolver-rules=EXCLUDE 127.0.0.1,MAP * ~NOTFOUND', '--remote-debugging-pipe', `--user-data-dir=${profile}`, ...INDOORS.args(profile), '--profile-directory=Default', ...chromeArgs, 'about:blank'],
    // no session bus: over it Chrome moves itself out of the memory cap it was started in
    {stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], env: {...process.env, DBUS_SESSION_BUS_ADDRESS: 'disabled:', ...INDOORS.env(profile)}});
  const [, , , toChrome, fromChrome] = ch.stdio, waits = new Map(), handlers = [];
  let id = 0, rest = Buffer.alloc(0), over = null, tell, sid, tab, waiting = held;
  const ended = new Promise(r => { tell = r; });
  const gone = new Promise(r => { ch.once('exit', r); ch.once('error', r); });
  const stop = (code, what) => { if (over) return; over = new Ended(code, what); clearTimeout(life); way.shut(); if (code !== 'closed') ch.kill('SIGKILL'); for (const w of waits.values()) w.no(over); waits.clear(); tell(over); };
  const life = setTimeout(() => stop('timeout'), lifeMs);
  gone.then(() => { stop('chrome'); free(); });
  toChrome.on('error', () => {}); fromChrome.on('error', () => {});
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    if (over && method !== 'Browser.close') return no(over);
    const i = ++id; waits.set(i, {ok, no}); toChrome.write(JSON.stringify({id: i, method, params, ...(sessionId ? {sessionId} : {})}) + '\0');
  });
  const must = async (...a) => { const r = await send(...a); if (r.error) throw Error(`${a[0]}: ${r.error.message}`); return r.result; };
  // A frame from another site is a target of its own: it waits until the same script is in it. If that fails it never starts.
  const inFrames = s => must('Target.setAutoAttach', {autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{type: 'iframe'}, {type: 'worker'}]}, s);
  // A page's workers are held at their start too, listed or not (Chrome 155), so they are listed here to be let go: the rules see all they send.
  async function newFrame(s) { await must('Page.enable', {}, s); await must('Page.addScriptToEvaluateOnNewDocument', {source: NO_SIDE_DOORS}, s); await inFrames(s); await must('Runtime.runIfWaitingForDebugger', {}, s); }
  function onEvent({method, params: p}) {
    if (method === 'Target.attachedToTarget' && p.targetInfo.type === 'worker') return void must('Runtime.runIfWaitingForDebugger', {}, p.sessionId).catch(() => {});
    if (method === 'Target.attachedToTarget' && p.targetInfo.type === 'iframe') return void newFrame(p.sessionId).catch(() => {});
    if (method === 'Fetch.requestPaused') {
      const {requestId, request} = p;
      if (p.responseStatusCode !== undefined || p.responseErrorReason) {   // a page's answer, its request passed the rules before
        if (p.responseStatusCode === 0) return void send('Fetch.failRequest', {requestId, errorReason: 'BlockedByResponse'}).catch(() => {});   // "HTTP/1.1 000": Chrome would show it, and takes no headers for it
        // with a blank Location Chrome shows the answer as a page, so that is no redirect
        if (p.responseErrorReason || ([301, 302, 303, 307, 308].includes(p.responseStatusCode) && p.responseHeaders?.some(h => /^location$/i.test(h.name) && /\S/.test(h.value)))) return void send('Fetch.continueRequest', {requestId}).catch(() => {});
        const responseHeaders = [...(p.responseHeaders || []).filter(h => !/^(permissions|feature)-policy$/i.test(h.name)), {name: 'Permissions-Policy', value: POLICY}];
        return void send('Fetch.continueResponse', {requestId, responseCode: p.responseStatusCode, responseHeaders}).then(r => r.error && !/InterceptionId/.test(r.error.message) && stop('chrome', r.error.message)).catch(() => {});   // that one: the frame is gone, and its answer with it
      }
      let ok = false; try { ok = (INSIDE.test(request.url) && !(p.resourceType === 'Document' && /^(blob|data):/.test(request.url))) || (allowed(rules, p) && !waiting.includes(new URL(request.url).pathname)); } catch {}
      if (ok && !over) return void send('Fetch.continueRequest', {requestId}).catch(() => {});
      send('Fetch.failRequest', {requestId, errorReason: 'BlockedByClient'}).catch(() => {});
      if (dropped(rules, p)) return;
      let where = '?'; try { const u = new URL(request.url); where = u.origin + u.pathname; } catch {}
      return stop('refused', `${request.method} ${where}`);
    }
    if (method === 'Target.targetCreated' && tab && ((p.targetInfo.type === 'page' && p.targetInfo.targetId !== tab) || (p.targetInfo.type === 'service_worker' && !INSIDE.test(p.targetInfo.url)))) return stop('window', p.targetInfo.type);
    if (method === 'Network.webSocketCreated' || method === 'Network.webTransportCreated') return stop('socket');
  }
  fromChrome.on('data', b => {
    rest = Buffer.concat([rest, b]);
    for (let end; (end = rest.indexOf(0)) >= 0; rest = rest.subarray(end + 1)) {
      const m = JSON.parse(rest.toString('utf8', 0, end)), w = m.id && waits.get(m.id);
      if (w) { waits.delete(m.id); w.ok(m); } else if (!m.id) { onEvent(m); for (const h of handlers) try { h(m); } catch {} }
    }
  });
  const close = async () => {   // Browser.close is a clean exit: Chrome saves the shop's renewed cookies, which a kill can lose
    if (!over) { send('Browser.close').catch(() => {}); stop('closed'); }
    let t; await Promise.race([gone, new Promise(r => { t = setTimeout(r, 15e3); })]); clearTimeout(t); if (ch.exitCode === null && ch.signalCode === null) { ch.kill('SIGKILL'); await gone; }
  };
  try {
    await must('Fetch.enable', {patterns: [{urlPattern: '*'}, {urlPattern: '*', resourceType: 'Document', requestStage: 'Response'}]});   // before any page is told to do anything
    way.open();
    for (let i = 0; i < 150 && !tab; i++) { tab = (await must('Target.getTargets')).targetInfos.find(t => t.type === 'page')?.targetId; if (!tab) await sleep(200); }
    if (!tab) throw Error('Chrome opened no page');
    await must('Target.setDiscoverTargets', {discover: true});
    await must('Browser.setDownloadBehavior', {behavior: 'deny'});
    sid = (await must('Target.attachToTarget', {targetId: tab, flatten: true})).sessionId;
    for (const d of ['Network', 'Runtime', 'Page', 'DOM']) await must(`${d}.enable`, {}, sid);
    await must('Network.setBypassServiceWorker', {bypass: true}, sid);
    await must('Page.addScriptToEvaluateOnNewDocument', {source: NO_SIDE_DOORS}, sid);
    await inFrames(sid);
  } catch (e) { const why = over || new Ended('chrome', e.message); stop('chrome', e.message); await gone; throw why; }
  const cdp = async (method, params = {}) => { const r = await send(method, params, /^(Browser|Target)\./.test(method) ? undefined : sid); return r.result || r.error; };
  const ev = async expression => (await cdp('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true})).result?.value;
  const wait = async ms => { await Promise.race([sleep(ms), ended]); if (over) throw over; };
  const goto = async (url, ms = 6000) => { await cdp('Page.navigate', {url}); await wait(ms); };
  const shot = async file => { const r = await cdp('Page.captureScreenshot', {format: 'png'}); fs.writeFileSync(file, Buffer.from(r.data, 'base64'), {mode: 0o600}); };
  return {cdp, ev, goto, shot, close, ended, wait, release: () => { waiting = []; }, on: h => handlers.push(h)};
}
