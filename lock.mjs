// One run per browser profile. Chrome's own lock is taken only once Chrome is up, so two runs could both find a profile free and both start.
// This one is held from before Chrome starts until the process ends: a folder PROFILE.lock, made in one step, whose file `owner` says "host-pid".
// The dashboard's sign-in uses the same folder and format (modules/dash/tools/web_sites.mjs lockProfile), so a sign-in and a cart run never overlap.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
// Is the process in "host-pid" running? One on another host can't be looked at, so it counts as running.
function alive(who) {
  const cut = who.lastIndexOf('-'), pid = +who.slice(cut + 1);
  if (who.slice(0, cut) !== os.hostname() || !(pid > 0)) return true;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
const chromeHas = profile => { try { return alive(fs.readlinkSync(`${profile}/SingletonLock`)); } catch { return false; } };
// A file in the folder that is there but empty was left by a power cut or by older code: we never make one. After 10 s its maker counts as gone.
const hollow = f => { const s = fs.statSync(f, {throwIfNoEntry: false}); return !!s && s.size === 0 && Date.now() - s.mtimeMs > 10e3; };
// Take over from an owner that is gone. Several may try: whoever makes the next free heir-N in the folder is the one, and only the heir may touch it.
// An heir that died halfway leaves its number used, and the next one takes N+1. The owner is read again after winning: by then the folder can be a new run's.
// `note` is a file beside the folder that already says who we are. Linking it in makes owner and heir-N appear whole: a full disk or a kill
// halfway can't leave an empty one, which nobody could take over.
// The flush is for a power cut: without it the link can reach the disk before the name does. Two holders are still possible, but only if runs freeze
// at several exact moments: a slow loser removes heir-N by its path, which can by then be in a newer run's folder.
function inherit(dir, note) {
  for (let n = 1; n < 1000; n++) {
    const mine = `${dir}/heir-${n}`;
    try { fs.linkSync(note, mine); }
    catch (e) { if (e.code !== 'EEXIST') return false; const other = read(mine); if (other ? alive(other) : !hollow(mine)) return false; continue; }
    const who = read(`${dir}/owner`);
    if (who ? alive(who) : !hollow(`${dir}/owner`)) { fs.rmSync(mine, {force: true}); return false; }
    try { fs.renameSync(note, `${dir}/owner`); return true; } catch { return false; }
  }
  return false;
}
function claim(dir, note) {
  try { fs.mkdirSync(dir, {mode: 0o700}); fs.linkSync(note, `${dir}/owner`); return true; }
  catch (e) {
    if (e.code !== 'EEXIST') { if (e.code === 'ENOENT') return false; throw e; }
    const who = read(`${dir}/owner`);
    if (!who && hollow(`${dir}/owner`)) return inherit(dir, note);
    if (!who) {   // being made right now, or its maker died in between: the second is cleared after 10 s, by an rmdir that fails once anything is in it
      const made = fs.statSync(dir, {throwIfNoEntry: false})?.mtimeMs;
      if (made && Date.now() - made > 10e3) try { fs.rmdirSync(dir); } catch {}
      return false;
    }
    return !alive(who) && inherit(dir, note);
  }
}
// Returns a function that lets go, or null while another run or a browser has the profile.
export function lockProfile(profile) {
  const dir = `${profile}.lock`, me = `${os.hostname()}-${process.pid}`, note = `${dir}.new-${process.pid}`;
  fs.mkdirSync(path.dirname(profile), {recursive: true, mode: 0o700});
  try { fs.writeFileSync(note, me, {flush: true}); if (!claim(dir, note)) return null; } finally { fs.rmSync(note, {force: true}); }
  const free = () => { process.off('exit', free); if (read(`${dir}/owner`) !== me) return; const gone = `${dir}.gone-${process.pid}`; try { fs.renameSync(dir, gone); fs.rmSync(gone, {recursive: true, force: true}); } catch {} };
  process.on('exit', free);
  if (!chromeHas(profile)) return free;
  free(); return null;
}
