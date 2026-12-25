// The pasted cookies go into the default profile only, never into one named by JLC_PROFILE (another account's).
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jlc-cookies-'));
process.env.HOME = home; delete process.env.JLC_PROFILE;
try {
  const {CONF} = await import('../paths.mjs'); assert(CONF.startsWith(home), CONF); // never the real secrets
  fs.mkdirSync(`${CONF}/secrets`, {recursive: true}); fs.writeFileSync(`${CONF}/secrets/jlcpcb-cookies`, 'a=1; b=2');
  const {importCookies, isSignedIn} = await import('../lib.mjs');
  const set = []; const b = {cdp: async (m, p) => { set.push(p.name); }};
  assert.equal(await importCookies(b), true); assert.deepEqual(set, ['a', 'b']);
  set.length = 0; process.env.JLC_PROFILE = `${home}/other`;
  assert.equal(await importCookies(b), false); assert.deepEqual(set, []);
  const at = href => ({goto: async () => {}, ev: async () => href});
  assert(await isSignedIn(at('https://cart.jlcpcb.com/shopcart/cart?up_spm=Jlcpcb.Loginpage.1003')));
  assert(!await isSignedIn(at('https://passport.jlcpcb.com/#/login'))); assert(!await isSignedIn(at('https://cart.jlcpcb.com/#/login')));
  console.log('ok');
} finally { fs.rmSync(home, {recursive: true, force: true}); }
