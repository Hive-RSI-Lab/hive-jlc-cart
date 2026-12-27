// cdp.mjs - tiny headless-Chrome CDP helper (node 22, google-chrome). Persistent profile keeps the JLC session.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import {CONF, INDOORS} from './paths.mjs';
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const PROFILE = process.env.JLC_PROFILE || `${CONF}/jlc-profile`;
// Chrome talks over a debug pipe, not a port: on a loopback port any account on the machine could attach and read the signed-in
// profile's cookies. The pipe also ends with this process, so a killed run takes its Chrome with it.
export async function launch({headless = true} = {}) {
  fs.mkdirSync(PROFILE, {recursive: true, mode: 0o700}); fs.chmodSync(PROFILE, 0o700);
  // one Chrome per profile: while the person signs in from the dashboard (or another run is going) this one stops, not waits
  let owner = 0; try { owner = +fs.readlinkSync(`${PROFILE}/SingletonLock`).split('-').pop(); } catch {}
  if (owner) { let alive = false; try { process.kill(owner, 0); alive = true; } catch {}
    if (alive) throw Error('busy: another Chrome is using the JLC profile (a dashboard sign-in or another run); try again when it ends'); }
  const ch = spawn('google-chrome', [headless ? '--headless=new' : '', '--no-sandbox', '--disable-gpu', '--window-size=1400,1000',
    '--disable-blink-features=AutomationControlled', '--remote-debugging-pipe', `--user-data-dir=${PROFILE}`, ...INDOORS.args(PROFILE), 'about:blank'].filter(Boolean),
    {stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], env: {...process.env, ...INDOORS.env(PROFILE)}});
  const [, , , toChrome, fromChrome] = ch.stdio;
  let id = 0, rest = Buffer.alloc(0), sid = null; const pend = {}; const handlers = [];
  const gone = () => { for (const k in pend) { pend[k]({error: 'Chrome exited'}); delete pend[k]; } };
  ch.on('exit', gone); ch.on('error', gone); toChrome.on('error', () => {}); fromChrome.on('error', () => {});
  fromChrome.on('data', buf => { rest = Buffer.concat([rest, buf]);
    for (let end; (end = rest.indexOf(0)) >= 0; rest = rest.subarray(end + 1)) { const m = JSON.parse(rest.toString('utf8', 0, end));
      if (m.id && pend[m.id]) { pend[m.id](m.result || m.error); delete pend[m.id]; } else if (!m.id) handlers.forEach(h => { try { h(m); } catch {} }); } });
  const send = (method, params, session) => new Promise(r => { if (ch.exitCode !== null) return r({error: 'Chrome exited'});
    const i = ++id; pend[i] = r; toChrome.write(JSON.stringify({id: i, method, params, ...(session ? {sessionId: session} : {})}) + '\0'); });
  // cdp() talks to the page; Browser.* and Target.* go to the browser itself
  const cdp = (method, params = {}) => send(method, params, /^(Browser|Target)\./.test(method) ? null : sid);
  let tgt;
  for (let i = 0; i < 100 && !tgt; i++) { tgt = (await send('Target.getTargets', {})).targetInfos?.find(t => t.type === 'page'); if (!tgt) await sleep(200); }
  if (!tgt) { ch.kill('SIGKILL'); throw Error('Chrome opened no page'); }
  sid = (await send('Target.attachToTarget', {targetId: tgt.targetId, flatten: true})).sessionId;
  await cdp('Network.enable'); await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('DOM.enable');
  await cdp('Emulation.setUserAgentOverride', {userAgent: (await cdp('Browser.getVersion')).userAgent.replace('HeadlessChrome', 'Chrome')});
  const ev = async (expr) => { const r = await cdp('Runtime.evaluate', {expression: expr, returnByValue: true, awaitPromise: true}); return r.result?.value; };
  const goto = async (url, ms = 6000) => { await cdp('Page.navigate', {url}); await sleep(ms); };
  const shot = async (path) => { const r = await cdp('Page.captureScreenshot', {format: 'png'}); fs.writeFileSync(path, Buffer.from(r.data, 'base64')); };
  // Browser.close is a clean exit, so Chrome writes JLC's renewed session cookies to the profile (a bare SIGTERM can lose the last
  // ~30 s of them, and with them the sign-in). Waits up to 5 s for Chrome to go, then kills it.
  const close = async () => {
    if (ch.exitCode === null) { const gone = new Promise(r => ch.once('exit', r)); cdp('Browser.close').catch(() => {});
      await Promise.race([gone, sleep(5000)]); }
    if (ch.exitCode === null) ch.kill('SIGKILL'); };
  return {cdp, ev, goto, shot, close, on: h => handlers.push(h)};
}
