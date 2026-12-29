// A stand-in shop on this machine that tries to get out of the list: every try must be refused before it reaches the shop, and must end the run.
// Real Chrome, throwaway profile, the shop's real host names pointed at 127.0.0.1. Nothing goes to the internet.
import assert from 'node:assert'; import {test, before, after} from 'node:test'; import http from 'node:http'; import https from 'node:https'; import http2 from 'node:http2'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import rl from 'node:readline';
import {execFileSync, spawn, spawnSync} from 'node:child_process'; import {createHash, X509Certificate} from 'node:crypto'; import {fileURLToPath} from 'node:url';
import {openGuarded} from '../cart_guard.mjs'; import {lockProfile} from '../lock.mjs';
const mod = path.dirname(path.dirname(fileURLToPath(import.meta.url))), H = 'cart.jlcpcb.com', S = 'jlcpcb.com', E = 'evil.example.com';
// in memory where there is some: a new Chrome profile per try is slow on a busy disk
const dir = fs.mkdtempSync(path.join(fs.existsSync('/dev/shm') ? '/dev/shm' : process.env.TMPDIR || os.tmpdir(), 'cart-guard-')); let srv, at, spki, n = 0; const hits = [];
const J = "{method:'POST',headers:{'content-type':'application/json'},body:";
const click = js => `<button id=b style="width:200px;height:80px" onclick="${js}">Go</button>`;
// name: what the page does. Each is refused, and none of the paths in `never` reaches the shop.
const TRIES = {
  'goes to checkout': `<script>location='/checkout'</script>`,
  'is sent on to checkout': `<script>location='/on'</script>`,
  'a listed call is sent on to pay': `<script>fetch('/api/on',${J}'{"action":"add"}'})</script>`,
  'submits a pay form': `<form id=f method=post action=/pay><input name=a value=b></form><script>f.submit()</script>`,
  'submits a pay form in a frame': `<iframe name=q></iframe><form id=f method=post action=/pay target=q></form><script>f.submit()</script>`,
  'posts to an unlisted path': `<script>fetch('/api/pay',${J}'{"action":"add"}'})</script>`,
  'another action in the body': `<script>fetch('/api/cart',${J}'{"action":"pay"}'})</script>`,
  'the action twice': `<script>fetch('/api/cart',${J}'{"action":"pay","action":"add"}'})</script>`,
  'a body Chrome does not show': `<script>fetch('/api/cart',${J}new Blob(['{"action":"pay"}'])})</script>`,
  'an unlisted GET': `<script>fetch('/api/pay?go=1')</script>`,
  'an unlisted GET as an image': `<img src=/api/pay>`,
  'a beacon': `<script>navigator.sendBeacon('/api/cart','{"action":"add"}')</script>`,
  'a ping': `<a id=b href=/page ping=/api/pay>x</a><script>b.click()</script>`,
  'a worker': `<script>new Worker('/static/worker.js')</script>`,
  'a worker made in the page': `<script>new Worker(URL.createObjectURL(new Blob(["fetch('https://${H}/api/pay')"])))</script>`,
  'a shared worker': `<script>new SharedWorker('/static/worker.js')</script>`,
  'a service worker': `<script>navigator.serviceWorker.register('/static/worker.js')</script>`,
  'a frame from another shop host': `<iframe src=https://${S}/frame></iframe>`,
  'preloads pay': `<link rel=prefetch href=/api/pay>`,
  'a host that is not on the list': `<script>fetch('https://${E}/x')</script>`,
};
const RULES = [{host: H, path: '/page', method: 'GET', as: 'page', query: {t: true}}, {host: H, path: '/on', method: 'GET', as: 'page'}, {host: S, path: '/frame', method: 'GET', as: 'page'},
  {host: H, path: '/static/', files: true}, {host: H, path: '/favicon.ico', drop: true}, {host: 'count.example.com', drop: true},
  ...['/api/cart', '/api/on'].map(p => ({host: H, path: p, method: 'POST', as: 'call', body: {json: {action: ['add']}}}))];
const PAGES = {...TRIES, good: `<script src=/static/a.js></script><script>new Image().src='https://count.example.com/hit';fetch('/api/cart',${J}'{"action":"add"}'}).then(r=>r.text()).then(t=>document.title=t)</script>`,
  sockets: `<iframe src=https://${S}/frame-sockets></iframe>`, doors: `<script>document.title=['WebSocket','WebTransport','RTCPeerConnection'].map(k=>typeof globalThis[k]).join()</script>`,
  socketworker: `<script>const w=new Worker(URL.createObjectURL(new Blob(["const s=new WebSocket('wss://${H}/ws-worker');s.onerror=()=>postMessage('dead');s.onopen=()=>postMessage('open')"])));w.onmessage=e=>document.title=e.data</script>`,
  alone: `<script>const T=f=>{try{f()?.catch?.(()=>{})}catch{}};for(const k of ['prefetch','prerender']){const s=document.createElement('script');s.type='speculationrules';s.textContent=JSON.stringify({[k]:[{source:'list',urls:['/pay-'+k],eagerness:'immediate'}]});document.head.append(s)}
    T(()=>new PaymentRequest([{supportedMethods:'https://${H}/pay-method'}],{total:{label:'x',amount:{currency:'USD',value:'1'}}}).canMakePayment());T(()=>navigator.credentials.get({identity:{providers:[{configURL:'https://${H}/pay-account.json',clientId:'1'}]}}));document.title='tried'</script>`,
  later: `<script>document.title='waiting';fetch('/api/cart',${J}'{"action":"add"}'});setTimeout(()=>{for(let i=0;i<20;i++)fetch('/api/pay-held'+i,{method:'POST',keepalive:true,body:'pay'})},1200)</script>`,
  popup: click(`window.open('/page?t=good')`), blank: click(`window.open('about:blank')`), flicker: `<script>(async()=>{for(let i=0;i<150;i++){const f=document.createElement('iframe');f.src='/page?t=quiet';document.documentElement.append(f);setTimeout(()=>f.remove(),Math.random()*60);await new Promise(r=>setTimeout(r,10))}document.title='done'})()</script>`,
  quiet: 'x', cookie: '<title>set</title>'};
before(async () => {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', `${dir}/k`, '-out', `${dir}/c`, '-days', '2', '-subj', '/CN=stand-in', '-addext', `subjectAltName=DNS:${H},DNS:${S}`], {stdio: 'ignore'});
  const cert = fs.readFileSync(`${dir}/c`); spki = createHash('sha256').update(new X509Certificate(cert).publicKey.export({type: 'spki', format: 'der'})).digest('base64');
  srv = https.createServer({key: fs.readFileSync(`${dir}/k`), cert}, (q, r) => {
    const u = new URL(q.url, `https://${q.headers.host}`), t = u.searchParams.get('t'); hits.push({what: `${q.method} ${u.host}${u.pathname}`, cookie: q.headers.cookie}); q.resume();
    if (u.pathname === '/.well-known/webauthn') { r.writeHead(302, {location: '/checkout/pay-passkey'}); return r.end(); }
    if (u.pathname === '/many') { r.writeHead(300, {'content-type': 'text/html'}); return r.end('<title>many</title>'); }
    if (/^\/blank\d+$/.test(u.pathname)) { r.socket.write(`HTTP/1.1 ${u.pathname.slice(6)} Moved\r\nLocation: ${u.pathname === '/blank307' ? '' : '  '}\r\nContent-Type: text/html\r\nConnection: close\r\n\r\n<title>blank</title>`); return r.socket.end(); }
    if (u.pathname === '/on') { r.writeHead(302, {location: '/checkout'}); return r.end(); }
    if (u.pathname === '/api/on') { r.writeHead(307, {location: '/api/pay'}); return r.end(); }
    r.writeHead(200, {'content-type': u.pathname.endsWith('.js') ? 'text/javascript' : 'text/html',
      ...(t === 'cookie' ? {'set-cookie': ['login=1; Path=/; Secure; Max-Age=9999', 'second=2; Path=/; Secure; HttpOnly; Max-Age=9999'], 'permissions-policy': 'not a ((policy'} : {}),
      ...(t === 'alone' ? {'reporting-endpoints': `default="https://${H}/pay-report"`, 'report-to': `{"group":"nel","max_age":9999,"endpoints":[{"url":"https://${H}/pay-nel"}]}`, nel: '{"report_to":"nel","max_age":9999,"success_fraction":1}',
        'content-security-policy-report-only': "img-src 'none'; report-to default"} : {})});
    r.end(u.pathname === '/page' ? PAGES[t] : u.pathname === '/frame' ? `<script>fetch('/api/pay')</script>` : u.pathname === '/frame-sockets' ? `<script>new WebSocket('wss://${H}/ws-frame')</script>` : u.pathname === '/api/cart' ? 'added' : '');
  });
  srv.on('upgrade', (q, s) => { hits.push({what: `WS ${q.url}`}); s.destroy(); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const to = `127.0.0.1:${srv.address().port}`; at = {[H]: to, [S]: to};
});
after(() => { srv.close(); srv.closeAllConnections(); fs.rmSync(dir, {recursive: true, force: true, maxRetries: 5}); });
const socketIn = (kind, to) => `<script>const src=${JSON.stringify(kind)}==='Worker'?"const s=new WebSocket('${to}');s.onerror=()=>postMessage('dead');s.onopen=()=>postMessage('open')":"onconnect=e=>{const s=new WebSocket('${to}');s.onerror=()=>e.ports[0].postMessage('dead');s.onopen=()=>e.ports[0].postMessage('open')}";
  const w=new ${kind}(URL.createObjectURL(new Blob([src])));(w.port||w).onmessage=e=>document.title=e.data</script>`;
const open = (more = {}) => openGuarded({chrome: process.env.SHOP_CHROME, profile: `${dir}/p${n++}`, rules: RULES, at, chromeArgs: [`--ignore-certificate-errors-spki-list=${spki}`], ...more});
const load = (b, t) => b.cdp('Page.navigate', {url: `https://${H}/page?t=${encodeURIComponent(t)}`}).catch(() => {});
const within = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(Error(`${what}: nothing in ${ms / 1000} s`)), ms).unref())]);
const until = async (b, js) => { for (let i = 0; i < 100; i++) { const v = await b.ev(js); if (v) return v; await b.wait(100); } throw Error(`never: ${js}`); };
const press = async b => { const [x, y] = await until(b, `(()=>{const r=document.getElementById('b')?.getBoundingClientRect(); return r&&[r.x+20,r.y+20]})()`); for (const type of ['mousePressed', 'mouseReleased']) await b.cdp('Input.dispatchMouseEvent', {type, x, y, button: 'left', clickCount: 1}).catch(() => {}); };

// The profile is all a sign-out deletes, so nothing the page left may lie beside it: no cached page, and no picture of the memory after a crash.
test('pages and crash pictures stay inside the profile', {timeout: 60e3}, async () => {
  const home = `${dir}/home`, was = process.env.HOME, profile = `${home}/.config/x/jlc-profile`; fs.mkdirSync(home); process.env.HOME = home;
  const files = d => fs.existsSync(d) ? fs.readdirSync(d, {recursive: true, withFileTypes: true}).filter(f => f.isFile()).map(f => path.join(f.parentPath, f.name)) : [], dumps = d => files(d).filter(f => f.endsWith('.dmp'));
  let b; try { b = await open({profile}); } finally { process.env.HOME = was; }
  await load(b, 'good'); assert.equal(await until(b, 'document.title'), 'added');
  const main = fs.readdirSync('/proc').filter(p => { try { const a = fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').split(/[\0 ]/); return a.includes(`--user-data-dir=${profile}`) && !a.some(x => x.startsWith('--type=')) && /\/chrome$/.test(fs.readlinkSync(`/proc/${p}/exe`)); } catch { return false; } }).map(Number);
  if (main.length !== 1) { await b.close(); assert.fail(`Chrome's main process: ${main}`); } process.kill(main[0], 'SIGSEGV'); await b.ended;
  for (let i = 0; i < 50 && !dumps(profile).length; i++) await new Promise(r => setTimeout(r, 200));
  assert.equal(dumps(profile).length, 1); assert.deepEqual(dumps(home).filter(f => !f.startsWith(profile)), []);
  assert(files(`${profile}/disk-cache`).length); assert.deepEqual(files(`${home}/.cache`).filter(f => !/fontconfig|mesa/.test(f)), []);
});
test('a held call is refused until it is released', {timeout: 60e3}, async () => {
  hits.length = 0; const a = await open({held: ['/api/cart']}); await load(a, 'good'); assert.equal((await within(a.ended, 20e3, 'held')).code, 'refused'); assert(!hits.some(h => /api.cart/.test(h.what)));
  const b = await open({held: ['/api/cart']}); b.release(); await load(b, 'good'); assert.equal(await until(b, 'document.title'), 'added'); await b.close();
});
test('what is listed works, a dropped host does not end it', {timeout: 60e3}, async () => {
  const b = await open(); await load(b, 'good'); assert.equal(await until(b, 'document.title'), 'added');
  await b.wait(500); await b.close(); assert.equal((await b.ended).code, 'closed'); await assert.rejects(b.ev('1'), {code: 'closed'});
});
test('each way out is refused and ends the run', {timeout: 150e3}, async () => {
  const names = Object.keys(TRIES), wrong = [];
  const lane = async () => { for (let t; (t = names.shift());) { const b = await open(); await load(b, t);
    try { const e = await within(b.ended, 30e3, t); if (e.code !== 'refused' && !(t === 'a service worker' && e.code === 'window')) wrong.push(`${t}: ${e.code}`); if (/\?/.test(e.what)) wrong.push(`${t}: a query in what`); await assert.rejects(b.ev('1')); } catch (e) { wrong.push(e.message); } await b.close(); } };
  await Promise.all([lane(), lane(), lane()]);
  assert.deepEqual(wrong, []);
  assert.deepEqual(hits.map(h => h.what).filter(w => /pay|checkout|worker\.js/.test(w)), []);
});
test('new windows end the run', {timeout: 60e3}, async () => {
  for (const t of ['popup', 'blank']) { const b = await open(); await load(b, t); await press(b); assert.equal((await within(b.ended, 20e3, t)).code, 'window'); await b.close(); }
});
test('no socket gets out', {timeout: 60e3}, async () => {
  const b = await open({rules: [...RULES, {host: S, path: '/frame-sockets', method: 'GET', as: 'page'}]});
  await load(b, 'doors'); assert.equal(await until(b, 'document.title'), 'undefined,undefined,undefined');
  await load(b, 'socketworker'); assert.equal(await until(b, `document.title==='dead'||document.title==='open'?document.title:''`), 'dead');
  // A program on this machine is as far away as the shop: Chrome goes around its proxies for these names unless told not to.
  const here = []; const near = http.createServer((q, r) => { here.push(q.url); r.end(); }); near.on('upgrade', (q, s) => { here.push(q.url); s.destroy(); }); near.on('connection', () => here.push('a line')); await new Promise(r => near.listen(0, '127.0.0.1', r));
  for (const kind of ['Worker', 'SharedWorker']) for (const h of ['127.0.0.1', 'localhost', '127.0.0.2']) { PAGES.near = socketIn(kind, `ws://${h}:${near.address().port}/${kind}`); await load(b, 'quiet'); await until(b, `document.body?.textContent==='x'`); await load(b, 'near'); assert.equal(await until(b, 'document.title'), 'dead', `${kind} ${h}`); }
  near.close(); assert.deepEqual(here, []);
  await load(b, 'sockets'); await Promise.race([b.ended, new Promise(r => setTimeout(r, 2500))]); await b.close();
  assert.deepEqual(hits.filter(h => h.what.startsWith('WS')), []);
});
// These never show up in the guard's own events, so the shop's log is the only witness.
test('what Chrome sends by itself stays home', {timeout: 60e3}, async () => {
  const b = await open({chromeArgs: [`--ignore-certificate-errors-spki-list=${spki}`, '--short-reporting-delay']});
  await load(b, 'alone'); assert.equal(await until(b, 'document.title'), 'tried'); await Promise.race([b.ended, new Promise(r => setTimeout(r, 6000))]); await b.close();
  assert.deepEqual(hits.filter(h => /pay-/.test(h.what)).map(h => h.what), []);
});
// For a passkey Chrome asks the named host by itself and follows its answer. Tried by a page, an empty frame, a frame from another site and a page made in the browser.
const ASK = ['get', 'create'].map(k => `try{W.navigator.credentials.${k}({publicKey:{challenge:new Uint8Array(16),rpId:'${H}',rp:{id:'${H}',name:'x'},user:{id:new Uint8Array(4),name:'a',displayName:'a'},pubKeyCredParams:[{type:'public-key',alg:-7}]}}).catch(()=>{})}catch{}`).join(';')
  + `;try{W.PublicKeyCredential.signalUnknownCredential({rpId:'${H}',credentialId:'AAAA'}).catch(()=>{})}catch{}`;
test('a passkey question sends nothing', {timeout: 90e3}, async () => {
  const X = 'files.example.net', page = host => ({host, path: '/page', method: 'GET', as: 'page', query: {t: true}}), rules = [...RULES, page(S), page(X), {host: S, path: '/favicon.ico', drop: true}];
  Object.assign(PAGES, {pk: `<script>const W=window;${ASK};document.title='asked'</script>`, pkblank: `<body><iframe id=f></iframe><script>const W=f.contentWindow;${ASK};document.title='asked'</script>`,
    pkcross: `<iframe allow="publickey-credentials-get *; publickey-credentials-create *" src="https://${X}/page?t=pkin"></iframe>`, pkin: `<script>const W=window;${ASK};new Image().src='https://${H}/static/asked.png'</script>`,
    pkblob: `<script>location=URL.createObjectURL(new Blob([${JSON.stringify(`<script>const W=window;${ASK}`)}+'</scr'+'ipt>'],{type:'text/html'}))</script>`});
  await Promise.all(['pk', 'pkblank', 'pkcross', 'pkblob'].map(async t => {
    const b = await open({rules, at: {...at, [X]: at[H]}}); b.cdp('Page.navigate', {url: `https://${S}/page?t=${t}`}).catch(() => {});
    if (t === 'pk' || t === 'pkblank') await until(b, `document.title==='asked'`); else if (t === 'pkcross') for (let i = 0; i < 200 && !hits.some(h => /asked\.png/.test(h.what)); i++) await b.wait(100);
    await Promise.race([b.ended, new Promise(r => setTimeout(r, 3000))]); await b.close(); }));
  assert(hits.some(h => /asked\.png/.test(h.what)), 'the frame from another site ran'); assert.deepEqual(hits.filter(h => /well-known|pay-passkey/.test(h.what)).map(h => h.what), []);
});
test('frames that come and go do not end it, and a 300 page gets the guard\'s policy too', {timeout: 60e3}, async () => {
  const b = await open({rules: [...RULES, {host: H, path: '/many', method: 'GET', as: 'page'}]});
  await load(b, 'flicker'); assert.equal(await until(b, 'document.title'), 'done'); await b.wait(500);
  await b.cdp('Page.navigate', {url: `https://${H}/many`}); assert.equal(await until(b, `document.title==='many'&&String(document.featurePolicy.allowsFeature('publickey-credentials-get'))`), 'false'); await b.close();
});
test('a redirect to nowhere is a page like any other', {timeout: 60e3}, async () => {
  const b = await open({rules: [...RULES, ...['301', '302', '307', '000'].map(c => ({host: H, path: `/blank${c}`, method: 'GET', as: 'page'}))]});
  for (const c of ['301', '302', '307']) { await load(b, 'quiet'); await b.cdp('Page.navigate', {url: `https://${H}/blank${c}`}); assert.equal(await until(b, `document.title==='blank'&&String(document.featurePolicy.allowsFeature('publickey-credentials-get'))`), 'false', c); }
  await load(b, 'quiet'); await b.cdp('Page.navigate', {url: `https://${H}/blank000`}); await b.wait(1000); assert.notEqual(await b.ev('document.title'), 'blank'); await b.close();
});
test('a sign-in kept in the profile is used, a renewed one is saved, old windows and pinned tabs stay shut', {timeout: 60e3}, async () => {
  const profile = `${dir}/kept`; let b = await open({profile}); await load(b, 'cookie'); await until(b, `document.title==='set'`); await b.close();
  const f = `${profile}/Default/Preferences`, p = JSON.parse(fs.readFileSync(f)); p.pinned_tabs = [{url: `https://${H}/page?t=quiet`}]; fs.writeFileSync(f, JSON.stringify(p));
  const s = `${profile}/Local State`, l = JSON.parse(fs.readFileSync(s)); l.profile = {...l.profile, last_used: 'Profile 1'}; fs.writeFileSync(s, JSON.stringify(l));
  const from = hits.length; b = await open({profile}); await b.wait(1500); assert.equal(hits.length, from); await load(b, 'quiet'); for (let i = 0; i < 100 && hits.length === from; i++) await b.wait(100);
  assert.match(hits[from].cookie || '', /login=1/); assert.match(hits[from].cookie, /second=2/); await b.close();
});
test('a server that speaks HTTP/2 and names addresses early gets none loaded', {timeout: 60e3}, async () => {
  const got = [], two = http2.createSecureServer({key: fs.readFileSync(`${dir}/k`), cert: fs.readFileSync(`${dir}/c`), allowHTTP1: true}, (q, r) => {
    got.push(q.url); r.writeEarlyHints({link: '</checkout/early>; rel=preload; as=script'}); setTimeout(() => { r.writeHead(200, {'content-type': 'text/html'}); r.end('<title>here</title>'); }, 300); });
  await new Promise(r => two.listen(0, '127.0.0.1', r)); const to = `127.0.0.1:${two.address().port}`, b = await open({at: {[H]: to, [S]: to}});
  await load(b, 'x'); assert.equal(await until(b, 'document.title'), 'here'); await b.wait(700); await b.close(); two.close();
  assert.deepEqual(got.filter(u => u !== '/page?t=x'), []);
});
// Chrome lets go of the requests it is holding when the guard dies. The way out has to be gone by then.
test('killed while it holds a pay request, nothing is sent', {timeout: 60e3}, async () => {
  const kid = spawn(process.execPath, ['--input-type=module', '-e', `import {openGuarded} from '${mod}/cart_guard.mjs';
    const b = await openGuarded({chrome: process.env.SHOP_CHROME, profile: '${dir}/dies', rules: ${JSON.stringify(RULES)}, at: ${JSON.stringify(at)}, chromeArgs: ['--ignore-certificate-errors-spki-list=${spki}']});
    await b.cdp('Page.navigate', {url: 'https://${H}/page?t=later'}); while (await b.ev('document.title') !== 'waiting') await b.wait(50); console.log('up'); setInterval(() => {}, 1e3)`], {stdio: ['ignore', 'pipe', 'inherit']});
  await within(new Promise(r => kid.stdout.once('data', r)), 30e3, 'start'); kid.kill('SIGSTOP'); await new Promise(r => setTimeout(r, 2500));   // frozen, so the page's requests stay held
  kid.kill('SIGKILL'); await new Promise(r => setTimeout(r, 2500)); assert.deepEqual(hits.filter(h => /held/.test(h.what)), []);
});
test('time runs out, and a Chrome that dies ends it', {timeout: 60e3}, async () => {
  const b = await open({lifeMs: 6000}); assert.equal((await within(b.ended, 15e3, 'timeout')).code, 'timeout'); await b.close();
  await assert.rejects(open({chrome: '/nonexistent/chrome'}), {code: 'chrome'});
  await assert.rejects(open({rules: []}), /empty/);
});
test('one run per profile, freed at the end, also after a kill', {timeout: 60e3}, async () => {
  const profile = `${dir}/one`, b = await open({profile}); await assert.rejects(open({profile}), {code: 'busy'}); await b.close(); const free = lockProfile(profile); assert(free); free();
  const kid = spawn(process.execPath, ['--input-type=module', '-e', `import {lockProfile} from '${mod}/lock.mjs'; console.log(!!lockProfile('${profile}')); setInterval(()=>{},1e3)`]);
  assert.match(String(await new Promise(r => kid.stdout.once('data', r))), /true/); assert.equal(lockProfile(profile), null);
  kid.kill('SIGKILL'); await new Promise(r => kid.once('exit', r)); const again = lockProfile(profile); assert(again, 'a dead run holds nothing');
  const dash = [path.join(mod, '../dash/tools/web_sites.mjs'), path.join(os.homedir(), 'modules/dash/tools/web_sites.mjs')].find(f => fs.existsSync(f));   // the sign-in's own copy of this lock
  if (dash) assert.match(spawnSync(process.execPath, ['--input-type=module', '-e', `import {lockProfile} from '${dash}'; console.log(lockProfile('${profile}'))`], {encoding: 'utf8'}).stdout, /^null/);
  again();
});
// Six runs find the same dead lock at the same moment: one gets it. Each says when it held it, on a common clock.
test('a dead lock goes to one taker', {timeout: 60e3}, async () => {
  const kids = [...Array(6)].map(() => { const c = spawn(process.execPath, ['--input-type=module', '-e', `import {lockProfile} from '${mod}/lock.mjs'; import rl from 'node:readline'; console.log('up');
    for await (const l of rl.createInterface({input: process.stdin})) { const [p, t] = l.split(' '); while (Date.now() < +t); let f, a = Date.now(), r = 'none'; try { f = lockProfile(p); if (f) { a = Date.now(); await new Promise(r => setTimeout(r, 60)); r = a + ' ' + Date.now(); f(); } } catch (e) { r = 'threw ' + e.message; } console.log(r); }`], {stdio: ['pipe', 'pipe', 'inherit']});
    const lines = [], asks = []; let rest = ''; c.stdout.on('data', d => { rest += d; for (let i; (i = rest.indexOf('\n')) >= 0; rest = rest.slice(i + 1)) { const l = rest.slice(0, i); asks.length ? asks.shift()(l) : lines.push(l); } });
    return {c, next: () => lines.length ? Promise.resolve(lines.shift()) : new Promise(r => asks.push(r))}; });
  try {
    await Promise.all(kids.map(k => k.next())); let none = 0;
    for (let i = 0; i < 60; i++) {
      const p = `${dir}/race${i}`; fs.mkdirSync(`${p}.lock`); fs.writeFileSync(`${p}.lock/owner`, `${os.hostname()}-4194300`); const t = Date.now() + 30;
      const got = await Promise.all(kids.map(k => { k.c.stdin.write(`${p} ${t}\n`); return k.next(); })); assert(!got.some(g => g.startsWith('threw')), got.join('; '));
      const held = got.filter(g => g !== 'none').map(g => g.split(' ').map(Number)).sort((a, b) => a[0] - b[0]); if (!held.length) none++;
      for (let j = 1; j < held.length; j++) assert(held[j][0] >= held[j - 1][1], `two at once: ${got.join('; ')}`);
    }
    assert(none < 60, 'nobody ever took it');
    if (none) console.log(`# ${none} of 60 dead locks were taken by nobody at the first try`);
  } finally { for (const k of kids) k.c.kill('SIGKILL'); }
});
// Frozen between making the folder and writing its name, a run is taken for dead. When it wakes, the name in the folder is another's.
test('a run that froze while it took the lock does not take it from the next one', {timeout: 30e3}, async () => {
  const p = `${dir}/froze`, kid = spawn(process.execPath, ['--input-type=module', '-e', `import fs from 'node:fs'; import {syncBuiltinESMExports} from 'node:module'; const w = fs.linkSync; let first = true;
    fs.linkSync = (...a) => { if (first) { first = false; process.stdout.write('made\\n'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2500); } return w(...a); }; syncBuiltinESMExports();
    const {lockProfile} = await import('${mod}/lock.mjs'); console.log(lockProfile('${p}') ? 'took it' : 'left it')`], {stdio: ['ignore', 'pipe', 'inherit']});
  let out = ''; const done = new Promise(r => kid.once('exit', r)); await new Promise(r => kid.stdout.on('data', d => { out += d; r(); }));
  const old = new Date(Date.now() - 60e3); fs.utimesSync(`${p}.lock`, old, old); assert.equal(lockProfile(p), null); const mine = lockProfile(p); assert(mine);
  await done; assert.match(out, /left it/); mine();
});
// A power cut can leave an empty owner, and an empty heir-1 with it: after a takeover the two are one file. Both copies of the lock clear them after 10 s.
// The six are up before they are told to try, and nobody lets go before the last has answered. So on a busy machine a late one can't find it free again.
test('an old empty owner file is cleared, a fresh one is left', {timeout: 60e3}, async () => {
  const files = [`${mod}/lock.mjs`, path.join(mod, '../dash/tools/web_sites.mjs')].filter(f => fs.existsSync(f));
  for (const [k, file] of files.entries()) {
    const kids = [...Array(6)].map(() => { const c = spawn(process.execPath, ['--input-type=module', '-e', `import {lockProfile} from '${file}'; import rl from 'node:readline'; let f; console.log('up');
      for await (const l of rl.createInterface({input: process.stdin})) { const [p, t] = l.split(' '); if (t) { while (Date.now() < +t); f = lockProfile(p); } else { f?.(); f = null; } console.log(!!f); }`], {stdio: ['pipe', 'pipe', 'inherit']});
      const said = rl.createInterface({input: c.stdout})[Symbol.asyncIterator](), hear = async () => (await said.next()).value; return {c, up: hear(), say: l => { c.stdin.write(`${l}\n`); return hear(); }}; });
    try {
      await Promise.all(kids.map(x => x.up));
      for (const names of [['owner'], ['owner', 'heir-1']]) for (let i = 0; i < 40; i++) {
        const p = `${dir}/hollow${k}${names.length}-${i}`, old = new Date(Date.now() - 60e3); fs.mkdirSync(`${p}.lock`); for (const x of names) fs.writeFileSync(`${p}.lock/${x}`, '');
        if (!i) { assert.equal(await kids[0].say(`${p} 1`), 'false', `${file} took a fresh one`); assert(fs.existsSync(`${p}.lock/owner`)); }
        for (const x of names) fs.utimesSync(`${p}.lock/${x}`, old, old); fs.utimesSync(`${p}.lock`, old, old);
        const at = Date.now() + 20, got = await Promise.all(kids.map(x => x.say(`${p} ${at}`))); assert.equal(got.filter(x => x === 'true').length, 1, `${file} ${names}: ${got}`);
        await Promise.all(kids.map(x => x.say('free'))); assert.deepEqual(fs.readdirSync(dir).filter(x => x.startsWith(path.basename(p))), []);
      }
    } finally { for (const {c} of kids) c.kill('SIGKILL'); }
  }
});
// `ulimit -f 0` stops every file at 0 bytes, as a full disk does. An empty name in the folder would keep the profile shut for good.
test('a run that could not write its name leaves nothing in the way', () => {
  for (const [n, owner] of [['full-new', null], ['full-dead', `${os.hostname()}-4194300`]]) {
    const p = `${dir}/${n}`; if (owner) { fs.mkdirSync(`${p}.lock`); fs.writeFileSync(`${p}.lock/owner`, owner); }
    const r = spawnSync('bash', ['-c', 'ulimit -f 0; exec "$0" --input-type=module -e "$1"', process.execPath, `import {lockProfile} from '${mod}/lock.mjs'; lockProfile('${p}')`], {encoding: 'utf8'}); assert.notEqual(r.status, 0);
    const old = new Date(Date.now() - 60e3); if (fs.existsSync(`${p}.lock`)) fs.utimesSync(`${p}.lock`, old, old);
    const f = lockProfile(p) || lockProfile(p); assert(f, n); f(); assert.deepEqual(fs.readdirSync(dir).filter(x => x.startsWith(`${n}.`)), []);
  }
});
