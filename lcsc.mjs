// lcsc.mjs - put a build's shortfall into the LCSC cart and read it back. Never opens checkout, never asks for a quote.
//   node lcsc.mjs add DIR [--remove]    DIR holds shortfall.py's shortfall.json and buy.csv
//   node lcsc.mjs cart                  the current cart, read back
// The upload goes through LCSC's BOM tool (a BOM list, deleted again afterwards) into the current cart if it is empty, else a new
// cart, so lines already in a cart are never touched. --remove takes this run's lines out again (the live check). DIR/cart.json is
// the report. Exit 0: every code is in the cart at the shortfall, or rounded up to LCSC's minimum / multiple; 1: anything else.
import fs from 'node:fs'; import path from 'node:path';
import {launch, sleep} from './cdp.mjs';
import {upload, realClick} from './lib.mjs';
import {compare} from './lcsc-compare.mjs';

const [cmd, dir, ...flags] = process.argv.slice(2);
if (!(cmd === 'cart' || (cmd === 'add' && dir))) { console.error('usage: lcsc.mjs add DIR [--remove] | cart'); process.exit(2); }
const W = 'https://wmsc.lcsc.com';

const b = await launch();
async function api(url, init = {}) {
  for (let tries = 0; ; tries++) {
    const t = await b.ev(`fetch(${JSON.stringify(W + url)}, ${JSON.stringify({credentials: 'include', ...init})}).then(r => r.text()).catch(e => String(e))`);
    let j; try { j = JSON.parse(t); } catch { throw Error(`LCSC ${url.split('?')[0]}: no JSON back (${String(t).slice(0, 80)})`); }
    if (j.code === 200) return j.result;
    // LCSC takes one cart call at a time per account; the page's own calls can be in the way for a few seconds
    if (/still in progress/.test(j.msg || '') && tries < 8) { await sleep(2000); continue; }
    throw Error(`LCSC ${url.split('?')[0]}: ${j.code} ${j.msg || ''} (if signed out: sign in to LCSC in the JLC profile)`);
  }
}
const carts = async () => (await api('/wmsc/authn/customer/cart/list')) || [];
// a line from another supplier (backordered, cartType lc_order) keeps its code and minimum in lcOrderProductDetail
const cartLines = async () => ((await api('/wmsc/cart/product/index?searchType=all&availabilitySortType='))?.cartProductList || []).map(p => {
  const d = p.productDetail || p.lcOrderProductDetail || {};
  return {uuid: p.uuid, code: p.productCode || d.productCode, qty: p.productQuantity, min: d.minBuyNumber, multiple: d.split,
    backordered: p.cartType !== 'in_stock', usd: p.priceVO?.usdTotalPrice}; });
async function until(what, fn, ms = 40000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(1000)) { const got = await fn(); if (got) return got; }
  await b.shot(path.join(dir, 'failed.png')); throw Error(`LCSC: ${what} did not happen (screenshot ${path.join(dir, 'failed.png')})`);
}
const button = text => `[...document.querySelectorAll('button')].find(x => x.offsetParent && x.innerText.trim() === ${JSON.stringify(text)})`;
const dialog = `[...document.querySelectorAll('.v-dialog--active')].find(x => /Entire List/.test(x.innerText))`;

let bom = null, before = null, report = null, failed = false;
try {
  await b.goto(cmd === 'cart' ? 'https://www.lcsc.com/cart' : 'https://www.lcsc.com/bom', 10000);
  if (cmd === 'cart') { console.log(JSON.stringify({carts: (await carts()).map(c => [c.cartName, !!c.isCurrent]), lines: await cartLines()}, null, 1)); }
  else {
    const want = JSON.parse(fs.readFileSync(path.join(dir, 'shortfall.json'), 'utf8')).lines.filter(l => l.buy > 0);
    if (!want.length) { console.log('nothing to buy: stock covers the build'); }
    else {
      const current = (await carts()).find(c => c.isCurrent);
      const had = await cartLines(); const reuse = current && !had.length ? current.cartName : null;
      // optional cookies refused; the terms pop-up is left unanswered (accepting terms is the person's)
      await b.ev(`${button('Reject All')}?.click()`);
      const file = path.resolve(dir, `hive-build-${Date.now()}.csv`); fs.copyFileSync(path.join(dir, 'buy.csv'), file);
      await until('the upload field', () => b.ev(`!!document.querySelector('input[type=file]')`));
      await upload(b, 'input[type=file]', file);
      await until('the column mapping page', () => b.ev(`location.pathname === '/bom/options' && !!(${button('Create BOM')})`));
      await sleep(2000); await b.ev(`${button('Create BOM')}.click()`);
      bom = await until('the BOM list', () => b.ev(`new URL(location.href).pathname.endsWith('/myProject/detail') && new URL(location.href).searchParams.get('id')`), 60000);
      await until('the Add to Cart button', () => b.ev(`!!(${button('Add to Cart')})`)); await sleep(5000);
      await b.ev(`${button('Add to Cart')}.click()`);
      await until('the Add to Cart dialog', () => b.ev(`!!(${dialog})`)); await sleep(1500);
      await realClick(b, `[...${dialog}.querySelectorAll('input[type=text],input:not([type])')].pop().closest('.v-input__slot')`); await sleep(2000);
      const option = reuse ? `[...document.querySelectorAll('.menuable__content__active .v-list-item')].find(x => x.innerText.includes(${JSON.stringify(reuse)}))`
        : `[...document.querySelectorAll('.menuable__content__active .v-list-item')].find(x => /New Cart/.test(x.innerText))`;
      if (!await realClick(b, option)) throw Error(`LCSC: no "${reuse || '<New Cart>'}" in the cart list`);
      await sleep(1500); before = new Set(had.map(l => l.uuid));
      await realClick(b, `[...${dialog}.querySelectorAll('button')].find(x => x.innerText.trim() === 'Add')`);
      const lines = await until('the lines arriving in the cart', async () => {
        const now = (await carts()).find(c => c.isCurrent); if (!now || (!reuse && now.customerCartUuid === current?.customerCartUuid)) return null;
        const got = await cartLines(); return got.length && got; });
      await sleep(5000); const got = await cartLines();
      report = {cart: (await carts()).find(c => c.isCurrent)?.cartName, ...compare(want, got.length < lines.length ? lines : got)};
      failed = !report.ok;
    }
  }
} catch (e) { console.error(e.message); failed = true; }
finally {
  // only what this run made: its BOM list, and with --remove its cart lines
  try {
    if (bom) await api('/ftbom/authn/bom/delete', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify([bom])});
    if (flags.includes('--remove') && before) {
      // lines that were not there before this run's Add click
      const mine = (await cartLines()).filter(l => !before.has(l.uuid)).map(l => l.uuid);
      if (mine.length) await api('/wmsc/cart/delete', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({uuid: mine.join(',')}).toString()});
      const left = (await cartLines()).filter(l => mine.includes(l.uuid));
      if (report) report.removed = !left.length;
      if (left.length) { failed = true; console.error(`still in the cart: ${left.map(l => l.code).join(' ')}`); }
    }
  } catch (e) { console.error(`cleanup: ${e.message}`); failed = true; }
  if (report) {
    fs.writeFileSync(path.join(dir, 'cart.json'), JSON.stringify(report, null, 1));
    for (const r of report.lines) console.log(`${r.code.padStart(10)}  buy ${String(r.buy).padStart(6)}  in cart ${String(r.qty ?? '-').padStart(6)}  ${r.usd == null ? '' : '$' + r.usd}  ${r.verdict}`);
    console.log(`${report.ok ? 'ok' : 'MISMATCH'}: cart ${report.cart}${report.removed ? ', this run\'s lines removed again' : ''}`);
  }
  await b.close();
}
process.exit(failed ? 1 : 0);
