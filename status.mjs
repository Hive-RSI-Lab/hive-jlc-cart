// Is the JLC profile signed in? Read-only: opens two pages, clicks nothing.
// Prints one JSON line with yes/no and the paths it landed on (no page text, no cookies, no account details): exit 0 signed, 3 signed out,
// 4 can't tell (a page didn't load, twice; `signed` is null then, so a bad connection is never logged as a sign-out).
// Two pages, because the cart alone could show to a signed-out visitor: the order history must stay on jlcpcb.com too.
// Usage: node status.mjs [--log FILE] [--account NAME]  (--log appends {"t", "signed"} so the session's lifetime can be measured;
// --account adds "account": NAME to that line, for a second account's profile picked with JLC_PROFILE)
import fs from 'node:fs';
import {launch, sleep} from './cdp.mjs';
import {jlcState} from './signed.mjs';

const where = u => { try { const x = new URL(u); return x.host + x.pathname; } catch { return ''; } };
const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const b = await launch();
let cart = '', orders = '', state = 'unknown';
try {
  for (let go = 0; go < 2 && state === 'unknown'; go++) {
    if (go) await sleep(15000);
    await b.goto('https://cart.jlcpcb.com/shopcart/cart', 12000); await sleep(4000);
    cart = await b.ev('location.href') || '';
    await b.goto('https://jlcpcb.com/user-center/orders/', 12000); await sleep(4000);
    orders = await b.ev('location.href') || '';
    state = jlcState(cart, orders);
  }
} finally { await b.close(); }
const signed = {in: true, out: false}[state] ?? null, account = arg('--account');
console.log(JSON.stringify({signed, cart: where(cart), orders: where(orders)}));
if (arg('--log')) fs.appendFileSync(arg('--log'), JSON.stringify({t: Math.floor(Date.now() / 1000), signed, ...(account && {account})}) + '\n', {mode: 0o600});
process.exit(signed ? 0 : signed === false ? 3 : 4);
