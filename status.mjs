// Is the JLC profile signed in? Profile only: never imports the pasted cookies. Read-only: opens two pages, clicks nothing.
// Prints one JSON line with yes/no and the paths it landed on (no page text, no cookies, no account details): exit 0 signed, 3 not.
// Two pages, because the cart alone could show to a signed-out visitor: the order history must stay on jlcpcb.com too.
// Usage: node status.mjs [--log FILE]  (--log appends {"t", "signed"} so the session's lifetime can be measured)
import fs from 'node:fs';
import {launch, sleep} from './cdp.mjs';

const where = u => { try { const x = new URL(u); return x.host + x.pathname; } catch { return ''; } };
const out = /passport|login|signin/i;
const b = await launch();
let cart = '', orders = '';
try {
  await b.goto('https://cart.jlcpcb.com/shopcart/cart', 12000); await sleep(4000);
  cart = await b.ev('location.href') || '';
  await b.goto('https://jlcpcb.com/user-center/orders/', 12000); await sleep(4000);
  orders = await b.ev('location.href') || '';
} finally { await b.close(); }
const signed = /^https:\/\/cart\.jlcpcb\.com\//.test(cart) && !out.test(cart) && /^https:\/\/jlcpcb\.com\/user-center\//.test(orders) && !out.test(orders);
console.log(JSON.stringify({signed, cart: where(cart), orders: where(orders)}));
const i = process.argv.indexOf('--log');
if (i > 0 && process.argv[i + 1]) fs.appendFileSync(process.argv[i + 1], JSON.stringify({t: Math.floor(Date.now() / 1000), signed}) + '\n', {mode: 0o600});
process.exit(signed ? 0 : 3);
