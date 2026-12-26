// node orders.mjs [OUTDIR]: read-only look at the JLC order history and the cart.
// Expands each order's item list ("Show All"), then writes orders.txt/.png and cart.txt/.png
// to OUTDIR (default .) and prints the order rows. Clicks nothing else: never Pay, Cancel or Checkout.
// The pages show the account holder's details: check a screenshot before posting it.
import fs from 'node:fs'; import path from 'node:path';
import {signedIn, sleep, realClick} from './lib.mjs'; import {signedInUrl} from './signed.mjs';
const out = process.argv[2] || '.';
fs.mkdirSync(out, {recursive: true});
// A `before` folder is the list from ahead of a paid run. Read again after the order was made, it would hold that order, and `after` would show no new one.
if (path.basename(path.resolve(out)) === 'before' && fs.existsSync(`${out}/orders.txt`)) {
  console.error(`${out}/orders.txt is already the list from before the order, so it stays as it is. To look now, name another folder (after). For a new buy, use a new OUT. Delete that file only if \`checkout.mjs pay\` has not been run since, whether or not it paid.`); process.exit(3); }
// An earlier run's files go first: if this run stops, an old order list must not read as "no new order", nor an old cart as today's.
for (const f of ['orders.txt', 'orders.png', 'cart.txt', 'cart.png']) fs.rmSync(`${out}/${f}`, {force: true});
const b = await signedIn();
// Stops when JLC sent us to another page (its sign-in page), so that page is never saved as the orders or the cart.
const must = async (host, path) => { if (signedInUrl(await b.ev('location.href'), host, path)) return;
  console.error(process.env.JLC_PROFILE ? 'signed out: sign the JLC_PROFILE profile in from the dashboard' : 'signed out: fresh cookies needed (see session.mjs)'); await b.close(); process.exit(2); };
await b.goto('https://jlcpcb.com/user-center/orders/', 12000); await sleep(6000); await must('jlcpcb.com', '/user-center/orders');
// "Show All" needs a real mouse click, and opening one order can close another: open them one at a time
// and keep each order's own block of text.
const rows = () => b.ev(`(() => { const t = document.body.innerText; const i = t.indexOf('Operation'); return t.slice(i < 0 ? 0 : i + 10).replace(/\\n\\s*\\n/g, '\\n'); })()`);
const link = `[...document.querySelectorAll('a')].filter(e => e.textContent.trim() === 'Show All')`;
const idOf = `(e => { let p = e, m = null; while (p && !(m = p.innerText.match(/W20\\d{14,}/))) p = p.parentElement; return m && m[0]; })`;
const ids = JSON.parse(await b.ev(`JSON.stringify(${link}.map(${idOf}).filter(Boolean))`));
let text = await rows();
for (const id of ids) {
  if (!await realClick(b, `${link}.find(e => ${idOf}(e) === ${JSON.stringify(id)})`)) continue;
  await sleep(4000);
  const t = await rows(), i = t.indexOf(id), j = t.indexOf(`All (${id})`, i);
  text += `\n--- ${id}, items ---\n` + t.slice(i, j < 0 ? undefined : j);
}
fs.writeFileSync(`${out}/orders.txt`, text); await b.shot(`${out}/orders.png`);
console.log(text);
await b.goto('https://cart.jlcpcb.com/shopcart/cart/', 12000); await sleep(6000); await must('cart.jlcpcb.com', '/shopcart/cart');
fs.writeFileSync(`${out}/cart.txt`, await b.ev('document.body.innerText')); await b.shot(`${out}/cart.png`);
await b.close(); process.exit(0);
