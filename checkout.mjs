// checkout.mjs - JLC checkout through `hive buy record` (or `h2`: HIVE_CMD), signed in with this profile's session (session-export.mjs).
//   node checkout.mjs dry STEPS.json [--max-total N] [--contact FILE]   practice walk: no card, presses nothing at Place Order
//   node checkout.mjs pay BUY_ID STEPS.json [--contact FILE]            a paid run, after the person approved BUY_ID in Link. Two per buy (README
//                                                                         "Checkout"): pay_steps.py's file makes the order, unpaid; finish steps pay it
//   node checkout.mjs requote SHOPS.json [--contact FILE] [--rate CUR=X] `hive buy requote`, signed in: shops marked "session": true get
//                                                                         the session (a dry run each, no card), the others run as ever
// The session goes to a fresh mkdtemp dir (mode 700) in $TMPDIR and is deleted when the run ends, on any exit or signal.
// Rules (the hive's ruling on JLC checkouts): one Link request per order, for the full total after shipping is chosen, naming JLCPCB; a total
// a cent off or a changed cart means cancel and ask again; never tick save-card, never top up, never buy a coupon; a 3-D Secure
// prompt is the person's step (buy record exits 6). See checkout-steps.example.json for the steps' shape.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import {spawn, execFileSync} from 'node:child_process'; import {CMD, STATE} from './paths.mjs';
const here = path.dirname(new URL(import.meta.url).pathname);
const [mode, ...rest] = process.argv.slice(2);
const usage = () => { console.error('usage: node checkout.mjs dry STEPS.json [--max-total N] [--contact FILE]\n       node checkout.mjs pay BUY_ID STEPS.json [--contact FILE]\n       node checkout.mjs requote SHOPS.json [--contact FILE] [--rate CUR=X]'); process.exit(2); };
const opt = (name) => { const i = rest.indexOf(name); if (i < 0) return null; const v = rest[i + 1]; if (!v || v.startsWith('--')) usage(); rest.splice(i, 2); return v; };
const maxTotal = opt('--max-total'), contact = opt('--contact'), rate = opt('--rate');
let buyArgs;
if (rate && mode !== 'requote') usage();
if (mode === 'dry' && rest.length === 1) buyArgs = ['record', '--dry', '--url', 'https://jlcpcb.com/', '--steps', rest[0], ...(maxTotal ? ['--max-total', maxTotal] : [])];
else if (mode === 'pay' && rest.length === 2 && !maxTotal) buyArgs = ['record', rest[0], '--steps', rest[1]];
else if (mode === 'requote' && rest.length === 1 && !maxTotal) buyArgs = ['requote', rest[0], ...(rate ? ['--rate', rate] : [])];
else usage();
// a real run's host comes from the buy's url: it must be JLCPCB's main site, the same host the dry run walked (a cart. or www. url
// would stop at JLC's own pages, or read JLC's redirect after the order button as a bank's step)
let marker = null;
if (mode === 'pay') {
  // the walked file can't pay: the recorder counts its Submit Order as a placed order, so an unlike payment page after it would cost the approval
  let s; try { const j = JSON.parse(fs.readFileSync(rest[1], 'utf8')); s = Array.isArray(j) ? j : j.steps; if (!Array.isArray(s)) throw 0; } catch { console.error("checkout: can't read the steps in " + rest[1]); process.exit(2); }
  if (s.some(x => /submit order/i.test(String(x?.place ?? '')))) { console.error("checkout: " + rest[1] + " presses Submit Order as its place step, so it is a dry walk's file. Make the first paid run's file from it: python3 pay_steps.py " + rest[1] + ' --total TOTAL --out FILE'); process.exit(2); }
  if (s.some(x => /submit order/i.test(String(x?.click ?? '')))) { if (!/^[\w-]+$/.test(rest[0])) usage(); marker = path.join(STATE, 'jlc-submitted', rest[0]); }
  let b; try { b = JSON.parse(execFileSync(CMD, ['buy', 'show', rest[0]], {encoding: 'utf8'})); } catch { console.error('checkout: ' + CMD + ' buy show ' + rest[0] + ' failed'); process.exit(2); }
  if (!/^https:\/\/jlcpcb\.com\//.test(b.url || '') || !/jlcpcb/i.test(b.merchant || '')) { console.error('checkout: the buy must name JLCPCB with --url https://jlcpcb.com/; this one is ' + (b.merchant || '?') + ' at ' + (b.url || '?')); process.exit(2); }
}
if (contact) buyArgs.push('--contact', contact);
// a run killed with SIGKILL can't delete its session: sweep this user's session dirs older than an hour (no run is that long)
const tdir = process.env.TMPDIR || os.tmpdir();
for (const d of fs.readdirSync(tdir)) {
  if (!d.startsWith('jlc-session-')) continue;
  try { const st = fs.lstatSync(path.join(tdir, d)); if (st.isDirectory() && st.uid === process.getuid() && Date.now() - st.mtimeMs > 3600e3) fs.rmSync(path.join(tdir, d), {recursive: true, force: true}); } catch {}
}
// The ledger can't tell that Submit Order was pressed (it is a click there), so a note per buy does: written before the run that makes the
// order, taken away only when that run ended by itself without reaching the button. While it stands, that run is refused: it would make a
// second order.
if (marker) {
  if (fs.existsSync(marker)) { console.error('checkout: an earlier run of ' + rest[0] + ' got to Submit Order, or was killed before it could say (' + fs.statSync(marker).mtime.toISOString() + '). A second one could make a second order. Look for the new order with orders.mjs and pay that one (README Checkout, run 2). Only if the list has no new order, delete ' + marker + ' and run this again'); process.exit(2); }
  fs.mkdirSync(path.dirname(marker), {recursive: true, mode: 0o700}); fs.writeFileSync(marker, '', {mode: 0o600, flag: 'wx'});
}
const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'jlc-session-'));
const clean = () => { try { fs.rmSync(tmp, {recursive: true, force: true}); } catch {} };
process.on('exit', clean);
// a signal goes on to the child (buy passes it to the recorder, which deletes its own unscanned staging dir); a Ctrl-C reaches the
// whole group anyway. If this process is SIGKILLed, the recorder sees HIVE_BUY_WATCH_PID gone within a second and stops.
let child = null, signalled = false, submitted = false;
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { signalled = true; if (child) child.kill(sig); else process.exit(130); });
const run = (cmd, args) => new Promise(res => { child = spawn(cmd, args, {stdio: ['inherit', marker ? 'pipe' : 'inherit', 'inherit'], env: {...process.env, HIVE_BUY_WATCH_PID: String(process.pid), H2_BUY_WATCH_PID: String(process.pid)}});
  let tail = ''; child.stdout?.on('data', d => { process.stdout.write(d); tail += d; if (/^step \d+: .*\bclick="(?:[^"\\\n]|\\.)*submit order/im.test(tail)) submitted = true; tail = tail.slice(-4000); });
  child.on('close', (code, sig) => { child = null; if (sig) signalled = true; res(code ?? (sig ? 130 : 1)); }); child.on('error', () => { child = null; res(1); }); });
fs.chmodSync(tmp, 0o700);
const sess = path.join(tmp, 'session.json');
let rc = await run('node', [path.join(here, 'session-export.mjs'), sess]);
if (rc === 0) rc = await run(CMD, ['buy', ...buyArgs, '--session', sess]);
if (marker && !submitted && !signalled) fs.rmSync(marker, {force: true});
process.exit(rc);
