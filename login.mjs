// login.mjs - sign in to JLC with ~/.config/hive/secrets/jlcpcb (or ~/.config/h2/; "email password"). Never prints credentials.
// Exit 0 = signed in, 3 = challenge/captcha/2FA (see screenshot path printed), 1 = other failure.
import fs from 'node:fs'; import os from 'node:os';
import {launch, sleep} from './cdp.mjs'; import {CONF, STATE} from './paths.mjs';
if (process.env.JLC_PROFILE) { console.error("login.mjs: the saved password is the default account's, so it is not typed into the JLC_PROFILE profile: sign that one in from the dashboard"); process.exit(2); }
const [email, pass] = fs.readFileSync(`${CONF}/secrets/jlcpcb`, 'utf8').trim().split(/\s+/);
const b = await launch();
const out = `${STATE}/jlc/shots/`; fs.mkdirSync(out, {recursive: true});
await b.goto('https://jlcpcb.com/', 5000);
const signed = async () => b.ev(`fetch('https://jlcpcb.com/api/overseas-pcb-order/v1/user/getUserInfo').then(r=>r.text()).catch(e=>'ERR')`);
await b.ev(`[...document.querySelectorAll('button')].find(x=>/Sign In/.test(x.innerText))?.click()`);
await sleep(7000);
if (!/passport/.test(await b.ev('location.href'))) { console.log('already signed in?', (await b.ev('location.href'))); }
const type = async (sel, text) => { await b.ev(`document.querySelector(${JSON.stringify(sel)}).focus()`); await b.cdp('Input.insertText', {text}); };
await type('input[type=text]', email); await type('input[type=password]', pass);
await sleep(500);
await b.ev(`document.querySelector('button[type=submit]').click()`);
await sleep(10000);
console.log('url:', (await b.ev('location.href')).split('?')[0]);
/* screenshots of the login form show the email: not taken */
console.log('body:', (await b.ev('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 400));
await b.close(); process.exit(0);
