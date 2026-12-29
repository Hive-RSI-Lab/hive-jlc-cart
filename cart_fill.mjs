// Fills the factory's cart from one approved order package, in the guarded browser (cart_guard.mjs). It never opens checkout and can't pay: the
// guard refuses every request that isn't on the list. order.mjs is the agents' own tool for the same pages; this one runs with nobody watching, so
// - every button is named in full, with the page and the dialog it is in. None or two of them, or a dialog nobody expected, ends the run;
// - a choice that doesn't show as taken ends the run;
// - the layers and the size the factory finds must be the ones the owner saw on the card;
// - all choices are read again before the form is left, the factory's parts are held against the BOM, and the cart's line against the order.
// Started by core/cartrun.py, which holds the locks, checks the card and the files' hash, and writes the job. Not a command for an agent.
//   stdin   line 1: the job {dir, name, options, facts}, `program` when the factory loads one (a zip in `dir`, for the form's Function test), and `chrome` when it is not the google-chrome of this machine (core/shopchrome.py has hashed it); after READY on stdout a second line, "go", or the cart is left alone
//   stdout  READY just before the save, then one line of JSON: {state, code, step, items, total, currency, layers, size, baking, unchecked, later, maybe}
//           unchecked, with "filled" only: the parts placed that the BOM gives no factory number for, so nobody compared them: [{names: ["R1"], match: "C25744"}],
//           match being the number the factory chose by itself, null when its table shows none or more than one
//           later: what `total` leaves out, because the factory prices it after it has looked at the files: ["Function test"] when it loads a program, else the key isn't there
// What the page said (names, prices of other items) goes only to files in `dir`, the owner's own folder.
import fs from 'node:fs'; import path from 'node:path'; import readline from 'node:readline'; import {fileURLToPath} from 'node:url';
import {openGuarded, Ended} from './cart_guard.mjs'; import {resolveShipTo, pageCountry} from './shipto.mjs'; import {signedInUrl} from './signed.mjs'; import {SHOP_RULES} from './cart_list.mjs'; import {CONF} from './paths.mjs';
import {PCB, LIB, choice, taken as shows, middle, layupDialog, besides, THICKNESS, smallDifference, MONEY, TOTAL} from './form.mjs'; import {ROWS, PLACED, bomParts, leftOut, uncompared, allPlaced, misplaced} from './parts.mjs';
export {bomParts, leftOut, uncompared};

const H = 'cart.jlcpcb.com', QUOTE = `https://${H}/quote`, CART = `https://${H}/shopcart/cart`;
// The one word an agent or the card gets for what went wrong.
export const CODES = ['options', 'list', 'signed-out', 'already', 'upload', 'board', 'option', 'country', 'step', 'dialog', 'parts', 'moved', 'cart', 'total',
  'busy', 'chrome', 'refused', 'window', 'socket', 'timeout', 'closed', 'error'];
class Stop extends Error { constructor(code, step) { super(`${code}: ${step}`); this.code = code; this.step = step; } }
const J = JSON.stringify;
// The cart page's own call for its items. Until it has been answered the page says "All (0)" and "Your Cart is Empty", whatever is in the cart, and now and then it never asks.
const ADD = '/api/overseas-core-platform/newShoppingCart/addCart';   // the save: refused until the owner's card has been asked about
const PROGRAM = '/api/overseas-core-platform/shoppingCart/smtGood/uploadSmtPersonalFile';   // the form's upload for the program
export const LISTING = '/api/overseas-core-platform/shoppingCart/page';

// Which page this is, by what only that page shows.
const PAGES = {
  form: `/Detected \\d+ layer board/.test(document.body.innerText)&&!!document.querySelector('#smtQuoteRef')`,
  preview: `leaf('Change PCB specifications').length===1`,
  files: `document.querySelectorAll('input[type=file]').length===2&&buttons('Process BOM & CPL',null).length===1`,
  parts: `leaf('Review Matched Parts').length===1`,
  placements: `leaf('Select all top parts').length===1`,
  quote: `all('button.save-to-cart').length===1`,
};
const NAMES = {Top: ['Top Side', 'Top'], Bottom: ['Bottom Side', 'Bottom'], Both: ['Both Sides']};
const CURRENCY = /^(USD|EUR|GBP|CAD|AUD)$/;

const OPTIONS = ['qty', 'pcbaQty', 'type', 'side', 'desc', 'shipTo', 'finish', 'inner', 'stackup', 'via', 'minVia', 'remark', 'dnp'];
export function checkJob(j) {
  const o = j?.options, f = j?.facts;
  if (!o || !f || !/^[a-z0-9_]{8,40}$/.test(j.name) || !path.isAbsolute(j.dir || '')) throw new Stop('options', 'job');
  // What the factory's form would otherwise decide by itself, and the owner would pay for or declare to customs.
  for (const k of ['qty', 'pcbaQty', 'type', 'side', 'desc', 'shipTo']) if (o[k] === undefined) throw new Stop('options', k);
  // An option this doesn't know would be dropped without a word, and the board made another way than the card says.
  const strange = Object.keys(o).find(k => !OPTIONS.includes(k)); if (strange !== undefined) throw new Stop('options', /^\w{1,20}$/.test(strange) ? strange : 'name');
  if (!NAMES[o.side]) throw new Stop('options', 'side');
  if (j.program !== undefined && (!/^[a-z]{1,20}\.zip$/.test(j.program) || o.type !== 'Standard')) throw new Stop('options', 'program');   // the form offers it on Standard only
  if (!Number.isInteger(f.layers) || !(f.size === null || (Array.isArray(f.size) && f.size.length === 2 && f.size.every(v => v > 0)))) throw new Stop('options', 'facts');
  try { return resolveShipTo(o.shipTo); } catch { throw new Stop('options', 'shipTo'); }
}

// Items of the cart page, each as its lines of text. One bin icon per item; the item is the largest block with only that one in it. Below the cart the page keeps
// a second block, "3 items expired", whose items can't be bought and aren't in its "All (N)": they aren't items here either.
const BINS = `all('.main-cl-del__fa i.icon-remove_icon')`;
const LIVE = `(bins=>{const old=all('.main-cart').filter(c=>all('p',c).some(p=>/^\\d+ items? expired$/.test(T(p)))&&!all('.main-cart',c).length); return bins.filter(b=>!old.some(c=>c.contains(b)))})(${BINS})`;
const ITEMS = `(()=>{const bins=${BINS}; return ${LIVE}.map(b=>{let e=b; while(e.parentElement&&bins.filter(x=>e.parentElement.contains(x)).length===1&&e.parentElement!==document.body) e=e.parentElement; return lines(e)})})()`;
const NAMED = name => `(t=>t===${J(name)}||t.startsWith(${J(name + '_')}))`;
// This order's own item: the smallest block round its bin with both its lines (board, assembly) in it. The largest would take in the page's summary when it is alone in the cart.
const MINE = name => `${LIVE}.map(b=>{const bins=${BINS}; for(let e=b.parentElement;e&&e!==document.body;e=e.parentElement){if(bins.filter(x=>e.contains(x)).length>1) return null; const l=lines(e); if(l.filter(${NAMED(name)}).length>=2) return l} return null}).filter(l=>l&&l.filter(${NAMED(name)}).length===2)`;
export const itemsNamed = (items, name) => items.filter(l => l.some(t => t === name || t.startsWith(name + '_')));
// Its two lines, the bare board and the assembly, each from its name on; null if there aren't two. The page's summary is no part of them.
const halves = (lines, name) => {
  const at = lines.flatMap((t, i) => t === name || t.startsWith(name + '_') ? [i] : []); if (at.length !== 2) return null;
  const end = lines.findIndex((t, i) => i > at[1] && /^(summary|merchandise total|subtotal|shipping estimated)/i.test(t)); return [lines.slice(at[0], at[1]), lines.slice(at[1], end < 0 ? undefined : end)];
};
const cents = l => l.map(t => MONEY.exec(t)?.[1]).filter(Boolean).map(t => Math.round(+t.replace(/,/g, '') * 100));
// The sum of the two prices, or null when either line has none, more than one or a zero.
export function totalOf(lines, name) {
  const h = halves(lines, name), c = h?.map(cents);
  if (!h || !h[0].some(t => /^PCB prototype\s?:/.test(t)) || !h[1].some(t => /^(Standard|Economic) PCBA\s?:/.test(t)) || c.some(x => x.length !== 1 || x[0] <= 0)) return null;
  return (c[0][0] + c[1][0]) / 100;
}
// Does the cart's item say what was ordered: both quantities, the finish, the kind of assembly and its side?
export function sameOrder(lines, name, o) {
  const h = halves(lines, name), only = (l, n) => J(l.filter(t => /^\d+$/.test(t))) === J([String(n)]); if (!h) return false;
  return only(h[0], o.qty) && only(h[1], o.pcbaQty) && (!o.finish || h[0].some(t => t.split(', ').includes(o.finish)))
    && h[1].some(t => t.startsWith(o.type + ' PCBA')) && h[1].some(t => NAMES[o.side].some(n => t.toLowerCase() === `assemble ${n}`.toLowerCase()));
}
// job as above; ask() is awaited just before the save and must say true. slow: how long a page may take, settle: the rest after each press.
// rules, at and chromeArgs go to the guard as they are.
export async function fill(job, {profile, rules, ask, slow = 60e3, settle = 1200, lifeMs, at, chromeArgs}) {
  let b, step = 'start', saving = false; const out = {layers: null, size: null, baking: false}, log = [];
  const note = t => { log.push(`${new Date().toISOString()} ${t}`); };
  const keep = async n => { fs.writeFileSync(`${job.dir}/${n}.txt`, await b.ev('document.body.innerText') || '', {mode: 0o600}); await b.shot(`${job.dir}/${n}.png`); };
  const ev = js => b.ev(`(()=>{${LIB} return (${js})})()`);
  // Asked after each look at the page: is the time over? Never before the sixth look: on a busy computer a single one can take longer than the whole limit.
  const limit = ms => { const end = Date.now() + ms; let looks = 0; return () => ++looks > 5 && Date.now() > end; };
  const until = async (js, code, ms = slow) => { for (const over = limit(ms); ;) { const v = await ev(js); if (v) return v; if (over()) throw new Stop(code, step); await b.wait(150); } };
  // What `js` gives, once it has been the same for a moment and `good` of it isn't null: tables and prices come in after their headings.
  const still = async (js, good, code) => {
    let was, since = 0;
    for (const over = limit(slow / 6); ;) {
      const v = await ev(js), now = J(v), g = good(v); if (now !== was) { was = now; since = Date.now(); }
      if (g !== null && Date.now() - since >= slow / 30) return g;
      if (over()) throw new Stop(code, step);
      await b.wait(100);
    }
  };
  const clear = async () => { if (await ev('dialogs().length')) throw new Stop('dialog', step); };
  const mouse = (type, x, y) => b.cdp('Input.dispatchMouseEvent', {type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1});
  // A real click in the middle of the one element `js` gives, once that element is what lies there and still does with the mouse on it. It scrolls only when it
  // must, and then looks again: an open list hangs on its box and jumps to the box's other side after a scroll, so that another choice lies under the mouse.
  const press = async (js, code = 'step', ms = slow / 3) => {
    const spot = middle(js);
    for (const end = Date.now() + ms, over = limit(ms); ;) {
      const p = await until(spot, code, Math.max(0, end - Date.now())); await mouse('mouseMoved', ...p); await b.wait(120);
      const q = await ev(spot); if (q && Math.abs(q[0] - p[0]) < 1 && Math.abs(q[1] - p[1]) < 1) { await mouse('mousePressed', ...q); await mouse('mouseReleased', ...q); break; }
      if (over()) throw new Stop(code, step);
    }
    await b.wait(settle);
  };
  const away = async () => { await mouse('mouseMoved', 1, 1); await b.wait(60); };   // a colour that is only there under the mouse is no choice
  const taken = [];   // every choice made so far as [step, what must be true in the page]
  const holds = async js => { await away(); await until(js, 'option', slow / 6); taken.push([step, js]); };
  const type = async text => { await b.cdp('Input.insertText', {text}); await b.wait(settle); };
  // One named button on one named page. `dlg`: words of the dialog it is in; without it no dialog may be open.
  const button = async (page, name, dlg = null) => {
    step = `${page}: ${name}`; note(step);
    if (!await ev(PAGES[page])) throw new Stop('step', step);
    if (dlg === null) await clear();
    await press(`buttons(${J(name)},${J(dlg)})`);
  };
  const arrive = async page => { step = `to ${page}`; await until(PAGES[page], 'step', slow * 2); await b.wait(settle); };
  // One choice in a row of the form: the row by its whole label, the choice by its whole name, and it has to show as taken.
  const pick = async (label, names, inside = PCB, loose = false) => {
    step = `form: ${label}`; note(`${step} = ${names[0]}`); await clear();
    const js = choice(label, names, inside, loose); await press(js, 'option'); await holds(shows(js));
  };
  const upload = async (file, nth, of, selector = 'input[type=file]') => {
    const doc = await b.cdp('DOM.getDocument', {depth: -1}), n = await b.cdp('DOM.querySelectorAll', {nodeId: doc.root.nodeId, selector});
    if (!n.nodeIds || n.nodeIds.length < of) throw new Stop('upload', step);
    await b.cdp('DOM.setFileInputFiles', {nodeId: n.nodeIds[nth], files: [`${job.dir}/${file}`]}); await b.wait(settle);
  };
  const calls = new Set(); let answered = 0, lists = new Map(), listed = null;   // what the page's scripts asked for and have no answer to yet, and when the last one came
  // The cart asks for one list per kind of product and one of the expired items. lists: request -> {type, total}; total stays undefined until the shop has answered it and said
  // it went well. listed: how many items all the live lists hold together, or null while the boards' own list or any other live one has no such answer;
  // a kind asked for twice counts once, by the newest.
  const count = () => { const l = [...new Map([...lists.values()].map(x => [x.type, x])).values()]; listed = l.some(x => x.type === 'JLCPCB') && l.every(x => x.total !== undefined) ? l.reduce((n, x) => n + x.total, 0) : null; };
  const listAsked = p => { try { const q = JSON.parse(p.request.postData); if (q.expired !== true) lists.set(p.requestId, {type: q.type}); } catch { lists.set(p.requestId, {}); } count(); };
  const listCame = async (id, was) => { let v; try { const r = await b.cdp('Network.getResponseBody', {requestId: id}); v = JSON.parse(r.base64Encoded ? Buffer.from(r.body, 'base64').toString() : r.body); } catch {}
    const n = v?.success === true && v.code === 200 ? v.data?.total : undefined; if (Number.isInteger(n) && n >= 0 && was === lists.get(id)) { was.total = n; count(); } };
  const sentUp = new Map();   // the program's uploads: request -> true once the shop has taken it, false when it said no
  const order = String(job?.name).replace(/_[a-z0-9]+$/, '');
  const programCame = async id => { let v; try { const r = await b.cdp('Network.getResponseBody', {requestId: id}); v = JSON.parse(r.base64Encoded ? Buffer.from(r.body, 'base64').toString() : r.body); } catch {} sentUp.set(id, v?.success === true && v.code === 200); };
  const quiet = () => !calls.size && Date.now() - answered > slow / 60;
  // The cart's items, once the shop has sent its lists, the page shows as many as they hold and as its own count says, that has stayed so and no answer is still on its way.
  // An empty cart gets three times as long, because a wrong "empty" would put the order in twice. A page that never asks for the list is opened once more.
  const cart = async n => {
    step = `cart ${n}`;
    const page = `({url:location.href,items:/(^|\\n)SHOPPING CART(\\n|$)/.test(document.body?.innerText||'')?${ITEMS}:null,count:+(/(^|\\n|\\t)All \\((\\d+)\\)/.exec(document.body?.innerText||'')||[])[2]})`;
    for (let left = 2; left--;) {
      let same = '', since = 0; calls.clear(); lists = new Map(); listed = null; await b.cdp('Page.navigate', {url: CART}); await b.wait(settle);
      for (const end = Date.now() + slow / 2; Date.now() < end || (listed !== null && Date.now() < end + slow / 2); await b.wait(200)) {
        const v = await ev(page);
        if (v?.url?.startsWith('chrome-error:')) { note(`cart ${n}: the shop sent no page`); await b.wait(slow / 12); break; }
        if (v?.url && !v.url.startsWith('about:') && !signedInUrl(v.url, H, '/shopcart/')) throw new Stop('signed-out', step);
        const now = listed !== null && v?.items && v.items.length === v.count && v.count === listed ? J([v.count, itemsNamed(v.items, order).length]) : '';   // not their text: a clock on the page may be in it
        if (now !== same) { same = now; since = Date.now(); }
        if (now && quiet() && Date.now() - since > slow / (v.count ? 12 : 4)) { await keep(`cart-${n}`); return v.items; }
      }
      note(`cart ${n}: no items shown, the boards' list ${listed !== null ? `holds ${listed}` : lists.size ? 'did not come' : 'was never asked for'}`);
    }
    throw new Stop('cart', step);
  };
  const country = async want => {
    step = 'form: ship to'; if (await pageCountry(b) === want.code) return;
    await clear(); await press(`all('.quote-shipping-select-wrap')`, 'country');
    const dlg = `dialogs().filter(d=>all('.el-collapse-item__header',d).length)`;
    await press(`${dlg}.flatMap(d=>all('.el-collapse-item__header',d)).slice(0,1)`, 'country'); await press(`${dlg}.flatMap(d=>leaf(${J(want.name)},d)).filter(e=>!e.closest('.el-collapse-item__header'))`, 'country');
    for (const over = limit(slow / 6); await pageCountry(b) !== want.code;) { if (over()) throw new Stop('country', step); await b.wait(200); }
    if (await ev(`${dlg}.length`)) await press(`${dlg}.flatMap(d=>all('.el-dialog__headerbtn',d))`, 'country');
    await until('!dialogs().length', 'country', slow / 6);
  };

  try {
    const to = checkJob(job), o = job.options, f = job.facts, SMT = `(document.querySelector('#smtQuoteRef')||document.createElement('i'))`;
    if (!rules) throw new Stop('list', 'start');
    b = await openGuarded({profile, rules, lifeMs, at, chromeArgs, chrome: job.chrome, held: [ADD]}); let posts = 0;
    b.on(({method, params: p}) => { if (method === 'Network.requestWillBeSent' && /^(XHR|Fetch)$/.test(p.type)) { calls.add(p.requestId); const at = new URL(p.request.url).pathname; if (at === LISTING) listAsked(p); if (at === PROGRAM) sentUp.set(p.requestId, null); }
      else if (method === 'Network.responseReceived' && sentUp.has(p.requestId) && p.response.status !== 200) sentUp.set(p.requestId, false);
      else if (/^Network\.loading(Finished|Failed)$/.test(method) && calls.delete(p.requestId)) { answered = Date.now(); const l = lists.get(p.requestId); if (l && method.endsWith('Finished')) listCame(p.requestId, l);
        if (sentUp.get(p.requestId) === null) { if (method.endsWith('Finished')) programCame(p.requestId); else sentUp.set(p.requestId, false); } } });
    b.on(({method, params: p}) => { if (method === 'Fetch.requestPaused' && p.request.method === 'POST' && !p.responseStatusCode && !p.responseErrorReason) { const u = new URL(p.request.url); if (u.host === H && !rules.some(r => r.drop && r.host === H && r.path === u.pathname)) posts++; } });
    const before = await cart('before');
    if (itemsNamed(before, order).length) throw new Stop('already', step);   // an earlier run of this order got there

    // The page shows its file box before its scripts listen to it, and a file put there too early is lost without a word: then the page is opened once more.
    for (let left = 2; ;) {
      step = 'quote page'; calls.clear(); await b.cdp('Page.navigate', {url: QUOTE}); await until(`document.readyState==='complete'&&document.querySelectorAll('input[type=file]').length>0`, 'step');
      if (!signedInUrl(await b.ev('location.href'), H, '/quote')) throw new Stop('signed-out', step);
      for (const end = Date.now() + slow / 3; !quiet() && Date.now() < end;) await b.wait(200); await b.wait(settle);
      step = 'upload'; await upload(`${job.name}.zip`, 0, 1); let took;
      for (const over = limit(slow / 4); !(took = await ev(`/Uploading your files|Detected \\d+ layer board/.test(document.body.innerText)`)) && !over();) await b.wait(150);
      if (took) break; note('the page did not take the file'); if (!--left) throw new Stop('upload', step);
    }
    const found = await until(`/Uploading your files/.test(document.body.innerText)?null:/Detected (\\d+) layer board of ([\\d.]+)\\s?x\\s?([\\d.]+)\\s?mm/.exec(document.body.innerText)?.slice(1).map(Number)`, 'upload', slow * 3);
    [out.layers, ...out.size] = found; step = 'board'; note(`found ${found}`);
    const near = (a, c) => Math.abs(a[0] - c[0]) <= 0.3 && Math.abs(a[1] - c[1]) <= 0.3;   // the factory rounds
    if (found[0] !== f.layers || (f.size && !near(out.size, f.size) && !near(out.size, [f.size[1], f.size[0]]))) throw new Stop('board', step);
    step = 'cookie notice'; if (await ev(`dialogs().some(d=>!all('button,.el-button',d).some(x=>T(x)==='Reject All'))`)) throw new Stop('dialog', step); if (await ev(`all('button').some(x=>T(x)==='Reject All')`)) await press(`all('button').filter(x=>T(x)==='Reject All')`); await clear();
    await country(to);

    step = 'form: PCB Qty'; await clear(); await press(`all('.qtySelect')`, 'option'); await press(`all('.qty-select-list li').filter(e=>T(e)===${J(String(o.qty))})`, 'option');
    await holds(`all('.qtySelect').some(e=>[T(e),e.value,...all('input',e).map(i=>i.value)].includes(${J(String(o.qty))}))`);
    step = 'form: PCB Thickness'; await holds(`${THICKNESS}===1.6`);   // the card offers no other, so a form that opens at another one is not the board the owner agreed to
    if (o.finish) await pick('Surface Finish', [o.finish]);
    if (o.inner) await pick('Inner Copper Weight', [o.inner]);
    if (o.stackup) {
      // Yes offers the layups for this thickness, in a dialog for some boards and in a row on the form for others. The form then shows the one that was taken.
      await pick('Specify Stackup', ['Yes']); step = 'form: Layer Stackup'; note(`${step} = ${o.stackup}`);
      const LAY = layupDialog(f.layers), asks = besides(LAY), own = `${LAY}.flatMap(d=>leaf(${J(o.stackup)},d))`, inRow = choice('Layer Stackup', [o.stackup]);
      if (await still(`[dialogs().length,${LAY}.length,!!row('Layer Stackup',${PCB})]`, ([open, lay, onForm]) => open ? (open === 1 && lay === 1 ? 'dialog' : null) : onForm ? 'row' : null, 'dialog') === 'dialog') {
        await press(own, 'option'); await away(); await until(`${own}.length===1&&dark(${own}[0])`, 'option', slow / 6);
        await button('form', 'Confirm', 'Layer Stackup'); step = 'form: Layer Stackup'; await until(`!${LAY}.length||${asks}.length>0`, 'dialog', slow / 6);
      } else { await press(inRow, 'option'); await away(); }
      // The layup's real thickness can differ a little from the form's 1.6 mm, which nothing here changes; the shop asks, on top of the layup dialog. Yes keeps it, and any larger difference ends the run.
      if (await still(`[${asks}.length,${LAY}.length,${shows(inRow)}]`, ([ask, lay, on]) => ask ? 'asks' : on && !lay ? 'kept' : null, 'option') === 'asks') {
        if (!smallDifference(await ev(`(a=>a.length===1?T(a[0]):'')(${asks})`), 1.6)) throw new Stop('dialog', step);
        await button('form', 'Yes', 'thickness'); step = 'form: Layer Stackup'; await until('!dialogs().length', 'dialog', slow / 6);
      }
      step = 'form: Layer Stackup'; await holds(shows(inRow));
    }
    if (o.via) await pick('Via Covering', [o.via]);
    if (o.minVia) await pick('Min via hole size/diameter', o.minVia.includes('/') ? [o.minVia] : [o.minVia, o.minVia + '/('], PCB, !o.minVia.includes('/'));
    step = 'form: assembly'; if (!await ev(`leaf('PCBA Type',${SMT}).length`)) await press(`all('#smtQuoteRef .switch-btn')`); await until(`leaf('PCBA Type',${SMT}).length===1`, 'step', slow / 2);
    await pick('PCBA Type', [o.type], SMT); await pick('Assembly Side', NAMES[o.side], SMT);
    step = 'form: PCBA Qty'; const n = String(o.pcbaQty), qty = `(l=>{for(let e=l.length===1?l[0]:null;e;e=e.parentElement){const a=all('input',e); if(a.length||T(e)!=='PCBA Qty') return a} return []})(leaf('PCBA Qty',${SMT}))`;   // the box nearest to the words: the options below have boxes too
    if (!await ev(`${qty}.length`)) await pick('PCBA Qty', [n], SMT);
    else {
      await press(qty, 'option');
      if (await ev(`${qty}[0].readOnly`)) await press(`all('.el-select-dropdown__item').filter(e=>T(e)===${J(n)})`, 'option'); else { await ev(`${qty}[0].select()`); await type(n); await ev(`${qty}[0].blur()`); }
      await holds(`${qty}[0]?.value===${J(n)}`);
    }
    if (job.program) {   // the factory loads it: Function test, Yes, and the zip. The form charges nothing for it here; the factory quotes it after it has looked at the files
      step = 'form: Function test'; note(step); await clear(); const R = `all('#smtQuoteRef [data-service-code="S25"]')`, box = `${R}.flatMap(r=>all('.el-select input',r))`;
      for (const over = limit(slow / 8); !await ev(`${R}.length`) && !over();) await b.wait(150);   // the options come in late and open by themselves; a press then would close them
      if (!await ev(`${R}.length`)) await press(`all('#smtQuoteRef .collapse-options__title')`, 'option');
      await press(box, 'option'); await press(`all('[data-testid="smt-exclusive-option-S25-O2"]').filter(e=>T(e)==='Yes')`, 'option'); await holds(`${box}.length===1&&${box}[0].value==='Yes'`);
      step = 'form: program'; note(step); await upload(job.program, 0, 1, '#smtQuoteRef [data-service-code="S25"] input[type=file]');
      for (const end = Date.now() + slow; ![...sentUp.values()].includes(true); await b.wait(100)) if ([...sentUp.values()].includes(false) || Date.now() > end) throw new Stop('upload', step);
      await holds(`(l=>l.length===1&&T(l[0]).split(' ').includes(${J(job.program)}))(${R}.flatMap(r=>all('li.file-list--item',r)))`);
    }
    if (o.remark) {   // last, so that no other choice can undo it
      step = 'form: PCB Remark'; note(step); await clear(); const pen = `leaf('PCB Remark',${PCB}).flatMap(e=>all('img',e.parentElement))`, box = `all('textarea',${PCB}).filter(e=>!e.closest('#smtQuoteRef'))`;
      if (!await ev(`${pen}.length`)) await press(`all('.collapse-options__title',${PCB}).filter(e=>/^Advanced Options/.test(T(e))&&!e.closest('#smtQuoteRef')).slice(-1)`, 'option');
      if (!await ev(`${box}.length`)) await press(pen, 'option');   // the pencil opens a box in the form itself; it has no button of its own
      await press(box, 'option'); await ev(`${box}[0].select()`); await type(o.remark); await ev(`${box}[0].blur()`);
      await holds(`${box}[0]?.value===${J(o.remark)}`);
    }
    for (const [at, js] of taken) { step = at; if (!await ev(js)) throw new Stop('option', step); }   // a later choice can undo an earlier one
    await keep('form'); await button('form', 'NEXT');

    await arrive('preview'); step = 'preview: choices';   // the factory's own summary of what was chosen
    const said = (k, vs) => `${J(vs.map(v => `${k}: ${v}`))}.some(v=>lines(document.body).some(l=>l.replace(/\\s+/g,' ')===v))`;
    await until([said('PCBA Type', [o.type]), said('Assembly Side', NAMES[o.side]), said('PCBA Qty', [n])].join('&&'), 'option', slow / 6);
    await button('preview', 'NEXT');
    await arrive('files'); step = 'files: upload'; await upload('bom.csv', 0, 2); await upload('cpl.csv', 1, 2); await button('files', 'Process BOM & CPL');

    await arrive('parts'); await keep('parts'); step = 'parts: rows';   // a row of one cell without a box to tick is a heading ("Unmatched components")
    const bom = bomParts(fs.readFileSync(`${job.dir}/bom.csv`, 'utf8')), {left, unchecked, rows} = await still(ROWS, v => { const left = leftOut(v || [], bom, o.dnp || []), unchecked = left && uncompared(v, bom); return unchecked && {left, unchecked, rows: v}; }, 'parts');
    note(`not compared with the BOM: ${unchecked.map(u => `${u.names} ${u.match}`).join('; ') || 'none'}`);
    await button('parts', 'NEXT'); step = 'to placements';
    if (await until(`(${PAGES.placements}&&!dialogs().length)?'there':dialogs().length?'asks':''`, 'step', slow * 2) === 'asks') {
      if (!left.length || !await ev(`dialogs().length===1&&T(dialogs()[0]).includes('unselected parts')`)) throw new Stop(left.length ? 'dialog' : 'parts', step);
      await button('parts', 'Do not place', 'unselected parts');
    }
    // What the drawing lists is held against the parts page before it, one side at a time (parts.mjs). A list that doesn't fill is taken as it is: its parts are then missing.
    await arrive('placements'); await keep('placements'); step = 'placements: rows'; const view = async side => {
      if (side) await press(`leaf(${J(side)})`, 'parts');
      try { return await still(PLACED, v => v.list.length && (side ? v.side === side : v.side) ? v : null, 'parts'); } catch (e) { if (!(e instanceof Stop)) throw e; return ev(PLACED); } };
    const astray = misplaced(await allPlaced(view, o.side === 'Both', rows), rows); if (astray.length) { note(`the drawing: ${astray.join('; ')}`); throw new Stop('parts', step); }
    await button('placements', 'NEXT');

    await arrive('quote'); step = 'quote: ship to'; if (await pageCountry(b) !== to.code) throw new Stop('country', step);
    step = 'quote: product description'; await clear(); const desc = `all('.el-cascader input.el-input__inner')`, words = t => t.replace(/\s+/g, ' ').trim();
    await press(desc, 'option'); for (const d of o.desc) await press(`all('.el-cascader-node').filter(e=>T(e)===${J(words(d))})`, 'option');
    const says = words(await ev(`${desc}[0]?.value`) || ''), last = words(o.desc.at(-1)); if (says !== last && says !== o.desc.map(words).join(' / ')) throw new Stop('option', step);   // a name can hold a "/" itself
    step = 'quote: price'; const quoted = await still(TOTAL, v => MONEY.exec(v || '')?.[1] || null, 'total');   // the cart must come to the same
    if (job.program) { step = 'quote: program'; await until(`leaf('Function test:').length===1&&/Quote after review/.test(document.body.innerText)`, 'option', slow / 6); out.later = ['Function test']; }   // it came along, and its price is not in the total
    await keep('quote'); step = 'the card'; if (await ask() !== true) throw new Stop('moved', step);
    b.release();   // until here the page couldn't put anything in the cart by itself

    const url = await b.ev('location.href'), save = async () => { saving = true; await button('quote', 'SAVE TO CART'); };
    await save();
    for (const over = limit(slow); ;) {   // the save is done when the page moves on. Parts that must be baked first are asked about once; the fee isn't in the cart's total
      step = 'saving'; if (await b.ev('location.href') !== url) break;
      if (await ev('dialogs().length')) {
        if (out.baking || !await ev(`dialogs().length===1&&T(dialogs()[0]).includes('Baking Required')`)) throw new Stop('dialog', step);
        out.baking = true; await keep('baking'); const sent = posts; await button('quote', 'Confirm', 'Baking Required'); await until('!dialogs().length', 'dialog', slow / 6);
        // Its Confirm may save by itself, and the page moves on only then: a second press would put the order in twice. So only when Confirm sent nothing.
        for (const waited = limit(slow / 6); await b.ev('location.href') === url && !waited();) await b.wait(200);
        if (posts === sent && await b.ev('location.href') === url && await ev(PAGES.quote)) await save();
      }
      if (over()) throw new Stop('cart', step);
      await b.wait(200);
    }
    const after = await cart('after'), mine = itemsNamed(after, job.name);
    if (mine.length !== 1 || after.length !== before.length + 1) throw new Stop('cart', step);
    const own = await ev(MINE(job.name)); step = 'cart: what it says'; if (own.length !== 1 || !sameOrder(own[0], job.name, o)) throw new Stop('cart', step);
    step = 'total'; const total = totalOf(own[0], job.name), money = await ev(`[...new Set(document.body.innerText.split(/[\\n\\t]+/).map(s=>s.trim()).filter(s=>${CURRENCY}.test(s)))]`);
    if (total === null || Math.round(total * 100) !== Math.round(+quoted.replace(/,/g, '') * 100) || money.length !== 1) throw new Stop('total', step);
    return {state: 'filled', items: 1, total, currency: money[0], unchecked, ...out};
  } catch (e) {
    let code = e instanceof Stop || e instanceof Ended ? e.code : 'error'; note(`${code} at ${step}: ${e.what || e.message}`);
    // signed out, the shop sends the cart page to its sign-in, which isn't on the list
    if (e instanceof Ended && code === 'refused' && step === 'cart before' && /^GET https:\/\/(passport\.|[^/]*\/[^?]*(login|signin))/i.test(e.what)) code = 'signed-out';
    if (b && !(e instanceof Ended)) await keep('stop').catch(() => {});
    return {state: code === 'signed-out' ? code : 'failed', code: CODES.includes(code) ? code : 'error', step, ...(saving ? {maybe: true} : {}), ...out};   // maybe: it can be in the cart all the same
  } finally { await b?.close().catch(() => {}); try { fs.writeFileSync(`${job.dir}/log.txt`, log.join('\n') + '\n', {mode: 0o600}); } catch {} }
}

// stdin and stdout as at the top. Takes no arguments and no settings from outside: `more` is for the test's own starter.
export async function main(more = {}) {
  process.umask(0o077); const lines = readline.createInterface({input: process.stdin})[Symbol.asyncIterator](), next = async () => (await lines.next()).value;
  const profile = more.profile || `${CONF}/jlc-profile`;
  let r; try {
    const job = JSON.parse(await next());
    // Nobody has signed in here. Starting Chrome would make an empty profile, and in a new ~/.config/hive it would hide the one in ~/.config/h2.
    if (!more.profile && !fs.existsSync(profile)) r = {state: 'signed-out', code: 'signed-out', step: 'start'};
    else r = await fill(job, {profile, rules: SHOP_RULES, ask: async () => { process.stdout.write('READY\n'); return await next() === 'go'; }, ...more});
  } catch { r = {state: 'failed', code: 'error'}; }
  process.stdout.write(JSON.stringify(r) + '\n', () => process.exit(0));
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
