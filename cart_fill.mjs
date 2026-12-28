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
import {PCB, LIB, choice, taken as shows, middle, layupDialog, besides, smallDifference} from './form.mjs';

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
const MONEY = /^(?:US|CA|AU|C|A)?[$€£]\s?((?:\d{1,3}(?:,\d{3})+|\d{1,7})\.\d\d)$/, CURRENCY = /^(USD|EUR|GBP|CAD|AUD)$/;

export function checkJob(j) {
  const o = j?.options, f = j?.facts;
  if (!o || !f || !/^[a-z0-9_]{8,40}$/.test(j.name) || !path.isAbsolute(j.dir || '')) throw new Stop('options', 'job');
  // What the factory's form would otherwise decide by itself, and the owner would pay for or declare to customs.
  for (const k of ['qty', 'pcbaQty', 'type', 'side', 'desc', 'shipTo']) if (o[k] === undefined) throw new Stop('options', k);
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
// Designator -> the factory's part number the BOM asks for: '' when it gives none, '?' when it can't be told: two numbers, a number not written like the
// factory's in a place for them, two rows for one part, or a part the BOM itself marks as not fitted. '?' never equals a match, so such a part goes on only
// when it is left out and the card says so. In doubt it is '?': a needless stop costs the owner a look, a wrong part costs the board.
const PART = /^C[1-9]\d*$/, NONE = /^(|[-–—~.?/0]+|n\.?\/?a\.?|none|tbd)$/i, NUM = /part|\bno\b|num|#|code|\bid\b|sku|pn\b|p\/n|\bref\b/i, TAG = /lcsc|jlc/i;
const ABOUT = /price|cost|stock(?! ?(code|no|num|#))|qty|quantity|link|url|footprint|package|desc|categ|type|class|rotation|status|name|manuf|mfr|mpn|library|basic|\balt/i, MPN = /mpn|mfr|manuf/i;
const OURS = h => TAG.test(h) && !ABOUT.test(h) && (NUM.test(h) || /^(lcsc|jlc(pcb)?)$/i.test(h)), ANY = h => !ABOUT.test(h) && /part|supplier|order|sku|code|vendor|distributor/i.test(h);   // a column for the factory's numbers; for any shop's
const SIZES = /^C(1005|1206|1210|1608|1808|1812|1825|2010|2012|2220|2225|2512|3216|3225|4520|4532|5750)$/;   // package names written like a number
const plain = t => t.replace(/_/g, ' ').replace(/[(（]([^)）]*)[)）]/g, (_, x) => TAG.test(x) ? ` ${x} ` : ' ').replace(/\s+/g, ' ').trim();   // "LCSC_PN", "LCSC Part # (Basic type)", "Part # (LCSC)"
// Not fitted: said in any cell, or by a column of its own ("DNP", "Exclude from board", "Fitted?", a quantity of 0).
const OFF = /(?<![a-z]{2})dn[pfilm](?![a-z])|\b(do not|don ?t|not) (be )?(populated?|placed?|fit(ted)?|stuff(ed)?|mount(ed)?|install(ed)?|assembled?|load(ed)?|used?)\b|\b(un(populated|fitted|mounted|stuffed)|no ?(pop|stuff|fit|load|mount)|omit(ted)?)\b|^(dns|n ?[fpcim])$/i, BESIDE = /(?<![A-Za-z0-9])([Dd][Nn][Ss]|[Nn] ?[Cc]|(?<!\d ?)N ?F)(?![A-Za-z0-9])/;   // "10k NC", in the value's column only; "2.2 nF" is a capacitor
const SEAT = /^(is )?(populated?|population|fit(ted)?|install(ed)?|assembl(y|ed?)|place(d|ment)?|mount(ed|ing)?|stuff(ed)?|load(ed)?|(include )?(in|on) (bom|board)|smt)$/i, NO = /^(0|no?|not|false|x|none|unfitted)$/i, YES = /^(0|no?|false|none|n ?\/? ?a|f|fit(ted)?|populated?|placed?|)$/i;
const words = t => t.replace(/\b([a-z])\.(?=[a-z]\b)/gi, '$1').replace(/[_\-.?'’~]+/g, ' ').replace(/\s+/g, ' ').trim();
const offCell = (h, c) => { h = words(h); c = words(c).replace(/[/|]+/g, ' ').trim(); return OFF.test(c) || /^(comment|value)\b/i.test(h) && BESIDE.test(c) || (OFF.test(h) || /exclude(?!.*sim)/i.test(h)) && !YES.test(c) || SEAT.test(h) && NO.test(c) || /^(qty|quantity)\b/i.test(h) && c === '0'; };
// The numbers in one cell, '?' for one that can't be read.
function cellParts(h, cell) {
  if (/datasheet/i.test(h)) return [];   // a maker's paper, often kept at the factory's shop under another number
  let t = cell.trim().toUpperCase().replace(/С/g, 'C'), out = []; const all = r => t.match(r) || [];   // a Cyrillic letter that looks like C
  if (OURS(h)) return NONE.test(t) ? [] : (out = all(/(?<![A-Z0-9])C[1-9]\d*(?![A-Z0-9])/g)).length ? out : ['?'];
  t = t.replace(/(HTTPS?:|WWW\.)[^\s;,]*/g, u => {   // the part's page at the factory's shop: its number comes last, after the maker's
    const find = s => s.match(/(?<![A-Z0-9])C[1-9]\d{2,}(?![A-Z0-9])/g) || []; if (TAG.test(h + u)) out.push(...([find(u.split(/[?#]/)[0]), find(u)].find(l => l.length)?.slice(-1) || (/\d{3}/.test(u) ? ['?'] : []))); return ' '; }).trim();
  if (TAG.test(t)) {
    t = t.replace(/LCSC|JLC(PCB)?/g, ' @ ').replace(/-/g, ' '); const l = [...all(/(?<![A-Z0-9])C[1-9]\d{2,}(?![A-Z0-9])/g), ...all(/(?<=@[^A-Z0-9]*)C[1-9]\d*(?![A-Z0-9])/g)];
    return out.concat(l.length ? l : /(?<![A-Z0-9.])[1-9]\d{3,}(?![A-Z0-9])/.test(t) ? '?' : []);
  }
  if (PART.test(t)) return !TAG.test(h) && /footprint|package/i.test(h) || SIZES.test(t) && /footprint|package|pattern|device|libref|library|symbol|case|size/i.test(h) ? out : out.concat(t);
  if (TAG.test(h)) { const l = all(/(?<![A-Z0-9-])C[1-9]\d{2,}(?![A-Z0-9-])/g); return out.concat(l.length || !NUM.test(h) || !/(?<![A-Z0-9.])[1-9]\d{2,}(?![A-Z0-9])/.test(t) ? l : '?'); }
  return ANY(h) || MPN.test(h) ? out.concat(all(/(?<![A-Z0-9-])C[1-9]\d{3,}(?![A-Z0-9-])/g), /(?<![A-Z0-9])C\s+[1-9]\d{3,}(?![A-Z0-9])/.test(t) ? '?' : []) : out;
}
export function bomParts(text) {
  const rows = []; let row = [''], q = false;   // the package's own copy: plain commas and quotes
  for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c !== '"') row[row.length - 1] += c; else if (text[i + 1] === '"') { row[row.length - 1] += c; i++; } else q = false; }
    else if (c === '"') q = true; else if (c === ',') row.push(''); else if (c === '\n') { rows.push(row); row = ['']; } else if (c !== '\r') row[row.length - 1] += c; }
  if (row.length > 1 || row[0]) rows.push(row);
  const head = (rows.shift() || []).map(plain), out = new Map(), named = head.some(t => /designator/i.test(t)), first = head.findIndex(t => /^ref/i.test(t)), isAt = i => named ? /designator/i.test(head[i]) : i === first;
  if (!named && first < 0) return out;
  const seats = head.map((h, i) => SEAT.test(words(h)) && rows.some(r => (r[i] || '').trim()));   // a "Fitted" column that is used: blank says no
  for (const r of rows) {
    const names = [...new Set(r.flatMap((c, i) => isAt(i) ? c.split(/[,;\s]+/).filter(Boolean) : []))], cells = r.map((c, i) => [head[i] || '', c]).filter(([, c], i) => !isAt(i) && c.trim());
    const ours = cells.filter(([h]) => OURS(h)).flatMap(([h, c]) => cellParts(h, c));
    // Once the factory's own column gives a number, a maker's part or a footprint that happens to look like one (C1815, C1206) says nothing, nor does another part named in a note.
    const more = cells.filter(([h, c]) => !OURS(h) && (!ours.length || /link|url/i.test(h) || ANY(h) && !MPN.test(h) && !TAG.test(h))).flatMap(([h, c]) => cellParts(h, c)).filter((n, _, l) => n !== '?' || !ours.length && !l.some(m => m !== '?'));
    const no = [...new Set([...ours, ...more])];
    if (!no.length && cells.some(([, c]) => /^(lcsc|jlc(pcb)?)\b/i.test(c.trim())) && cells.some(([h, c]) => !/^(id|no|#|item.*)$/i.test(h) && (ANY(h) || NUM.test(h) || /stock|catalog/i.test(h)) && /^[1-9]\d{2,}$/.test(c.trim()))) no.push('?');   // "Supplier: LCSC" beside "25744"
    if (!names.length && (no.length || cells.some(([h]) => /comment|value|^part/i.test(h)) && cells.some(([h]) => /footprint|package/i.test(h)))) out.set('', '?');   // a part with no place on the board: nothing can stand for it, so the run stops
    for (const d of names) out.set(d, out.has(d) || no.length > 1 || cells.some(c => offCell(...c)) || seats.some((s, i) => s && !(r[i] || '').trim()) ? '?' : no[0] || '');
  }
  return out;
}
// The factory numbers in one Matched Part Detail; a package name written like one counts only when it is the number wanted.
const numbers = (match, want) => [...new Set(match.join(' ').match(/\bC[1-9]\d{2,}\b/g) || match.filter(t => PART.test(t)))].filter(t => t === want || !SIZES.test(t));
// The factory's table of parts held against the BOM. rows: {names, ticks, match}, match being the lines of its Matched Part Detail. The parts it leaves out when those are exactly `dnp`; null when any part is missing, unknown, there twice, swapped, or placed though the card says not to.
export function leftOut(rows, bom, dnp) {
  const placed = new Set(), not = new Set(), may = new Set(dnp.flatMap(r => r.split(','))); if (!bom.size) return null;
  for (const r of rows) {
    const names = r.names.split(/[,;\s]+/).filter(Boolean), on = r.ticks[0]; if (!names.length && !r.ticks.length) continue;
    if (!names.length || r.ticks.length > 1 || names.some(d => !bom.has(d))) return null;
    for (const d of names) {
      if (placed.has(d) || not.has(d)) return null; (on ? placed : not).add(d); if (!on) continue;
      if (!r.match.length || /no part/i.test(r.match.join(' '))) return null;
      const want = bom.get(d); if (want && J(numbers(r.match, want)) !== J([want])) return null;
    }
  }
  const out = [...bom.keys()].filter(d => !placed.has(d)); return out.some(d => !may.has(d)) || [...may].some(d => placed.has(d)) ? null : out;
}
// The placed parts that leftOut had no number to compare with, a row of the factory's table each. null when a name isn't written like a designator or the list is
// longer than cartrun.py takes: then the owner couldn't be told, so the run stops while nothing is in the cart.
const NAME = /^[A-Za-z0-9_$+.\/-]{1,24}$/;   // "U$1" is Eagle's own
export function uncompared(rows, bom) {
  const out = rows.filter(r => r.ticks[0]).flatMap(r => {
    const names = r.names.split(/[,;\s]+/).filter(d => d && bom.get(d) === ''), no = numbers(r.match, ''); return names.length ? [{names, match: no.length === 1 && /^C[1-9]\d{0,11}$/.test(no[0]) ? no[0] : null}] : [];
  });
  return out.some(u => u.names.some(d => !NAME.test(d))) || J(out).length > 40000 ? null : out;
}

// job as above; ask() is awaited just before the save and must say true. slow: how long a page may take, settle: the rest after each press.
// rules, at and chromeArgs go to the guard as they are.
export async function fill(job, {profile, rules, ask, slow = 60e3, settle = 1200, lifeMs, at, chromeArgs}) {
  let b, step = 'start', saving = false; const out = {layers: null, size: null, baking: false}, log = [];
  const note = t => { log.push(`${new Date().toISOString()} ${t}`); };
  const keep = async n => { fs.writeFileSync(`${job.dir}/${n}.txt`, await b.ev('document.body.innerText') || '', {mode: 0o600}); await b.shot(`${job.dir}/${n}.png`); };
  const ev = js => b.ev(`(()=>{${LIB} return (${js})})()`);
  const until = async (js, code, ms = slow) => { for (const end = Date.now() + ms; ;) { const v = await ev(js); if (v) return v; if (Date.now() > end) throw new Stop(code, step); await b.wait(150); } };
  // What `js` gives, once it has been the same for a moment and `good` of it isn't null: tables and prices come in after their headings.
  const still = async (js, good, code) => {
    let was, since = 0;
    for (const end = Date.now() + slow / 6; ;) {
      const v = await ev(js), now = J(v), g = good(v); if (now !== was) { was = now; since = Date.now(); }
      if (g !== null && Date.now() - since >= slow / 30) return g;
      if (Date.now() > end) throw new Stop(code, step);
      await b.wait(100);
    }
  };
  const clear = async () => { if (await ev('dialogs().length')) throw new Stop('dialog', step); };
  const mouse = (type, x, y) => b.cdp('Input.dispatchMouseEvent', {type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1});
  // A real click in the middle of the one element `js` gives, once that element is what lies there and still does with the mouse on it. It scrolls only when it
  // must, and then looks again: an open list hangs on its box and jumps to the box's other side after a scroll, so that another choice lies under the mouse.
  const press = async (js, code = 'step', ms = slow / 3) => {
    const spot = middle(js);
    for (const end = Date.now() + ms; ;) {
      const p = await until(spot, code, Math.max(0, end - Date.now())); await mouse('mouseMoved', ...p); await b.wait(120);
      const q = await ev(spot); if (q && Math.abs(q[0] - p[0]) < 1 && Math.abs(q[1] - p[1]) < 1) { await mouse('mousePressed', ...q); await mouse('mouseReleased', ...q); break; }
      if (Date.now() > end) throw new Stop(code, step);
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
    for (const end = Date.now() + slow / 6; await pageCountry(b) !== want.code;) { if (Date.now() > end) throw new Stop('country', step); await b.wait(200); }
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
      for (const end = Date.now() + slow / 4; !(took = await ev(`/Uploading your files|Detected \\d+ layer board/.test(document.body.innerText)`)) && Date.now() < end;) await b.wait(150);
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
      for (const end = Date.now() + slow / 8; !await ev(`${R}.length`) && Date.now() < end;) await b.wait(150);   // the options come in late and open by themselves; a press then would close them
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
    const rows = `(()=>{const at=[...new Set(all('th').filter(h=>T(h)==='Matched Part Detail').map(h=>h.cellIndex))]; const who=[...new Set(all('th').filter(h=>/^((Top|Bottom) )?Designator$/.test(T(h))).map(h=>h.cellIndex))]; return all('tbody tr').filter(r=>r.children.length>1||all('.el-checkbox__input',r).length).map(r=>({names:who.map(i=>r.children[i]?T(r.children[i]):'').join(','),ticks:all('.el-checkbox__input',r).map(i=>i.classList.contains('is-checked')),match:at.length===1&&r.children[at[0]]?lines(r.children[at[0]]):[]}))})()`;
    const bom = bomParts(fs.readFileSync(`${job.dir}/bom.csv`, 'utf8')), {left, unchecked} = await still(rows, v => { const left = leftOut(v || [], bom, o.dnp || []), unchecked = left && uncompared(v, bom); return unchecked && {left, unchecked}; }, 'parts');
    note(`not compared with the BOM: ${unchecked.map(u => `${u.names} ${u.match}`).join('; ') || 'none'}`);
    await button('parts', 'NEXT'); step = 'to placements';
    if (await until(`(${PAGES.placements}&&!dialogs().length)?'there':dialogs().length?'asks':''`, 'step', slow * 2) === 'asks') {
      if (!left.length || !await ev(`dialogs().length===1&&T(dialogs()[0]).includes('unselected parts')`)) throw new Stop(left.length ? 'dialog' : 'parts', step);
      await button('parts', 'Do not place', 'unselected parts');
    }
    await arrive('placements'); await keep('placements'); step = 'placements: rows'; await still(rows, v => !v || v.some(r => r.ticks.includes(false)) ? null : v, 'parts'); await button('placements', 'NEXT');

    await arrive('quote'); step = 'quote: ship to'; if (await pageCountry(b) !== to.code) throw new Stop('country', step);
    step = 'quote: product description'; await clear(); const desc = `all('.el-cascader input.el-input__inner')`, words = t => t.replace(/\s+/g, ' ').trim();
    await press(desc, 'option'); for (const d of o.desc) await press(`all('.el-cascader-node').filter(e=>T(e)===${J(words(d))})`, 'option');
    const says = words(await ev(`${desc}[0]?.value`) || ''), last = words(o.desc.at(-1)); if (says !== last && says !== o.desc.map(words).join(' / ')) throw new Stop('option', step);   // a name can hold a "/" itself
    step = 'quote: price'; const quoted = await still(`(/(?:^|\\n)\\s*Total Price:?\\s*(\\S+)/.exec(document.body.innerText)||[])[1]`, v => MONEY.exec(v || '')?.[1] || null, 'total');   // the cart must come to the same
    if (job.program) { step = 'quote: program'; await until(`leaf('Function test:').length===1&&/Quote after review/.test(document.body.innerText)`, 'option', slow / 6); out.later = ['Function test']; }   // it came along, and its price is not in the total
    await keep('quote'); step = 'the card'; if (await ask() !== true) throw new Stop('moved', step);
    b.release();   // until here the page couldn't put anything in the cart by itself

    const url = await b.ev('location.href'), save = async () => { saving = true; await button('quote', 'SAVE TO CART'); };
    await save();
    for (const end = Date.now() + slow; ;) {   // the save is done when the page moves on. Parts that must be baked first are asked about once; the fee isn't in the cart's total
      step = 'saving'; if (await b.ev('location.href') !== url) break;
      if (await ev('dialogs().length')) {
        if (out.baking || !await ev(`dialogs().length===1&&T(dialogs()[0]).includes('Baking Required')`)) throw new Stop('dialog', step);
        out.baking = true; await keep('baking'); const sent = posts; await button('quote', 'Confirm', 'Baking Required'); await until('!dialogs().length', 'dialog', slow / 6);
        // Its Confirm may save by itself, and the page moves on only then: a second press would put the order in twice. So only when Confirm sent nothing.
        for (const till = Date.now() + slow / 6; await b.ev('location.href') === url && Date.now() < till;) await b.wait(200);
        if (posts === sent && await b.ev('location.href') === url && await ev(PAGES.quote)) await save();
      }
      if (Date.now() > end) throw new Stop('cart', step);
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
