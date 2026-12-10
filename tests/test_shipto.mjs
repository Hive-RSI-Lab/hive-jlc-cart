// goal-to-board G5d: the quote's country comes from the intake's ship-to (only the country), and a missing ship-to is asked for, never guessed.
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolveShipTo, setCountry, ShipToError} from '../shipto.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)); const ROOT = path.dirname(HERE);

// a stub profile: the intake lines a run receives (core/memory.py's form)
const PROFILE = ['intake.budget: CAD 80 all-in', 'intake.ship-to: Canada (Quebec)', 'intake.product.lamp: a desk lamp; ship-to: Germany, Bavaria; qty 5'];
const line = key => PROFILE.find(l => l.startsWith(key + ':'));

test("the stub profile's ship-to gives the quote's country", () => {
  assert.deepEqual(resolveShipTo(line('intake.ship-to')), {code: 'CA', name: 'Canada'});
  assert.deepEqual(resolveShipTo(line('intake.product.lamp')), {code: 'DE', name: 'Germany'});   // a product's own ship-to
  for (const [t, code] of [['USA (California)', 'US'], ['UK', 'GB'], ['The Netherlands', 'NL'], ['Hong Kong', 'HK'], ['Shenzhen, China', 'CN'], ['CA', 'CA']])
    assert.equal(resolveShipTo(t).code, code, t);
});

test('a missing ship-to refuses and says to ask', () => {
  for (const t of [undefined, null, '', '   ', 'unknown', '?', 'intake.ship-to: ', 'intake.ship-to:'])
    assert.throws(() => resolveShipTo(t), e => e instanceof ShipToError && /ask the person/.test(e.message) && /never guess/.test(e.message), String(t));
});

test('an address, an unknown or a doubtful country refuses and says to ask', () => {
  for (const t of ['1 Example St, Springfield, Canada A1A 1A1', 'Quebec', 'Narnia', 'Georgia, USA', 'Canada ; Germany'])
    assert.throws(() => resolveShipTo(t), e => e instanceof ShipToError && /ask the person/.test(e.message), t);
});

// a fake quote page: the Ship to box opens the dialog, the country row opens the list, a country sets the cookie (unless the page ignores it)
function page(start, {ignore = false} = {}) {
  const st = {country: start, clicks: []};
  st.b = {
    cdp: async (m) => m === 'Network.getCookies' ? {cookies: [{name: 'iconCountryFlag', value: st.country}]} : {},
    ev: async (expr) => {
      if (!/getBoundingClientRect/.test(expr)) return /^!!\(.*el-collapse-item__header/.test(expr) ? st.clicks.includes('ship box') : undefined;
      const want = (expr.match(/trim\(\)===("[^"]+")/) || [])[1];
      st.clicks.push(/quote-shipping-select-wrap/.test(expr) ? 'ship box' : /el-collapse-item__header/.test(expr) ? 'country row' : want ? JSON.parse(want) : '?');
      if (want && !ignore) st.country = {Canada: 'CA', Germany: 'DE'}[JSON.parse(want)] || st.country;
      return [10, 10];
    }};
  return st;
}
const quiet = {sleep: async () => {}, log: () => {}};

test("setCountry moves the quote from the page's default to the ship-to and checks it took", async () => {
  const p = page('US');
  assert.equal(await setCountry(p.b, resolveShipTo(line('intake.ship-to')), quiet), 'CA');
  assert.equal(p.country, 'CA'); assert.deepEqual(p.clicks, ['ship box', 'country row', 'Canada']);
  const same = page('CA'); await setCountry(same.b, {code: 'CA', name: 'Canada'}, quiet); assert.deepEqual(same.clicks, []);
  await assert.rejects(setCountry(page('US', {ignore: true}).b, {code: 'DE', name: 'Germany'}, quiet), /holds ship-to US, not DE/);
});

test('order.mjs with no ship-to stops before Chrome, makes no run dir, and says to ask', () => {
  const d = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'shipto-'));
  for (const [cfg, args] of [[{}, []], [{shipTo: ''}, []], [{shipTo: '1 Example St, Springfield'}, []], [{}, ['--ship-to', 'unknown']]]) {
    fs.writeFileSync(`${d}/c.json`, JSON.stringify({dir: d, gerber: 'g.zip', ...cfg}));
    const r = spawnSync(process.execPath, [`${ROOT}/order.mjs`, `${d}/c.json`, '--nosave', ...args],
      {encoding: 'utf8', env: {...process.env, JLC_PROFILE: `${d}/profile`}, timeout: 20000});
    assert.equal(r.status, 2, JSON.stringify(cfg) + r.stdout + r.stderr);
    assert.match(r.stdout, /^ASK .*ask the person/);
    assert.ok(!fs.existsSync(`${d}/run`) && !fs.existsSync(`${d}/profile`), 'no run dir, no browser profile');
  }
  fs.rmSync(d, {recursive: true});
});
