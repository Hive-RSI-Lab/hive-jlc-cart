// shipto.mjs - the quote's ship-to country, from the intake's ship-to line (goal-to-board G5d).
// Only the country goes into the quote; the street address stays in the JLCPCB account, and a ship-to that holds digits
// (a street or postal code) is refused. A missing ship-to is never guessed, not from the account, the IP or a default:
// the run stops and the agent asks the person.
//   node shipto.mjs "Germany (Bavaria)"        -> "DE Germany" (exit 0), or "ASK ..." (exit 2)
//   import {resolveShipTo, setCountry} from './shipto.mjs'
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// JLC's own list (code and the name its ship-to dialog shows), saved from the quote page; refresh it when JLC adds a country.
export const COUNTRIES = JSON.parse(fs.readFileSync(path.join(HERE, 'jlc-countries.json'), 'utf8')).countries;
const ALIASES = {usa: 'US', us: 'US', 'united states': 'US', america: 'US', 'united states of america': 'US',
  uk: 'GB', 'great britain': 'GB', britain: 'GB', england: 'GB', scotland: 'GB', wales: 'GB', 'northern ireland': 'GB',
  holland: 'NL', netherlands: 'NL', czechia: 'CZ', 'south korea': 'KR', korea: 'KR', uae: 'AE', hongkong: 'HK', macao: 'MO'};
export const ASK = 'no ship-to: ask the person which country (and province or state) the boards ship to, and record it as intake.ship-to; ' +
  "never guess it, and don't use the account's address or a default";

export class ShipToError extends Error { constructor(msg) { super(msg); this.ask = true; } }
const norm = s => s.toLowerCase().replace(/\./g, '').replace(/[^a-z]+/g, ' ').replace(/^the | the$/g, '').trim();

const INDEX = (() => {   // normalized name -> code; a short name ("Hong Kong", "Korea") only when one country has it
  const m = new Map(), short = new Map();
  for (const {code, name} of COUNTRIES) {
    m.set(norm(name), code); m.set(norm(name.replace(/,\s*the$/i, '')), code);
    const s = norm(name.split(/[,(]/)[0]); short.set(s, short.has(s) && short.get(s) !== code ? null : code);
  }
  for (const [s, code] of short) if (code && !m.has(s)) m.set(s, code);
  for (const [a, code] of Object.entries(ALIASES)) if (!m.has(a)) m.set(a, code);
  return m;
})();
const byCode = code => COUNTRIES.find(c => c.code === code);

// The ship-to value in a line: "intake.ship-to: Germany (Bavaria)", "...; ship-to: France; ..." or the bare value.
export function shipToValue(text) {
  if (text == null) return '';
  const t = String(text);
  const vals = [...t.matchAll(/ship-to\s*:\s*([^;\n]*)/gi)].map(x => x[1].trim());
  return (vals.length ? vals : [t.trim()]).join(' ; ');
}

// {code, name} for a ship-to text, or a ShipToError whose message says what to ask.
export function resolveShipTo(text) {
  const v = shipToValue(text);
  if (!v || /^(none|unknown|n\/?a|tbd|ask|\?+|-)$/i.test(v.replace(/[\s.]+$/, ''))) throw new ShipToError(ASK);
  if (/\d/.test(v)) throw new ShipToError(`ship-to "${v}" holds digits (a street or postal code?): only the country and region go into the quote, ` +
    'the address stays in the JLCPCB account; ask the person for the country');
  const hits = new Set();
  for (const part of v.split(';')) {
    const whole = INDEX.get(norm(part));
    if (whole) { hits.add(whole); continue; }
    const segs = part.split(/[,()/]/).map(norm).filter(Boolean);
    const codes = new Set(segs.map(s => INDEX.get(s)).filter(Boolean));
    if (codes.size === 0 && /^[A-Z]{2}$/.test(part.trim()) && byCode(part.trim())) codes.add(part.trim());
    if (codes.size !== 1) throw new ShipToError(codes.size ? `ship-to "${part.trim()}" names more than one country (${[...codes].join(', ')}): ask the person which one`
      : `ship-to "${part.trim()}" names no country JLCPCB ships to: ask the person for the country`);
    hits.add([...codes][0]);
  }
  if (hits.size !== 1) throw new ShipToError(`ship-to "${v}" names more than one country (${[...hits].join(', ')}): ask the person which one`);
  return byCode([...hits][0]);
}

// The country the quote page holds now (JLC keeps it in the iconCountryFlag cookie; it starts at US for a new visitor).
export async function pageCountry(b) {
  const {cookies} = await b.cdp('Network.getCookies', {urls: ['https://cart.jlcpcb.com']});
  return (cookies.find(c => c.name === 'iconCountryFlag') || {}).value || '';
}

// Set the quote page's ship-to country through its own dialog (Ship to -> the country row -> the country), check the page took it,
// and close the dialog. Throws if the page ends on any other country. Returns the code.
export async function setCountry(b, {code, name}, {sleep = ms => new Promise(r => setTimeout(r, ms)), log = console.log} = {}) {
  const {realClick} = await import('./lib.mjs');
  const before = await pageCountry(b);
  if (before === code) { log('ship-to', code, name, '(already set)'); return code; }
  // the country row heads the dialog's collapse and shows the current country; a click while the quote re-renders (just after an upload) can miss, so retry
  const head = `[...document.querySelectorAll('.el-dialog .el-collapse-item__header')].filter(e=>e.offsetParent)[0]`;
  let found = false;
  for (let t = 0; t < 3 && !found; t++) {
    if (!await realClick(b, `document.querySelector('.quote-shipping-select-wrap')`)) throw new Error('no Ship to box on the quote page');
    for (let i = 0; i < 10 && !(found = await b.ev(`!!(${head})`)); i++) await sleep(500);
  }
  if (!found || !await realClick(b, head)) throw new Error('no country row in the Ship to dialog (current: ' + (before || '?') + ')');
  await sleep(1500);
  const item = `[...document.querySelectorAll('.el-dialog *')].filter(e=>e.offsetParent&&(e.innerText||'').trim()===${JSON.stringify(name)}).pop()`;
  if (!await realClick(b, item)) throw new Error(`"${name}" is not in the Ship to dialog`);
  let now = '';
  for (let i = 0; i < 16 && (now = await pageCountry(b)) !== code; i++) await sleep(500);
  await sleep(1500);
  await b.ev(`(()=>{const d=[...document.querySelectorAll('.el-dialog')].filter(d=>d.offsetParent).pop(); const x=d&&d.parentElement.querySelector('.el-dialog__headerbtn'); if(x) x.click()})()`);
  await sleep(1000);
  if (now !== code) throw new Error(`the quote page holds ship-to ${now || '?'}, not ${code} (${name})`);
  log('ship-to', code, name);
  return code;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { const c = resolveShipTo(process.argv.slice(2).join(' ')); console.log(c.code, c.name); }
  catch (e) { if (!e.ask) throw e; console.log('ASK', e.message); process.exit(2); }
}
