// session.mjs - sign in by importing a cookie header the person copied from their own signed-in browser
// (DevTools > Network > any jlcpcb.com request > Cookie header) into ~/.config/hive/secrets/jlcpcb-cookies (mode 600; ~/.config/h2/ on an older hive).
// Use when login.mjs hits a reCAPTCHA. Prints only whether the session is signed in.
import fs from 'node:fs'; import os from 'node:os';
import {launch} from './cdp.mjs'; import {CONF} from './paths.mjs';
const f = `${CONF}/secrets/jlcpcb-cookies`;
const raw = fs.readFileSync(f, 'utf8').trim();
const b = await launch();
for (const kv of raw.split(/;\s*/)) { const i = kv.indexOf('='); if (i < 1) continue;
  for (const domain of ['.jlcpcb.com']) await b.cdp('Network.setCookie', {name: kv.slice(0, i), value: kv.slice(i + 1), domain, path: '/', secure: true}); }
await b.goto('https://cart.jlcpcb.com/quote', 8000);
console.log('url:', await b.ev('location.href'));
console.log('signed-in marker:', await b.ev(`!!document.body.innerText.match(/My Account|Order History/) && !/Sign In/.test(document.querySelector('header')?.innerText||'')`));
await b.close(); process.exit(0);
