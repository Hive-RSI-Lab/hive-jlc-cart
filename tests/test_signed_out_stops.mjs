// orders, cartrm, order and freight stop on JLC's sign-in page even when its address names the page they asked for, and go on from the real page.
// They run from a throwaway folder on a stand-in lib.mjs: no Chrome, no JLC.
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import {spawnSync} from 'node:child_process'; import {fileURLToPath} from 'node:url';
const mod = path.dirname(path.dirname(fileURLToPath(import.meta.url))), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jlc-out-'));
try {
  for (const f of ['orders.mjs', 'cartrm.mjs', 'order.mjs', 'freight.mjs', 'signed.mjs', 'shipto.mjs', 'jlc-countries.json']) fs.copyFileSync(`${mod}/${f}`, `${dir}/${f}`);
  fs.writeFileSync(`${dir}/lib.mjs`, `export const sleep = async () => {}, realClick = async () => {}, upload = async () => {}, record = () => null;
const on = () => { console.log('WENT ON'); process.exit(9); };
export const signedIn = async () => ({goto: async () => {}, shot: async () => {}, close: async () => {}, cdp: on, ev: async q => q === 'location.href' ? process.env.AT : on()});\n`);
  fs.writeFileSync(`${dir}/c.json`, JSON.stringify({dir, shipTo: 'Canada'}));
  for (const [tool, args, page, stop] of [['orders.mjs', [`${dir}/out`], 'https://jlcpcb.com/user-center/orders/', 2], ['cartrm.mjs', [], 'https://cart.jlcpcb.com/shopcart/cart', 1], ['order.mjs', [`${dir}/c.json`], 'https://cart.jlcpcb.com/quote', 1],
    ['freight.mjs', ['--ship-to', 'Canada', '--gerber', 'x.zip', '100'], 'https://cart.jlcpcb.com/quote', 1]]) {
    const run = at => spawnSync(process.execPath, [`${dir}/${tool}`, ...args], {env: {HOME: dir, PATH: process.env.PATH, AT: at}, encoding: 'utf8', timeout: 20000});
    for (const at of [`https://passport.jlcpcb.com/#/login?redirectTo=${page}`, `https://passport.jlcpcb.com/login?redirectTo=${page}`]) {
      const r = run(at); assert.equal(r.status, stop, `${tool} at ${at}: ${r.stdout}${r.stderr}`); assert(!/WENT ON/.test(r.stdout)); }
    for (const at of [page, `${page}?up_spm=Jlcpcb.Loginpage.1003`]) { const r = run(at); assert.equal(r.status, 9, `${tool} at ${at}: ${r.stdout}${r.stderr}`); }
  }
  // orders.mjs opens a second page, the cart: signed in on the orders and signed out on the cart must save no cart, not even keep an old one.
  fs.writeFileSync(`${dir}/lib.mjs`, `export const sleep = async () => {}, realClick = async () => {}; let page = '';
export const signedIn = async () => ({goto: async u => { page = /shopcart/.test(u) ? process.env.CART : u; }, shot: async () => {}, close: async () => {}, ev: async q => q === 'location.href' ? page : /^JSON/.test(q) ? '[]' : 'TEXT OF ' + page});\n`);
  const cart = 'https://cart.jlcpcb.com/shopcart/cart/', out = `${dir}/two`, saved = `${out}/cart.txt`; fs.mkdirSync(out);
  for (const [at, status] of [[`https://passport.jlcpcb.com/#/login?redirectTo=${cart}`, 2], [cart, 0]]) {
    fs.writeFileSync(saved, 'OLD CART');
    const r = spawnSync(process.execPath, [`${dir}/orders.mjs`, out], {env: {HOME: dir, PATH: process.env.PATH, CART: at}, encoding: 'utf8', timeout: 20000});
    assert.equal(r.status, status, `orders.mjs, cart at ${at}: ${r.stdout}${r.stderr}`);
    assert.equal(fs.existsSync(saved) ? fs.readFileSync(saved, 'utf8') : null, status ? null : `TEXT OF ${cart}`); }
  console.log('ok');
} finally { fs.rmSync(dir, {recursive: true, force: true}); }
