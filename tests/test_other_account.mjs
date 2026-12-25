// session.mjs and login.mjs use the default account's paste and password: with JLC_PROFILE set they stop before Chrome starts.
// google-chrome here is a stand-in that only leaves a mark, and the home is a throwaway, so nothing real is opened.
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import {spawnSync} from 'node:child_process'; import {fileURLToPath} from 'node:url';
const mod = path.dirname(path.dirname(fileURLToPath(import.meta.url))), home = fs.mkdtempSync(path.join(os.tmpdir(), 'jlc-other-'));
try {
  fs.mkdirSync(`${home}/bin`); fs.writeFileSync(`${home}/bin/google-chrome`, `#!/bin/sh\n: > '${home}/started'\n`, {mode: 0o755});
  const env = {HOME: home, PATH: `${home}/bin:/usr/bin:/bin`, TMPDIR: home};
  for (const d of ['hive', 'h2']) { fs.mkdirSync(`${home}/.config/${d}/secrets`, {recursive: true});
    fs.writeFileSync(`${home}/.config/${d}/secrets/jlcpcb-cookies`, 'a=1'); fs.writeFileSync(`${home}/.config/${d}/secrets/jlcpcb`, 'nobody@example.test made-up-word'); }
  for (const tool of ['session.mjs', 'login.mjs']) {
    const run = more => { fs.rmSync(`${home}/started`, {force: true});
      const r = spawnSync(process.execPath, [`${mod}/${tool}`], {env: {...env, ...more}, encoding: 'utf8', timeout: 5000}); return {...r, started: fs.existsSync(`${home}/started`)}; };
    const r = run({JLC_PROFILE: `${home}/other`});
    assert.equal(r.status, 2, tool + r.stderr); assert.match(r.stderr, /JLC_PROFILE/); assert(!r.started, `${tool} started Chrome`);
    assert(!/made-up-word|nobody@|a=1/.test(r.stdout + r.stderr), tool);
    assert(run({}).started, `${tool} on the default profile still starts Chrome`);
  }
  console.log('ok');
} finally { fs.rmSync(home, {recursive: true, force: true}); }
