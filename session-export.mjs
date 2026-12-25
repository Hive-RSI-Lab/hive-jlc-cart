// session-export.mjs OUT - write the JLC sign-in as a 0600 JSON list of cookies for `hive buy record --session OUT`.
// The recorder starts its own fresh Chrome (no saved cards, no autofill, its own masks and OCR), so it gets only these cookies, never
// this profile. Uses the profile's own session; if that is signed out, imports secrets/jlcpcb-cookies (the header the person pasted)
// and checks again (never for a JLC_PROFILE profile: the paste is the default account's). Only *.jlcpcb.com cookies are written. OUT must not exist (created with O_EXCL, mode 600) and its directory must
// be this user's and closed to others. Prints only signed in yes/no and a count; exit 3 if still signed out.
import fs from 'node:fs'; import path from 'node:path';
import {launch} from './cdp.mjs'; import {importCookies, isSignedIn} from './lib.mjs';
const out = process.argv[2];
if (!out || process.argv.length > 3) { console.error('usage: node session-export.mjs OUT'); process.exit(2); }
let dir; try { dir = fs.lstatSync(path.dirname(path.resolve(out))); } catch { console.error(`session-export: no directory ${path.dirname(out)}`); process.exit(2); }
if (!dir.isDirectory() || dir.uid !== process.getuid() || (dir.mode & 0o077)) { console.error(`session-export: ${path.dirname(out)} must be your own directory (not a symlink), mode 700`); process.exit(2); }
const b = await launch();
try {
  let ok = await isSignedIn(b);
  if (!ok) { await importCookies(b); ok = await isSignedIn(b); }
  if (!ok) { console.log(process.env.JLC_PROFILE ? 'signed in: no (the JLC_PROFILE profile is signed out: the person signs it in from the dashboard)' : 'signed in: no (the profile and secrets/jlcpcb-cookies are both signed out: the person pastes a fresh Cookie header)'); process.exitCode = 3; }
  else {
    const all = (await b.cdp('Network.getAllCookies')).cookies || [];
    const jlc = all.filter(c => /(^|\.)jlcpcb\.com$/.test(String(c.domain).replace(/^\./, '')));
    const fd = fs.openSync(out, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
    fs.writeSync(fd, JSON.stringify(jlc)); fs.closeSync(fd);
    console.log(`signed in: yes, ${jlc.length} jlcpcb.com cookies written`);
  }
} finally { await b.close(); }
process.exit(process.exitCode || 0);
