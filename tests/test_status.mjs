// status.mjs logs a sign-out only when JLC showed its sign-in page. A page that didn't load is tried once more, then logged as null.
// Runs from a throwaway folder on a stand-in cdp.mjs: no Chrome, no JLC.
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import {spawnSync} from 'node:child_process'; import {fileURLToPath} from 'node:url';
const mod = path.dirname(path.dirname(fileURLToPath(import.meta.url))), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jlc-status-'));
try {
  for (const f of ['status.mjs', 'signed.mjs']) fs.copyFileSync(`${mod}/${f}`, `${dir}/${f}`);
  fs.writeFileSync(`${dir}/cdp.mjs`, `const pages = JSON.parse(process.env.PAGES); let n = -1;
export const sleep = async () => {};
export const launch = async () => ({goto: async () => { n++; }, ev: async () => pages[n], close: async () => { console.error('opened ' + (n + 1)); }});\n`);
  const C = 'https://cart.jlcpcb.com/shopcart/cart', O = 'https://jlcpcb.com/user-center/orders/', P = 'https://passport.jlcpcb.com/#/login', E = 'chrome-error://chromewebdata/', log = `${dir}/log`;
  const run = (pages, ...more) => { fs.rmSync(log, {force: true});
    const r = spawnSync(process.execPath, [`${dir}/status.mjs`, '--log', log, ...more], {env: {HOME: dir, PATH: process.env.PATH, PAGES: JSON.stringify(pages)}, encoding: 'utf8', timeout: 20000});
    const row = JSON.parse(fs.readFileSync(log, 'utf8')); assert(row.t > 1.7e9); delete row.t;
    assert.equal(JSON.parse(r.stdout).signed, row.signed); return [r.status, row, +r.stderr.match(/opened (\d)/)[1]]; };
  assert.deepEqual(run([C, O]), [0, {signed: true}, 2]);
  assert.deepEqual(run([P, P]), [3, {signed: false}, 2]);
  assert.deepEqual(run([C, P]), [3, {signed: false}, 2]);
  assert.deepEqual(run([E, E, C, O]), [0, {signed: true}, 4]);       // the second try answers
  assert.deepEqual(run([E, E, P, P]), [3, {signed: false}, 4]);
  assert.deepEqual(run([E, E, E, E]), [4, {signed: null}, 4]);       // no connection is not a sign-out
  assert.deepEqual(run([C, O], '--account', 'second'), [0, {signed: true, account: 'second'}, 2]);
  console.log('ok');
} finally { fs.rmSync(dir, {recursive: true, force: true}); }
