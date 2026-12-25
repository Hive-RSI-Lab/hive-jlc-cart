// Are JLC and LCSC signed in, in the shared browser profile? One browser, read-only: opens pages, clicks nothing.
// Prints one JSON line {"jlc": "in"|"out"|"unknown", "lcsc": ...}; no page text, cookies or account details. JLC_PROFILE picks the profile.
import {launch, sleep} from './cdp.mjs';
const out = {jlc: 'unknown', lcsc: 'unknown'};
const b = await launch();
try {
  // JLC: the order history stays on jlcpcb.com only when signed in; the cart alone could show to a visitor (status.mjs).
  const at = async url => { await b.goto(url, 12000); await sleep(4000); try { return new URL(await b.ev('location.href')); } catch { return null; } };
  const bad = /passport|login|signin/i;
  const cart = await at('https://cart.jlcpcb.com/shopcart/cart'), orders = cart && await at('https://jlcpcb.com/user-center/orders/');
  if (cart && orders && /(^|\.)jlcpcb\.com$/.test(orders.hostname)) {
    const signed = cart.hostname === 'cart.jlcpcb.com' && !bad.test(cart.pathname) && orders.pathname.startsWith('/user-center/') && !bad.test(orders.pathname);
    out.jlc = signed ? 'in' : (bad.test(cart.hostname + cart.pathname) || bad.test(orders.pathname) ? 'out' : 'unknown');
  } else if (orders && bad.test(orders.hostname + orders.pathname)) out.jlc = 'out';
  // LCSC: the cart list is behind sign-in (/authn/)
  await b.goto('https://www.lcsc.com/cart', 10000);
  const t = await b.ev(`fetch('https://wmsc.lcsc.com/wmsc/authn/customer/cart/list', {credentials: 'include'}).then(r => r.text()).catch(() => '')`);
  let j = null; try { j = JSON.parse(t); } catch {}
  if (process.argv.includes('--raw')) console.error('lcsc code', j && j.code, j && j.msg, 'at', await b.ev('location.pathname'));
  if (j && j.code === 200) out.lcsc = 'in';
  else if (j && j.code === 302) out.lcsc = 'out';   // what a signed-out profile gets (seen 2026-11-24)
  else if (j && (j.code === 401 || /log ?in|sign ?in|auth|token/i.test(j.msg || ''))) out.lcsc = 'out';
} finally { await b.close(); }
console.log(JSON.stringify(out));
