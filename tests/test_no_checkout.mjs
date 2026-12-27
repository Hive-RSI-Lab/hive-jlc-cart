// This module can fill a cart and can't pay. The tools that paid, wrote the sign-in out to a file, or took pasted cookies are not in it, and nothing brings them back.
import assert from 'node:assert'; import fs from 'node:fs'; import path from 'node:path'; import {fileURLToPath} from 'node:url';
const mod = path.dirname(path.dirname(fileURLToPath(import.meta.url))), files = fs.readdirSync(mod, {recursive: true}).map(String).filter(f => !/^(\.git|node_modules)(\/|$)/.test(f));
for (const f of files) assert(!/^(checkout.*|session.*\.mjs|pay_steps\.py|finish-steps.*)$/.test(path.basename(f)), `${f} is not part of this module`);
const code = files.filter(f => /\.(mjs|js|py)$/.test(f) && !f.startsWith('tests/')); assert(code.includes('cart_fill.mjs') && code.length > 15);
for (const f of code) { const t = fs.readFileSync(`${mod}/${f}`, 'utf8');
  if (f === 'shipto.mjs') assert.equal(t.match(/Cookies/g).length, 1);      // it reads one cookie, the site's own country choice
  for (const bad of [/Network\.setCookies?\b/, /Storage\.(get|set)Cookies/, ...(f === 'shipto.mjs' ? [] : [/Network\.get(All)?Cookies/]), /jlcpcb-cookies/, /buy['"`, ]+record/, /Secure Checkout/]) assert(!bad.test(t), `${f} has ${bad}`); }
console.log('ok');
