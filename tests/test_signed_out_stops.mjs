// orders, cartrm, order and freight stop on JLC's sign-in page even when its address names the page they asked for, and go on from the real page.
// They run from a throwaway folder on a stand-in lib.mjs: no Chrome, no JLC.
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import {spawnSync} from 'node:child_process'; import {fileURLToPath} from 'node:url';
const mod = path.dirname(path.dirname(fileURLToPath(import.meta.url))), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jlc-out-'));
try {
  for (const f of ['orders.mjs', 'cartrm.mjs', 'order.mjs', 'freight.mjs', 'signed.mjs', 'shipto.mjs', 'form.mjs', 'parts.mjs', 'jlc-countries.json']) fs.copyFileSync(`${mod}/${f}`, `${dir}/${f}`);
  fs.writeFileSync(`${dir}/lib.mjs`, `export const sleep = async () => {}, realClick = async () => {}, upload = async () => {}, record = () => null;
const on = () => { console.log('WENT ON'); process.exit(9); };
export const signedIn = async () => ({goto: async () => {}, shot: async () => {}, close: async () => {}, cdp: on, ev: async q => q === 'location.href' ? process.env.AT : on()});\n`);
  fs.writeFileSync(`${dir}/bom.csv`, 'Designator,LCSC Part #\nR1,C25744\n'); fs.writeFileSync(`${dir}/c.json`, JSON.stringify({dir, shipTo: 'Canada', bom: 'bom.csv', desc: ['Research', 'DIY - HS Code 902300']}));
  for (const [tool, args, page, stop] of [['orders.mjs', [`${dir}/out`], 'https://jlcpcb.com/user-center/orders/', 2], ['cartrm.mjs', [], 'https://cart.jlcpcb.com/shopcart/cart', 1], ['order.mjs', [`${dir}/c.json`], 'https://cart.jlcpcb.com/quote', 1],
    ['freight.mjs', ['--ship-to', 'Canada', '--gerber', 'x.zip', '100'], 'https://cart.jlcpcb.com/quote', 1]]) {
    const run = at => spawnSync(process.execPath, [`${dir}/${tool}`, ...args], {env: {HOME: dir, PATH: process.env.PATH, AT: at}, encoding: 'utf8', timeout: 20000});
    for (const at of [`https://passport.jlcpcb.com/#/login?redirectTo=${page}`, `https://passport.jlcpcb.com/login?redirectTo=${page}`]) {
      const r = run(at); assert.equal(r.status, stop, `${tool} at ${at}: ${r.stdout}${r.stderr}`); assert(!/WENT ON/.test(r.stdout)); }
    for (const at of [page, `${page}?up_spm=Jlcpcb.Loginpage.1003`]) { const r = run(at); assert.equal(r.status, 9, `${tool} at ${at}: ${r.stdout}${r.stderr}`); }
  }
  // orders.mjs opens two pages. Signed out on either, it saves nothing from that page and keeps no file of an earlier run.
  fs.writeFileSync(`${dir}/lib.mjs`, `export const sleep = async () => {}, realClick = async () => {}; let page = '';
export const signedIn = async () => ({goto: async u => { page = /shopcart/.test(u) ? process.env.CART : process.env.ORDERS; }, shot: async () => {}, close: async () => {}, ev: async q => q === 'location.href' ? page : /^JSON/.test(q) ? '[]' : 'TEXT OF ' + page});\n`);
  const cart = 'https://cart.jlcpcb.com/shopcart/cart/', orders = 'https://jlcpcb.com/user-center/orders/', out = `${dir}/two`, all = ['orders.txt', 'orders.png', 'cart.txt', 'cart.png']; fs.mkdirSync(out);
  const signIn = u => `https://passport.jlcpcb.com/#/login?redirectTo=${u}`;
  for (const [o, c, status, left] of [[signIn(orders), cart, 2, []], [orders, signIn(cart), 2, ['orders.txt']], [orders, cart, 0, ['orders.txt', 'cart.txt']]]) {
    for (const f of all) fs.writeFileSync(`${out}/${f}`, 'OLD');
    const r = spawnSync(process.execPath, [`${dir}/orders.mjs`, out], {env: {HOME: dir, PATH: process.env.PATH, ORDERS: o, CART: c}, encoding: 'utf8', timeout: 20000});
    assert.equal(r.status, status, `orders.mjs at ${o}, ${c}: ${r.stdout}${r.stderr}`);
    assert.deepEqual(all.filter(f => fs.existsSync(`${out}/${f}`)), left);   // the stand-in takes no pictures
    for (const f of left) assert.match(fs.readFileSync(`${out}/${f}`, 'utf8'), new RegExp(f === 'cart.txt' ? 'shopcart' : 'user-center')); }
  // A `before` folder that has its list is never read again: nothing in it changes, however the folder is written. Without a list it is read as any other.
  const before = `${dir}/buy/before`, look = (to, cwd) => spawnSync(process.execPath, [`${dir}/orders.mjs`, ...to], {cwd, env: {HOME: dir, PATH: process.env.PATH, ORDERS: orders, CART: cart}, encoding: 'utf8', timeout: 20000});
  fs.mkdirSync(before, {recursive: true}); for (const f of all) fs.writeFileSync(`${before}/${f}`, 'OLD');
  for (const [to, cwd] of [[[before], dir], [[`${before}/`], dir], [['before'], `${dir}/buy`], [[], before]]) {
    const r = look(to, cwd); assert.equal(r.status, 3, r.stdout + r.stderr); assert.match(r.stderr, /already the list from before the order/); assert.match(r.stderr, /only if no order was made since/);
    for (const f of all) assert.equal(fs.readFileSync(`${before}/${f}`, 'utf8'), 'OLD'); }
  fs.rmSync(`${before}/orders.txt`); { const r = look([before], dir); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(fs.readFileSync(`${before}/orders.txt`, 'utf8'), /user-center/); }
  // cartrm.mjs on a cart page that never finishes loading ("All (0)", "Loading...") or shows nothing: it stops, and never reads that as a cart with no such row.
  for (const text of ['All (0)\nLoading...', '']) {
    fs.writeFileSync(`${dir}/lib.mjs`, `export const sleep = async () => {}, realClick = async () => {}, record = () => null;
export const signedIn = async () => ({goto: async () => {}, close: async () => {}, ev: async q => q === 'location.href' ? 'https://cart.jlcpcb.com/shopcart/cart' : q.endsWith('.length') ? 0 : ${JSON.stringify(text)}});\n`);
    const r = spawnSync(process.execPath, [`${dir}/cartrm.mjs`, '--delete', 'x'], {env: {HOME: dir, PATH: process.env.PATH}, encoding: 'utf8', timeout: 20000}); assert.equal(r.status, 1, r.stdout + r.stderr); assert.match(r.stdout, /STOP the cart did not load/); }
  console.log('ok');
} finally { fs.rmSync(dir, {recursive: true, force: true}); }
